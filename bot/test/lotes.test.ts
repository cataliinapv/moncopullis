// Elección de lote (0023) y bloqueo de grupos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interpretarLocal } from '../src/interpretar.ts';
import { PEDIR_LOTE, SOLO_PRIVADO, procesarUpdate, type Botones, type Dependencias, type Update } from '../src/bot.ts';

function falsas(rpc: (fn: string, args: Record<string, unknown>) => unknown) {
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
    ahora: () => new Date('2026-12-07T13:00:00Z'),
  };
  return { d, enviados, editados, llamadas, respuestasBoton };
}
const toque = (datos: string, tipo = 'private'): Update =>
  ({ update_id: 2, callback_query: { id: 'q', from: { id: 808 }, data: datos, message: { message_id: 9, chat: { id: 50, type: tipo } } } });
const mensaje = (texto: string, tipo = 'private'): Update =>
  ({ update_id: 1, message: { message_id: 9, chat: { id: 50, type: tipo }, from: { id: 808 }, text: texto } });
const datos = (filas?: Botones[][]) => (filas ?? []).flat().map((b) => b.datos);

const PENDIENTE = [{ dosis_id: 41, diio: '123456789', categoria: 'VACA', medicamento: 'OXI', cantidad: 5, unidad: 'ML',
  fecha_programada: '2026-12-07T12:00:00Z', atrasada: true, lote: 'L-PRONTO', resguardo_dias: 3 }];
const DOS_LOTES = [{ id: 7, numero: 'L-PRONTO', vence: '2027-01-31', stock: 20 }, { id: 8, numero: 'L-LEJANO', vence: '2028-06-30', stock: 50 }];
const RESUMEN = { mensaje_id: 9, diio: '123456789', categoria: 'VACA', medicamento: 'OXI', cantidad: 5, unidad: 'ML',
  lote: 'L-PRONTO', vence: '2027-01-31', resguardo_dias: 3 };

test('dosis con dos lotes: un botón por lote y tocarlo aplica con ese lote', async () => {
  const { d, editados, llamadas } = falsas((fn) =>
    fn === 'fn_bot_dosis_pendientes' ? PENDIENTE
      : fn === 'fn_bot_lotes' ? DOS_LOTES
        : { estado: 'aplicada', diio: '123456789', medicamento: 'OXI', cantidad: 5, unidad: 'ML', lote: 'L-LEJANO', resguardo_hasta: null });
  await procesarUpdate(toque('p:41'), d);
  assert.deepEqual(llamadas[1], { fn: 'fn_bot_lotes', args: { p_tg: 808, p_dosis: 41 } });
  assert.match(editados[0].texto, new RegExp(PEDIR_LOTE));
  assert.doesNotMatch(editados[0].texto, /Lote: L-PRONTO/);
  assert.deepEqual(datos(editados[0].inline), ['pc:41:7', 'pc:41:8', 'px']);
  assert.equal(editados[0].inline![1][0].texto, 'Lote L-LEJANO, vence 30/06/2028');

  await procesarUpdate(toque('pc:41:8'), d);
  assert.deepEqual(llamadas.at(-1), { fn: 'fn_bot_aplicar_dosis', args: { p_tg: 808, p_dosis: 41, p_lote: 8 } });
  assert.match(editados[1].texto, /Lote L-LEJANO/);
});

test('dosis con un solo lote: Confirmar de siempre, sin lote en la llamada', async () => {
  const { d, editados, llamadas } = falsas((fn) =>
    fn === 'fn_bot_dosis_pendientes' ? PENDIENTE : fn === 'fn_bot_lotes' ? DOS_LOTES.slice(0, 1)
      : { estado: 'aplicada', diio: '1', medicamento: 'OXI', cantidad: 5, unidad: 'ML', lote: 'L-PRONTO', resguardo_hasta: null });
  await procesarUpdate(toque('p:41'), d);
  assert.deepEqual(datos(editados[0].inline), ['pc:41', 'px']);
  assert.match(editados[0].texto, /Lote: L-PRONTO/);
  await procesarUpdate(toque('pc:41'), d);
  assert.deepEqual(llamadas.at(-1)!.args, { p_tg: 808, p_dosis: 41 });
});

test('registro con botones y dos lotes: tocar el lote confirma con ese lote', async () => {
  const { d, editados, llamadas } = falsas((fn) =>
    fn === 'fn_bot_preparar_id' ? RESUMEN : fn === 'fn_bot_lotes' ? DOS_LOTES : { estado: 'CONFIRMADO', lote: 'L-LEJANO', resguardo_hasta: null });
  await procesarUpdate(toque('q:123456789:3:5'), d);
  assert.deepEqual(llamadas[1], { fn: 'fn_bot_lotes', args: { p_tg: 808, p_mensaje: 9 } });
  assert.deepEqual(datos(editados[0].inline), ['c:9:7', 'c:9:8', 'x:9']);
  assert.match(editados[0].texto, new RegExp(PEDIR_LOTE));
  await procesarUpdate(toque('c:9:8'), d);
  assert.deepEqual(llamadas.at(-1), { fn: 'fn_bot_confirmar', args: { p_tg: 808, p_mensaje: 9, p_confirmar: true, p_lote: 8 } });
  assert.match(editados[1].texto, /lote L-LEJANO/);
});

test('cancelar con lote en los datos no se acepta como confirmación', async () => {
  const { d, llamadas } = falsas(() => assert.fail('no debe llamar a la base'));
  await procesarUpdate(toque('x:9:8'), d);
  assert.equal(llamadas.length, 0);
});

test('en un grupo no se consulta la base ni se muestran datos', async () => {
  const { d, enviados, llamadas, respuestasBoton } = falsas(() => assert.fail('no debe llamar a la base'));
  await procesarUpdate(mensaje('hola a todos', 'group'), d);
  assert.equal(enviados.length, 0);
  await procesarUpdate(mensaje('/vincular juan@correo.cl 123456', 'supergroup'), d);
  assert.deepEqual(enviados.map((e) => e.texto), [SOLO_PRIVADO]);
  await procesarUpdate(toque('p:41', 'group'), d);
  assert.deepEqual(respuestasBoton, [SOLO_PRIVADO]);
  assert.equal(llamadas.length, 0);
});
