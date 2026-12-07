// Pruebas de lo nuevo de la 0018: Registrar dosis (pendientes), Registrar tratamiento, consulta del animal,
// teclado, ayuda y /vincular.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interpretarLocal } from '../src/interpretar.ts';
import {
  AYUDA, ErrorUsuario, MENU, TECLADO_MENU, cuando, leerVincular, procesarUpdate, type Botones, type Dependencias, type Update,
} from '../src/bot.ts';

// 7 de diciembre de 2026, 10:00 en Chile (UTC-3 en verano)
const AHORA = new Date('2026-12-07T13:00:00Z');

function falsas(rpc: Dependencias['rpc']) {
  const enviados: { texto: string; teclado?: unknown }[] = [];
  const editados: { texto: string; inline?: Botones[][] }[] = [];
  const llamadas: { fn: string; args: Record<string, unknown> }[] = [];
  const respuestasBoton: (string | undefined)[] = [];
  const d: Dependencias = {
    rpc: async (fn, args) => { llamadas.push({ fn, args }); return rpc(fn, args); },
    enviar: async (_c, texto, teclado) => { enviados.push({ texto, teclado }); },
    editar: async (_c, _m, texto, inline) => { editados.push({ texto, inline }); },
    responderBoton: async (_id, texto) => { respuestasBoton.push(texto); },
    interpretar: async (t) => interpretarLocal(t),
    ahora: () => AHORA,
  };
  return { d, enviados, editados, llamadas, respuestasBoton };
}
const mensaje = (texto: string, update_id = 1): Update =>
  ({ update_id, message: { message_id: 9, chat: { id: 50 }, from: { id: 808 }, text: texto } });
const toque = (datos: string, update_id = 2): Update =>
  ({ update_id, callback_query: { id: 'q', from: { id: 808 }, data: datos, message: { message_id: 9, chat: { id: 50 } } } });

const bytes = (s: string) => new TextEncoder().encode(s).length;
function datosDe(teclado: unknown): string[] {
  const filas = (teclado && typeof teclado === 'object' && 'inline' in teclado ? (teclado as { inline: Botones[][] }).inline : teclado) as
    Botones[][] | undefined;
  return (filas ?? []).flat().map((b) => b.datos);
}
function todosCaben(datos: string[]) {
  for (const x of datos) assert.ok(bytes(x) <= 64, `callback_data muy largo: ${x}`);
}

const PENDIENTES = [
  { dosis_id: 41, diio: '123456789', categoria: 'VACA', medicamento: 'OXITETRACICLINA', cantidad: 5, unidad: 'ML',
    fecha_programada: '2026-12-06T12:00:00Z', atrasada: true, lote: 'L1', resguardo_dias: 3 },
  { dosis_id: 42, diio: '987654321', categoria: 'VAQUILLA', medicamento: 'IVERMECTINA', cantidad: 2, unidad: 'ML',
    fecha_programada: '2026-12-07T18:00:00Z', atrasada: false, lote: null, resguardo_dias: 0 },
];

test('el teclado fijo tiene 3 filas ordenadas y la ayuda es corta', () => {
  assert.deepEqual(TECLADO_MENU, { menu: [['Registrar dosis', 'Registrar tratamiento'], ['Consultar animal', 'Stock bajo'], ['Ayuda']] });
  assert.equal(MENU.dosis, 'Registrar dosis');
  assert.match(AYUDA, /Registrar dosis: las dosis que tocan hoy/);
  assert.match(AYUDA, /Registrar tratamiento: eliges animal/);
  assert.match(AYUDA, /Vincular Telegram y envía aquí \/vincular tu-correo código/);
  assert.doesNotMatch(AYUDA, /→|->|administrador/);
  assert.ok(AYUDA.split('\n').length <= 12);
});

test('cuando: hoy, mañana y atrasadas en hora de Chile', () => {
  assert.equal(cuando('2026-12-07T18:00:00Z', false, AHORA), 'Hoy 15:00');
  assert.equal(cuando('2026-12-08T11:30:00Z', false, AHORA), 'Mañana 08:30');
  assert.equal(cuando('2026-12-06T12:00:00Z', true, AHORA), 'Atrasada, 06/12 09:00');
  assert.equal(cuando('2026-12-07T12:00:00Z', true, AHORA), 'Atrasada, hoy 09:00');
});

test('Registrar dosis (del teclado nuevo o del viejo) muestra las pendientes, atrasadas primero', async () => {
  for (const texto of ['Registrar dosis', 'registrar dosis ', '/dosis']) {
    const { d, enviados, llamadas } = falsas(async () => PENDIENTES);
    await procesarUpdate(mensaje(texto), d);
    assert.deepEqual(llamadas.map((l) => l.fn), ['fn_bot_dosis_pendientes'], texto);
    const t = enviados[0].texto;
    assert.match(t, /Dosis por aplicar: 2 \(1 atrasada\)/);
    assert.match(t, /1\. Atrasada, 06\/12 09:00: 123456789, OXITETRACICLINA 5 ML/);
    assert.match(t, /2\. Hoy 15:00: 987654321, IVERMECTINA 2 ML/);
    assert.ok(t.indexOf('123456789') < t.indexOf('987654321'));
    const datos = datosDe(enviados[0].teclado);
    assert.deepEqual(datos, ['p:41', 'p:42', 'x0']);
    todosCaben(datos);
  }
});

test('sin dosis pendientes lo dice en una frase', async () => {
  const { d, enviados } = falsas(async () => []);
  await procesarUpdate(mensaje(MENU.dosis), d);
  assert.equal(enviados[0].texto, 'No hay dosis por aplicar en las próximas 24 horas.');
  assert.equal(enviados[0].teclado, undefined);
});

test('el botón Registrar dosis del panel de opciones abre las pendientes', async () => {
  const { d, enviados, llamadas } = falsas(async () => PENDIENTES);
  await procesarUpdate(toque('d'), d);
  assert.equal(llamadas[0].fn, 'fn_bot_dosis_pendientes');
  assert.match(enviados[0].texto, /Dosis por aplicar/);
});

test('tocar una dosis muestra el resumen y pide Confirmar o Cancelar, sin guardar', async () => {
  const { d, editados, llamadas } = falsas(async (fn) => (fn === 'fn_bot_lotes' ? [] : PENDIENTES));
  await procesarUpdate(toque('p:41'), d);
  assert.deepEqual(llamadas.map((l) => l.fn), ['fn_bot_dosis_pendientes', 'fn_bot_lotes']);
  const { texto, inline } = editados[0];
  assert.match(texto, /Revisa antes de guardar/);
  assert.match(texto, /Animal: 123456789 \(VACA\)/);
  assert.match(texto, /Cantidad: 5 ML/);
  assert.match(texto, /Programada: Atrasada, 06\/12 09:00/);
  assert.match(texto, /Lote: L1/);
  assert.match(texto, /Resguardo de leche: 3 días/);
  assert.deepEqual(datosDe(inline), ['pc:41', 'px']);

  await procesarUpdate(toque('p:42'), d);
  assert.match(editados[1].texto, /no hay un lote vigente con stock suficiente/);
  assert.match(editados[1].texto, /Sin resguardo de leche/);
});

test('si la dosis ya no está pendiente, lo dice', async () => {
  const { d, editados } = falsas(async () => PENDIENTES);
  await procesarUpdate(toque('p:99'), d);
  assert.equal(editados[0].texto, 'Esa dosis ya no está pendiente.');
  assert.deepEqual(datosDe(editados[0].inline), ['d']);
});

test('Cancelar en el resumen de una dosis no guarda nada', async () => {
  const { d, editados, llamadas } = falsas(async () => assert.fail('no debe llamar a la base'));
  await procesarUpdate(toque('px'), d);
  assert.equal(llamadas.length, 0);
  assert.match(editados[0].texto, /No se guardó nada/);
});

test('Confirmar aplica la dosis y muestra lote y resguardo', async () => {
  const { d, editados, llamadas, respuestasBoton } = falsas(async () => ({
    estado: 'aplicada', diio: '123456789', medicamento: 'OXITETRACICLINA', cantidad: 5, unidad: 'ML', lote: 'L1',
    resguardo_hasta: '2026-12-10T13:00:00Z',
  }));
  await procesarUpdate(toque('pc:41'), d);
  assert.deepEqual(llamadas, [{ fn: 'fn_bot_aplicar_dosis', args: { p_tg: 808, p_dosis: 41 } }]);
  assert.equal(editados[0].texto, 'Aplicada: 123456789, OXITETRACICLINA 5 ML.\nLote L1.\nNo entregar leche hasta 10/12 10:00.');
  assert.equal(respuestasBoton[0], 'Guardado');
});

test('Confirmar sin resguardo lo dice', async () => {
  const { d, editados } = falsas(async () => ({
    estado: 'aplicada', diio: '987654321', medicamento: 'IVERMECTINA', cantidad: 2, unidad: 'ML', lote: 'L9', resguardo_hasta: null,
  }));
  await procesarUpdate(toque('pc:42'), d);
  assert.match(editados[0].texto, /^Aplicada: .*\nLote L9\.\nSin resguardo de leche\.$/);
});

test('confirmar dos veces no descuenta de nuevo: avisa que ya estaba registrada', async () => {
  const { d, editados, respuestasBoton } = falsas(async () => ({
    estado: 'ya_registrado', diio: '123456789', medicamento: 'OXITETRACICLINA', cantidad: 5, unidad: 'ML', lote: 'L1',
    resguardo_hasta: '2026-12-10T13:00:00Z', aplicado_por: 'Omar Operario', fecha_aplicada: '2026-12-07T13:00:00Z',
  }));
  await procesarUpdate(toque('pc:41'), d);
  assert.match(editados[0].texto, /ya estaba registrada por Omar Operario el 07\/12 10:00\. No se descontó de nuevo/);
  assert.equal(respuestasBoton[0], undefined);
});

test('si la base rechaza la dosis, explica el motivo en el mismo mensaje', async () => {
  const { d, editados, enviados } = falsas(async () => { throw new ErrorUsuario('Stock insuficiente: ningún lote vigente de OXI tiene 5 ML.'); });
  await procesarUpdate(toque('pc:41'), d);
  assert.equal(editados[0].texto, 'No se pudo guardar: Stock insuficiente: ningún lote vigente de OXI tiene 5 ML.');
  assert.equal(enviados.length, 0);
});

test('los botones con datos inválidos no llegan a la base', async () => {
  for (const datos of ['p:abc', 'p:', 'pc:1;drop', 'pc:', 'pc:-1', 'p:1:12a', 'm:123456789:x', 'q:123456789:3:5;', 'c:abc', 'v:', 'a:1 or 1']) {
    const { d, llamadas } = falsas(async () => assert.fail(`no debe llamar a la base: ${datos}`));
    await procesarUpdate(toque(datos), d);
    assert.equal(llamadas.length, 0, datos);
  }
});

const ANIMAL = {
  diio: '123456789', categoria: 'VACA', de_baja: false, resguardo_hasta: '2026-12-10T13:00:00Z',
  ultimas: [{ fecha: '2026-12-05T12:00:00Z', medicamento: 'OXITETRACICLINA', cantidad: 5, unidad: 'ML', por: 'Omar Operario' }],
  tratamientos: [
    { fecha: '2026-12-05T11:00:00Z', motivo: 'Mastitis', indicado_por: 'Dr. Soto', anulado: false, pendientes: 1, medicamentos: 'OXITETRACICLINA' },
    { fecha: '2026-11-01T11:00:00Z', motivo: null, indicado_por: 'Dr. Soto', anulado: true, pendientes: 0, medicamentos: 'IVERMECTINA' },
    { fecha: '2026-10-01T11:00:00Z', motivo: 'Cojera', indicado_por: 'Dr. Soto', anulado: false, pendientes: 0, medicamentos: 'X' },
  ],
  pendientes: [{ dosis_id: 77, fecha_programada: '2026-12-08T11:00:00Z', medicamento: 'OXITETRACICLINA', cantidad: 5, unidad: 'ML', atrasada: false }],
};

test('/animal muestra pendientes, dosis aplicadas con quién y tratamientos', async () => {
  const { d, enviados, llamadas } = falsas(async () => ANIMAL);
  await procesarUpdate(mensaje('/animal 123456789'), d);
  assert.deepEqual(llamadas[0], { fn: 'fn_bot_animal', args: { p_tg: 808, p_diio: '123456789' } });
  const t = enviados[0].texto;
  assert.equal(t, [
    '123456789 (vaca)',
    'NO entregar leche hasta 10/12 10:00.',
    '',
    'Por aplicar:',
    '• Mañana 08:00: OXITETRACICLINA 5 ML',
    '',
    'Dosis aplicadas:',
    '• 05/12 09:00: OXITETRACICLINA 5 ML, Omar Operario',
    '',
    'Tratamientos:',
    '• 05/12: Mastitis (en curso)',
    '• 01/11: IVERMECTINA (anulado)',
    '• 01/10: Cojera (terminado)',
  ].join('\n'));
  const datos = datosDe(enviados[0].teclado);
  assert.deepEqual(datos, ['p:77:123456789', 'a:123456789']);
  todosCaben(datos);
});

test('un animal sin historia lo dice corto; /resguardo solo da el resguardo', async () => {
  const vacio = { diio: '111222333', categoria: 'TERNERO', de_baja: false, resguardo_hasta: null, ultimas: [], tratamientos: [], pendientes: [] };
  const { d, enviados } = falsas(async () => vacio);
  await procesarUpdate(mensaje('/animal 111222333'), d);
  assert.match(enviados[0].texto, /Sin resguardo vigente[\s\S]*Dosis aplicadas:\nNinguna\.[\s\S]*Tratamientos:\nNinguno\./);
  assert.doesNotMatch(enviados[0].texto, /Por aplicar/);
  await procesarUpdate(mensaje('/resguardo@MoncopulliBot 111222333'), d);
  assert.equal(enviados[1].texto, '111222333: Sin resguardo vigente: puede entregar leche.');
});

test('Consultar animal con botones y la respuesta antigua de la base (sin tratamientos) sigue funcionando', async () => {
  const antiguo = { diio: '123456789', categoria: 'VACA', de_baja: false, resguardo_hasta: null,
                    ultimas: [{ fecha: '2026-12-05T12:00:00Z', medicamento: 'OXI', cantidad: 5, unidad: 'ML' }] };
  const { d, editados } = falsas(async () => antiguo);
  await procesarUpdate(toque('v:123456789'), d);
  assert.match(editados[0].texto, /Dosis aplicadas:\n• 05\/12 09:00: OXI 5 ML$/);
  assert.deepEqual(datosDe(editados[0].inline), ['a:123456789']);
});

test('aplicar desde la consulta del animal busca la dosis también entre las del animal', async () => {
  const { d, editados, llamadas } = falsas(async (fn) => (fn === 'fn_bot_dosis_pendientes' ? PENDIENTES : ANIMAL));
  await procesarUpdate(toque('p:77:123456789'), d);
  assert.deepEqual(llamadas.map((l) => l.fn), ['fn_bot_dosis_pendientes', 'fn_bot_animal', 'fn_bot_lotes']);
  assert.match(editados[0].texto, /Animal: 123456789 \(VACA\)[\s\S]*Programada: Mañana 08:00/);
  assert.deepEqual(datosDe(editados[0].inline), ['pc:77', 'px']);
});

test('Registrar tratamiento mantiene el flujo de animal, medicamento y cantidad', async () => {
  const { d, enviados } = falsas(async () => ({ animales: [{ diio: '123456789', categoria: 'VACA' }], medicamentos: [] }));
  await procesarUpdate(mensaje('Registrar tratamiento'), d);
  assert.match(enviados[0].texto, /¿A qué animal le aplicaste\?/);
  assert.deepEqual(datosDe(enviados[0].teclado), ['a:123456789', 'x0']);
});

test('un usuario sin vincular recibe el mensaje de la base que explica cómo vincular', async () => {
  const aviso = 'Tu cuenta de Telegram no está vinculada.\nEn el panel toca tus iniciales (arriba a la derecha), pulsa Vincular Telegram y envía aquí:\n/vincular tu-correo código';
  for (const texto of ['Stock bajo', 'Registrar dosis', 'Registrar tratamiento']) {
    const { d, enviados } = falsas(async () => { throw new ErrorUsuario(aviso); });
    await procesarUpdate(mensaje(texto), d);
    assert.equal(enviados[0].texto, aviso, texto);
  }
});

test('leerVincular: correo en cualquier orden, mayúsculas, código con espacios', () => {
  assert.deepEqual(leerVincular(['Juan@Correo.CL', '123', '456']), { correo: 'juan@correo.cl', codigo: '123456' });
  assert.deepEqual(leerVincular(['123456', 'juan@correo.cl']), { correo: 'juan@correo.cl', codigo: '123456' });
  assert.deepEqual(leerVincular(['<juan@correo.cl>,', '123-456']), { correo: 'juan@correo.cl', codigo: '123456' });
  assert.equal(leerVincular(['juan@correo.cl']), null);
  assert.equal(leerVincular(['123456']), null);
  assert.equal(leerVincular([]), null);
});

test('/vincular envía correo y código limpios y vuelve a mostrar el menú', async () => {
  const { d, enviados, llamadas } = falsas(async () => 'Listo, Juan. Tu cuenta quedó vinculada. Usa los botones de abajo.');
  await procesarUpdate(mensaje('/vincular  Juan@Correo.cl  123 456 '), d);
  assert.deepEqual(llamadas[0], { fn: 'fn_bot_vincular', args: { p_tg: 808, p_correo: 'juan@correo.cl', p_codigo: '123456' } });
  assert.match(enviados[0].texto, /quedó vinculada/);
  assert.deepEqual(enviados[0].teclado, TECLADO_MENU);
  // sin la barra también sirve
  await procesarUpdate(mensaje('Vincular juan@correo.cl 123456'), d);
  assert.equal(llamadas[1].fn, 'fn_bot_vincular');
});

test('/vincular incompleto explica cómo hacerlo sin llamar a la base', async () => {
  for (const texto of ['/vincular', '/vincular juan@correo.cl', '/vincular@MoncopulliBot 123456']) {
    const { d, enviados, llamadas } = falsas(async () => assert.fail('no debe llamar a la base'));
    await procesarUpdate(mensaje(texto), d);
    assert.equal(llamadas.length, 0, texto);
    assert.match(enviados[0].texto, /\/vincular tu-correo código[\s\S]*toca tus iniciales/, texto);
  }
});

test('todos los botones del panel de opciones caben y se reconocen', async () => {
  const { d, enviados } = falsas(async () => undefined);
  await procesarUpdate(mensaje('hola'), d);
  const datos = datosDe(enviados[0].teclado);
  assert.deepEqual(datos, ['d', 'r', 'va', 's', 'h']);
  todosCaben(datos);
  const textos = (enviados[0].teclado as { inline: Botones[][] }).inline.map((f) => f.map((b) => b.texto));
  assert.deepEqual(textos, [['Registrar dosis', 'Registrar tratamiento'], ['Consultar animal', 'Stock bajo'], ['Ayuda']]);
});

test('al AUDITOR (puede_registrar false) la consulta del animal no le ofrece botones para registrar', async () => {
  const { d, enviados } = falsas(async () => ({ ...ANIMAL, puede_registrar: false }));
  await procesarUpdate(mensaje('/animal 123456789'), d);
  assert.match(enviados[0].texto, /Por aplicar:/);
  assert.deepEqual(datosDe(enviados[0].teclado), []);
});

test('cuando: "mañana" usa el calendario de Chile también el día del cambio de hora', () => {
  // El domingo 6 de septiembre de 2026 dura 23 horas (Chile adelanta la hora). El sábado 5 a las 23:30,
  // "ahora + 24 h" cae el lunes 7 a las 00:30, pero una dosis del domingo 6 sigue siendo "mañana".
  const sabado = new Date('2026-09-06T03:30:00Z'); // sábado 5, 23:30 en Chile
  assert.equal(cuando('2026-09-06T14:00:00Z', false, sabado), 'Mañana 11:00'); // domingo 6, 11:00
  assert.equal(cuando('2026-09-07T03:30:00Z', false, sabado), '07/09 00:30'); // lunes 7, 00:30
  assert.equal(cuando('2026-09-06T03:45:00Z', false, sabado), 'Hoy 23:45');
});
