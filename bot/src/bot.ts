// Lógica del bot: menú de botones, dosis por aplicar, registro paso a paso con confirmación, comandos y texto libre.
// Las dependencias (base de datos, Telegram, intérprete) llegan desde fuera para poder probarlo sin red.
import type { Interpretacion } from './interpretar.ts';

export class ErrorUsuario extends Error {}

export interface Botones { texto: string; datos: string }
// inline: botones dentro del mensaje (filas); menu: teclado fijo bajo el chat (filas de textos)
export type Teclado = { inline: Botones[][] } | { menu: string[][] };

export interface Dependencias {
  rpc(funcion: string, args: Record<string, unknown>): Promise<unknown>;
  enviar(chat: number, texto: string, teclado?: Teclado): Promise<void>;
  editar(chat: number, mensaje: number, texto: string, inline?: Botones[][]): Promise<void>;
  responderBoton(id: string, texto?: string): Promise<void>;
  interpretar(texto: string): Promise<Interpretacion>;
  // Hora actual (las pruebas la fijan); por defecto, la del sistema
  ahora?: () => Date;
}

// chat.type: 'private', 'group', 'supergroup' o 'channel'. El bot solo atiende chats privados.
interface Mensaje { message_id: number; chat: { id: number; type?: string }; from?: { id: number }; text?: string }
export interface Update {
  update_id: number;
  message?: Mensaje;
  callback_query?: { id: string; from: { id: number }; data?: string; message?: Mensaje };
}

export const MENU = {
  dosis: 'Registrar dosis',
  tratamiento: 'Registrar tratamiento',
  animal: 'Consultar animal',
  stock: 'Stock bajo',
  ayuda: 'Ayuda',
};
// El texto viejo "Registrar dosis" del teclado anterior es el mismo que el nuevo botón: abre las dosis por aplicar.
export const TECLADO_MENU: Teclado = { menu: [[MENU.dosis, MENU.tratamiento], [MENU.animal, MENU.stock], [MENU.ayuda]] };
const CANTIDADES = [1, 2, 5, 10, 20, 50];
const CANCELAR: Botones = { texto: 'Cancelar', datos: 'x0' };

export const AYUDA = [
  'Bot sanitario de Agrícola Moncopulli.',
  '',
  `${MENU.dosis}: las dosis que tocan hoy. Eliges una y confirmas.`,
  `${MENU.tratamiento}: eliges animal, medicamento y cantidad, y confirmas.`,
  `${MENU.animal}: tratamientos, dosis y resguardo de leche.`,
  `${MENU.stock}: medicamentos bajo el mínimo.`,
  '',
  'Nada se guarda hasta que pulses Confirmar.',
  '',
  'Para vincular tu Telegram: en el panel toca tus iniciales (arriba a la derecha), pulsa Vincular Telegram y envía aquí /vincular tu-correo código.',
  'Para usar otro Telegram, primero pulsa Desvincular Telegram en ese mismo menú.',
].join('\n');

const USO_VINCULAR = [
  'Para vincular escribe: /vincular tu-correo código',
  'Por ejemplo: /vincular juan@correo.cl 123456',
  'El código lo generas en el panel: toca tus iniciales (arriba a la derecha) y pulsa Vincular Telegram.',
].join('\n');

// ---------------------------------------------------------------------------------------------
// Fechas en hora de Chile, con formato fijo (no depende de cómo cada entorno escribe "a. m.")
// ---------------------------------------------------------------------------------------------
const FORMATO = new Intl.DateTimeFormat('es-CL', {
  timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
function partes(f: string | Date) {
  const p = Object.fromEntries(FORMATO.formatToParts(new Date(f)).map((x) => [x.type, x.value]));
  return { dia: `${p.day}/${p.month}`, hora: `${p.hour}:${p.minute}`, clave: `${p.year}-${p.month}-${p.day}` };
}
export const fecha = (iso: string): string => { const p = partes(iso); return `${p.dia} ${p.hora}`; };
const soloDia = (iso: string): string => partes(iso).dia;

// "Hoy 15:00", "Mañana 08:00", "Atrasada, 05/12 09:00"
export function cuando(iso: string, atrasada: boolean, ahora: Date): string {
  const p = partes(iso);
  const hoy = partes(ahora).clave;
  // Día siguiente en el calendario de Chile (no "ahora + 24 h": los días de cambio de hora duran 23 o 25 horas)
  const [a, m, d] = hoy.split('-').map(Number);
  const manana = new Date(Date.UTC(a, m - 1, d + 1)).toISOString().slice(0, 10);
  const dia = p.clave === hoy ? `hoy ${p.hora}` : p.clave === manana ? `mañana ${p.hora}` : `${p.dia} ${p.hora}`;
  return atrasada ? `Atrasada, ${dia}` : dia.charAt(0).toUpperCase() + dia.slice(1);
}

const enFilas = <T>(xs: T[], n: number): T[][] => xs.reduce<T[][]>((f, x, i) => (i % n ? f[f.length - 1].push(x) : f.push([x]), f), []);
const ahoraDe = (d: Dependencias): Date => (d.ahora ? d.ahora() : new Date());
// Ids que vienen en callback_data: solo dígitos. Con estos largos, "p:<id>:<diio>" no pasa de 41 bytes (límite 64).
const esId = (s: string | undefined): s is string => /^\d{1,18}$/.test(s ?? '');
const esDiio = (s: string | undefined): s is string => /^\d{1,20}$/.test(s ?? '');

interface Opciones {
  animales: { diio: string; categoria: string }[];
  medicamentos: { id: number; nombre: string; unidad: string; stock: number }[];
}
interface Resumen { mensaje_id: number; diio: string; categoria: string; medicamento: string; cantidad: number; unidad: string;
                    lote: string; vence: string; resguardo_dias: number }
export interface Pendiente {
  dosis_id: number; diio: string; categoria?: string; medicamento: string; cantidad: number; unidad: string;
  fecha_programada: string; atrasada: boolean; lote?: string | null; resguardo_dias?: number;
}
interface Aplicacion {
  estado: 'aplicada' | 'ya_registrado'; diio: string; medicamento: string; cantidad: number; unidad: string;
  lote: string | null; resguardo_hasta: string | null; aplicado_por?: string | null; fecha_aplicada?: string | null;
}
interface Animal {
  diio: string; categoria: string; de_baja: boolean; resguardo_hasta: string | null;
  // false para el AUDITOR (0021); si no viene (servidor anterior) se muestran los botones
  puede_registrar?: boolean;
  ultimas: { fecha: string; medicamento: string; cantidad: number; unidad: string; por?: string | null }[];
  tratamientos?: { fecha: string; motivo: string | null; indicado_por?: string; anulado: boolean; pendientes: number; medicamentos: string | null }[];
  pendientes?: Omit<Pendiente, 'diio'>[];
}

// Lote que alcanza para la dosis (fn_bot_lotes, 0023): el que vence primero viene arriba
export interface LoteOpcion { id: number; numero: string; vence: string; stock: number }
export const PEDIR_LOTE = 'Toca el lote del frasco que usaste para guardar:';

// "2030-01-31" → "31/01/2030" (fecha sin hora: no se convierte de zona horaria)
const diaDe = (iso: string): string => iso.slice(0, 10).split('-').reverse().join('/');

async function lotesDe(d: Dependencias, tg: number, args: { p_dosis: number } | { p_mensaje: number }): Promise<LoteOpcion[]> {
  const r = await d.rpc('fn_bot_lotes', { p_tg: tg, ...args });
  return Array.isArray(r) ? (r as LoteOpcion[]) : [];
}

// Un botón por lote: tocarlo guarda con ese lote. Con un solo lote no se pregunta (Confirmar de siempre).
function botonesLote(lotes: LoteOpcion[], datos: (l: LoteOpcion) => string, cancelar: Botones): Botones[][] {
  return [...lotes.map((l) => [{ texto: `Lote ${l.numero}, vence ${diaDe(l.vence)}`, datos: datos(l) }]), [cancelar]];
}

function textoResumen(r: Resumen, elegirLote = false): string {
  return [
    'Revisa antes de guardar:',
    `Animal: ${r.diio} (${r.categoria})`,
    `Medicamento: ${r.medicamento}`,
    `Cantidad: ${r.cantidad} ${r.unidad}`,
    ...(elegirLote ? [] : [`Lote: ${r.lote} (vence ${r.vence})`]),
    r.resguardo_dias > 0 ? `Resguardo de leche: ${r.resguardo_dias} días` : 'Sin resguardo de leche',
    ...(elegirLote ? ['', PEDIR_LOTE] : []),
  ].join('\n');
}

// Resumen del registro con Confirmar, o con un botón por lote si hay más de uno vigente
async function resumenRegistro(r: Resumen, tg: number, d: Dependencias): Promise<{ texto: string; inline: Botones[][] }> {
  const lotes = await lotesDe(d, tg, { p_mensaje: r.mensaje_id });
  if (lotes.length > 1) {
    return { texto: textoResumen(r, true), inline: botonesLote(lotes, (l) => `c:${r.mensaje_id}:${l.id}`, { texto: 'Cancelar', datos: `x:${r.mensaje_id}` }) };
  }
  return { texto: textoResumen(r), inline: botonesConfirmar(r.mensaje_id) };
}
// Panel de opciones con botones grandes: lo que ve quien escribe algo que el bot no entiende
const OPCIONES: Botones[][] = [
  [{ texto: MENU.dosis, datos: 'd' }, { texto: MENU.tratamiento, datos: 'r' }],
  [{ texto: MENU.animal, datos: 'va' }, { texto: MENU.stock, datos: 's' }],
  [{ texto: MENU.ayuda, datos: 'h' }],
];
const mostrarOpciones = (chat: number, d: Dependencias, antes = '¿Qué quieres hacer?') =>
  d.enviar(chat, antes, { inline: OPCIONES });

const botonesConfirmar = (id: number): Botones[][] => [[{ texto: 'Confirmar', datos: `c:${id}` }, { texto: 'Cancelar', datos: `x:${id}` }]];

async function stock(chat: number, tg: number, d: Dependencias): Promise<void> {
  const lista = (await d.rpc('fn_bot_stock', { p_tg: tg })) as { nombre: string; stock: number; minimo: number; unidad: string }[];
  if (!lista.length) return d.enviar(chat, 'Todos los medicamentos están sobre su stock mínimo.');
  return d.enviar(chat, ['Bajo el mínimo:', ...lista.map((m) => `• ${m.nombre}: ${m.stock} de ${m.minimo} ${m.unidad}`)].join('\n'));
}

// ---------------------------------------------------------------------------------------------
// Registrar dosis: las dosis programadas que tocan (atrasadas primero), como el Inicio de la app
// ---------------------------------------------------------------------------------------------
async function dosisPendientes(chat: number, tg: number, d: Dependencias, mensaje?: number): Promise<void> {
  const lista = (await d.rpc('fn_bot_dosis_pendientes', { p_tg: tg })) as Pendiente[];
  if (!lista.length) {
    const texto = 'No hay dosis por aplicar en las próximas 24 horas.';
    return mensaje === undefined ? d.enviar(chat, texto) : d.editar(chat, mensaje, texto);
  }
  const ahora = ahoraDe(d);
  const atrasadas = lista.filter((p) => p.atrasada).length;
  const titulo = atrasadas
    ? `Dosis por aplicar: ${lista.length} (${atrasadas === 1 ? '1 atrasada' : `${atrasadas} atrasadas`}).`
    : `Dosis por aplicar: ${lista.length}.`;
  const lineas = lista.map((p, i) => `${i + 1}. ${cuando(p.fecha_programada, p.atrasada, ahora)}: ${p.diio}, ${p.medicamento} ${p.cantidad} ${p.unidad}`);
  const texto = [titulo, ...lineas, '', 'Toca la que vas a aplicar.'].join('\n');
  const botones = lista.map((p, i) => [{ texto: `${i + 1}. ${p.diio} ${p.medicamento} ${p.cantidad} ${p.unidad}`, datos: `p:${p.dosis_id}` }]);
  const inline = [...botones, [CANCELAR]];
  return mensaje === undefined ? d.enviar(chat, texto, { inline }) : d.editar(chat, mensaje, texto, inline);
}

// Busca la dosis en la lista de pendientes; si se tocó desde la consulta de un animal, también entre las suyas.
async function buscarPendiente(tg: number, id: number, diio: string | undefined, d: Dependencias): Promise<Pendiente | null> {
  const lista = (await d.rpc('fn_bot_dosis_pendientes', { p_tg: tg })) as Pendiente[];
  const p = lista.find((x) => x.dosis_id === id);
  if (p || !diio) return p ?? null;
  const a = (await d.rpc('fn_bot_animal', { p_tg: tg, p_diio: diio })) as Animal;
  const q = a.pendientes?.find((x) => x.dosis_id === id);
  return q ? { ...q, diio: a.diio, categoria: a.categoria } : null;
}

function textoDosis(p: Pendiente, ahora: Date, elegirLote = false): string {
  return [
    'Revisa antes de guardar:',
    `Animal: ${p.diio}${p.categoria ? ` (${p.categoria})` : ''}`,
    `Medicamento: ${p.medicamento}`,
    `Cantidad: ${p.cantidad} ${p.unidad}`,
    `Programada: ${cuando(p.fecha_programada, p.atrasada, ahora)}`,
    ...(elegirLote || p.lote === undefined ? [] : [p.lote ? `Lote: ${p.lote}` : 'Ojo: no hay un lote vigente con stock suficiente.']),
    ...(p.resguardo_dias === undefined ? [] : [p.resguardo_dias > 0 ? `Resguardo de leche: ${p.resguardo_dias} días` : 'Sin resguardo de leche']),
    ...(elegirLote ? ['', PEDIR_LOTE] : []),
  ].join('\n');
}

function textoAplicada(r: Aplicacion): string {
  const resguardo = r.resguardo_hasta ? `No entregar leche hasta ${fecha(r.resguardo_hasta)}.` : 'Sin resguardo de leche.';
  if (r.estado === 'ya_registrado') {
    const quien = r.aplicado_por ? ` por ${r.aplicado_por}` : '';
    const cuandoFue = r.fecha_aplicada ? ` el ${fecha(r.fecha_aplicada)}` : '';
    return `Esta dosis ya estaba registrada${quien}${cuandoFue}. No se descontó de nuevo.\n${resguardo}`;
  }
  return `Aplicada: ${r.diio}, ${r.medicamento} ${r.cantidad} ${r.unidad}.\nLote ${r.lote}.\n${resguardo}`;
}

// ---------------------------------------------------------------------------------------------
// Consultar animal
// ---------------------------------------------------------------------------------------------
async function datosAnimal(tg: number, diio: string, d: Dependencias): Promise<Animal> {
  return (await d.rpc('fn_bot_animal', { p_tg: tg, p_diio: diio })) as Animal;
}

export function textoAnimal(a: Animal, soloResguardo: boolean, ahora: Date): string {
  const resguardo = a.resguardo_hasta ? `NO entregar leche hasta ${fecha(a.resguardo_hasta)}.` : 'Sin resguardo vigente: puede entregar leche.';
  if (soloResguardo) return `${a.diio}: ${resguardo}`;
  const lineas = [`${a.diio} (${a.categoria.toLowerCase()}${a.de_baja ? ', de baja' : ''})`, resguardo];
  const pendientes = a.pendientes ?? [];
  if (pendientes.length) {
    lineas.push('', 'Por aplicar:', ...pendientes.map((p) => `• ${cuando(p.fecha_programada, p.atrasada, ahora)}: ${p.medicamento} ${p.cantidad} ${p.unidad}`));
  }
  lineas.push('', 'Dosis aplicadas:');
  if (a.ultimas.length) {
    lineas.push(...a.ultimas.map((u) => `• ${fecha(u.fecha)}: ${u.medicamento} ${u.cantidad} ${u.unidad}${u.por ? `, ${u.por}` : ''}`));
  } else lineas.push('Ninguna.');
  if (a.tratamientos) {
    lineas.push('', 'Tratamientos:');
    if (!a.tratamientos.length) lineas.push('Ninguno.');
    for (const t of a.tratamientos) {
      const estado = t.anulado ? 'anulado' : t.pendientes > 0 ? 'en curso' : 'terminado';
      const que = t.motivo || t.medicamentos || 'Sin motivo';
      lineas.push(`• ${soloDia(t.fecha)}: ${que} (${estado})`);
    }
  }
  return lineas.join('\n');
}

function botonesAnimal(a: Animal, ahora: Date): Botones[][] {
  if (a.puede_registrar === false) return [];
  const aplicar = (a.pendientes ?? []).map((p) => [{
    texto: `Aplicar ${p.medicamento} (${cuando(p.fecha_programada, p.atrasada, ahora).toLowerCase()})`,
    datos: `p:${p.dosis_id}:${a.diio}`,
  }]);
  return [...aplicar, [{ texto: 'Registrar tratamiento a este animal', datos: `a:${a.diio}` }]];
}

// Paso 1 del registro y de la consulta: botones con los animales
async function elegirAnimal(chat: number, tg: number, prefijo: 'a' | 'v', d: Dependencias): Promise<void> {
  const o = (await d.rpc('fn_bot_opciones', { p_tg: tg })) as Opciones;
  if (!o.animales.length) return d.enviar(chat, 'No hay animales activos con DIIO.');
  const botones = o.animales.map((a) => ({ texto: `${a.diio} ${a.categoria.toLowerCase()}`, datos: `${prefijo}:${a.diio}` }));
  const pregunta = prefijo === 'a' ? '¿A qué animal le aplicaste?' : '¿Qué animal quieres consultar?';
  return d.enviar(chat, `${pregunta}\nSi no aparece, escribe su DIIO.`, { inline: [...enFilas(botones, 2), [CANCELAR]] });
}

async function ofrecerAnimal(chat: number, tg: number, diio: string, d: Dependencias): Promise<void> {
  const a = await datosAnimal(tg, diio, d);
  const ahora = ahoraDe(d);
  return d.enviar(chat, textoAnimal(a, false, ahora), { inline: botonesAnimal(a, ahora) });
}

// /vincular correo código. Acepta el código con espacios ("123 456") y el correo en cualquier posición.
export function leerVincular(args: string[]): { correo: string; codigo: string } | null {
  const limpio = (s: string) => s.replace(/^[<(«"']+|[>)»"'.,;:]+$/g, '');
  const i = args.findIndex((a) => a.includes('@'));
  if (i < 0) return null;
  const correo = limpio(args[i]).toLowerCase();
  const codigo = args.filter((_, j) => j !== i).join('').replace(/[\s.\-]/g, '');
  if (!correo || !codigo) return null;
  return { correo, codigo };
}

async function comando(chat: number, tg: number, updateId: number, texto: string, d: Dependencias): Promise<void> {
  const [cmd, ...args] = texto.trim().split(/\s+/);
  const nombre = cmd.toLowerCase().replace(/@.*$/, '');
  switch (nombre) {
    case '/start':
    case '/ayuda':
    case '/help':
    case '/menu':
      return d.enviar(chat, AYUDA, TECLADO_MENU);
    case '/vincular': {
      const v = leerVincular(args);
      if (!v) return d.enviar(chat, USO_VINCULAR);
      const r = await d.rpc('fn_bot_vincular', { p_tg: tg, p_correo: v.correo, p_codigo: v.codigo });
      return d.enviar(chat, String(r), TECLADO_MENU);
    }
    case '/stock':
      return stock(chat, tg, d);
    case '/dosis':
      return dosisPendientes(chat, tg, d);
    case '/animal':
    case '/resguardo':
      if (!args[0]) return elegirAnimal(chat, tg, 'v', d);
      if (nombre === '/resguardo') return d.enviar(chat, textoAnimal(await datosAnimal(tg, args[0], d), true, ahoraDe(d)));
      return ofrecerAnimal(chat, tg, args[0], d);
    case '/registrar':
    case '/tratamiento':
      if (!args.length) return elegirAnimal(chat, tg, 'a', d);
      return registrarTexto(chat, tg, updateId, args.join(' '), d);
    default:
      return mostrarOpciones(chat, d);
  }
}

async function registrarTexto(chat: number, tg: number, updateId: number, texto: string, d: Dependencias): Promise<void> {
  // Primero la vinculación, para no gastar Gemini en mensajes de desconocidos
  await d.rpc('fn_bot_verificar', { p_tg: tg });
  const i = await d.interpretar(texto);
  if (!i.diio || !i.medicamento || !i.cantidad) {
    if (i.diio) return ofrecerAnimal(chat, tg, i.diio, d);
    return mostrarOpciones(chat, d);
  }
  try {
    const r = (await d.rpc('fn_bot_preparar', {
      p_tg: tg, p_chat: chat, p_update: updateId, p_texto: texto,
      p_diio: i.diio, p_medicamento: i.medicamento, p_cantidad: i.cantidad,
    })) as Resumen;
    const { texto: resumen, inline } = await resumenRegistro(r, tg, d);
    return d.enviar(chat, resumen, { inline });
  } catch (e) {
    if (!(e instanceof ErrorUsuario)) throw e;
    return mostrarOpciones(chat, d, `${e.message}
Puedes hacerlo con los botones:`);
  }
}

async function mensaje(msg: Mensaje & { from: { id: number }; text: string }, updateId: number, d: Dependencias): Promise<void> {
  const { chat: { id: chat }, from: { id: tg } } = msg;
  const text = msg.text.trim();
  if (text.startsWith('/')) return comando(chat, tg, updateId, text, d);
  // "vincular correo código" sin la barra
  if (/^vincular\s/i.test(text)) return comando(chat, tg, updateId, `/${text}`, d);
  const boton = text.toLowerCase();
  if (boton === MENU.dosis.toLowerCase()) return dosisPendientes(chat, tg, d);
  if (boton === MENU.tratamiento.toLowerCase()) return elegirAnimal(chat, tg, 'a', d);
  if (boton === MENU.animal.toLowerCase()) return elegirAnimal(chat, tg, 'v', d);
  if (boton === MENU.stock.toLowerCase()) return stock(chat, tg, d);
  if (boton === MENU.ayuda.toLowerCase()) return d.enviar(chat, AYUDA, TECLADO_MENU);
  // Un DIIO solo: mostrar el animal y ofrecer registrar
  return registrarTexto(chat, tg, updateId, text, d);
}

async function boton(q: NonNullable<Update['callback_query']>, updateId: number, d: Dependencias): Promise<void> {
  if (!q.message) return d.responderBoton(q.id);
  const chat = q.message.chat.id;
  const msg = q.message.message_id;
  const tg = q.from.id;
  const [tipo, ...partes] = (q.data ?? '').split(':');

  if (tipo === 'r' || tipo === 'va' || tipo === 's' || tipo === 'h' || tipo === 'd') {
    await d.responderBoton(q.id);
    if (tipo === 'd') return dosisPendientes(chat, tg, d);
    if (tipo === 'r') return elegirAnimal(chat, tg, 'a', d);
    if (tipo === 'va') return elegirAnimal(chat, tg, 'v', d);
    if (tipo === 's') return stock(chat, tg, d);
    return d.enviar(chat, AYUDA, TECLADO_MENU);
  }
  if (tipo === 'x0' || tipo === 'px') {
    await d.responderBoton(q.id);
    return d.editar(chat, msg, 'Cancelado. No se guardó nada.', OPCIONES);
  }
  // Dosis por aplicar: p:<dosis>[:<diio>] muestra el resumen; pc:<dosis>[:<lote>] la aplica (con el lote elegido)
  if (tipo === 'p' && esId(partes[0]) && (partes[1] === undefined || esDiio(partes[1]))) {
    const ahora = ahoraDe(d);
    const p = await buscarPendiente(tg, Number(partes[0]), partes[1], d);
    if (!p) {
      await d.responderBoton(q.id);
      return d.editar(chat, msg, 'Esa dosis ya no está pendiente.', [[{ texto: 'Ver dosis por aplicar', datos: 'd' }]]);
    }
    const lotes = await lotesDe(d, tg, { p_dosis: p.dosis_id });
    await d.responderBoton(q.id);
    if (lotes.length > 1) {
      return d.editar(chat, msg, textoDosis(p, ahora, true), botonesLote(lotes, (l) => `pc:${p.dosis_id}:${l.id}`, { texto: 'Cancelar', datos: 'px' }));
    }
    return d.editar(chat, msg, textoDosis(p, ahora),
      [[{ texto: 'Confirmar', datos: `pc:${p.dosis_id}` }, { texto: 'Cancelar', datos: 'px' }]]);
  }
  if (tipo === 'pc' && esId(partes[0]) && (partes[1] === undefined || esId(partes[1]))) {
    let r: Aplicacion;
    try {
      r = (await d.rpc('fn_bot_aplicar_dosis', {
        p_tg: tg, p_dosis: Number(partes[0]), ...(partes[1] === undefined ? {} : { p_lote: Number(partes[1]) }),
      })) as Aplicacion;
    } catch (e) {
      if (!(e instanceof ErrorUsuario)) throw e;
      await d.responderBoton(q.id);
      return d.editar(chat, msg, `No se pudo guardar: ${e.message}`, [[{ texto: 'Ver dosis por aplicar', datos: 'd' }]]);
    }
    await d.responderBoton(q.id, r.estado === 'aplicada' ? 'Guardado' : undefined);
    return d.editar(chat, msg, textoAplicada(r), [[{ texto: 'Ver dosis por aplicar', datos: 'd' }]]);
  }
  if (tipo === 'v' && esDiio(partes[0])) {
    await d.responderBoton(q.id);
    const a = await datosAnimal(tg, partes[0], d);
    const ahora = ahoraDe(d);
    return d.editar(chat, msg, textoAnimal(a, false, ahora), botonesAnimal(a, ahora));
  }
  if (tipo === 'a' && esDiio(partes[0])) {
    const o = (await d.rpc('fn_bot_opciones', { p_tg: tg })) as Opciones;
    await d.responderBoton(q.id);
    if (!o.medicamentos.length) return d.editar(chat, msg, 'No hay medicamentos con stock. Registra una entrada en el panel.');
    const botones = o.medicamentos.map((m) => [{ texto: `${m.nombre} (${m.stock} ${m.unidad})`, datos: `m:${partes[0]}:${m.id}` }]);
    return d.editar(chat, msg, `Animal ${partes[0]}.\n¿Qué medicamento aplicaste?`, [...botones, [CANCELAR]]);
  }
  if (tipo === 'm' && partes.length === 2 && esDiio(partes[0]) && esId(partes[1])) {
    await d.responderBoton(q.id);
    const botones = CANTIDADES.map((c) => ({ texto: String(c), datos: `q:${partes[0]}:${partes[1]}:${c}` }));
    return d.editar(chat, msg, `Animal ${partes[0]}.\n¿Cuánto aplicaste? (en la unidad del medicamento)\nSi no está la cantidad, escribe el registro completo.`,
      [...enFilas(botones, 3), [CANCELAR]]);
  }
  if (tipo === 'q' && partes.length === 3 && esDiio(partes[0]) && esId(partes[1]) && esId(partes[2])) {
    const r = (await d.rpc('fn_bot_preparar_id', {
      p_tg: tg, p_chat: chat, p_update: updateId, p_texto: 'Registro con botones',
      p_diio: partes[0], p_medicamento_id: Number(partes[1]), p_cantidad: Number(partes[2]),
    })) as Resumen;
    const { texto: resumen, inline } = await resumenRegistro(r, tg, d);
    await d.responderBoton(q.id);
    return d.editar(chat, msg, resumen, inline);
  }
  // c:<mensaje>[:<lote>] guarda (con el lote elegido); x:<mensaje> cancela
  if ((tipo === 'c' || tipo === 'x') && esId(partes[0]) && (partes[1] === undefined || (tipo === 'c' && esId(partes[1])))) {
    const r = (await d.rpc('fn_bot_confirmar', {
      p_tg: tg, p_mensaje: Number(partes[0]), p_confirmar: tipo === 'c', ...(partes[1] === undefined ? {} : { p_lote: Number(partes[1]) }),
    })) as {
      estado: string; error?: string; lote?: string; resguardo_hasta?: string | null;
    };
    await d.responderBoton(q.id, r.estado === 'CONFIRMADO' ? 'Guardado' : undefined);
    const texto =
      r.estado === 'CONFIRMADO'
        ? `Guardado. Se descontó del lote ${r.lote}.` + (r.resguardo_hasta ? `\nNO entregar leche hasta ${fecha(r.resguardo_hasta)}.` : '')
        : r.estado === 'CANCELADO'
          ? r.error ?? 'Cancelado. No se guardó nada.'
          : `No se pudo guardar: ${r.error}`;
    return d.editar(chat, msg, texto);
  }
  return d.responderBoton(q.id);
}

export const SOLO_PRIVADO = 'Por seguridad solo respondo en chat privado. Toca mi nombre y luego «Enviar mensaje».';

export async function procesarUpdate(u: Update, d: Dependencias): Promise<void> {
  const chat = u.message?.chat.id ?? u.callback_query?.message?.chat.id;
  // En grupos y canales no se muestra nada: los datos sanitarios y el código de vinculación quedarían a la vista de todos.
  // Solo se contesta un comando (/algo) para explicar; el resto se ignora en silencio para no llenar el grupo.
  const tipoChat = u.message?.chat.type ?? u.callback_query?.message?.chat.type;
  if (tipoChat !== undefined && tipoChat !== 'private') {
    if (u.callback_query) return d.responderBoton(u.callback_query.id, SOLO_PRIVADO).catch(() => undefined);
    if (chat !== undefined && u.message?.text?.trim().startsWith('/')) return d.enviar(chat, SOLO_PRIVADO).catch(() => undefined);
    return;
  }
  try {
    if (u.callback_query) return await boton(u.callback_query, u.update_id, d);
    const msg = u.message;
    if (!msg?.text || !msg.from) return;
    return await mensaje(msg as Mensaje & { from: { id: number }; text: string }, u.update_id, d);
  } catch (e) {
    if (chat === undefined) return;
    if (u.callback_query) await d.responderBoton(u.callback_query.id).catch(() => undefined);
    await d.enviar(chat, e instanceof ErrorUsuario ? e.message : 'Ocurrió un error. Intenta de nuevo en un momento.');
  }
}
