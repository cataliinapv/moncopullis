import type { PostgrestError } from '@supabase/supabase-js'
import {
  accionLegible, cambiosLegibles, cosaLegible, diaSiguiente, ESTADOS_ALERTA, fechaLegible, humanizarTexto,
  idsReferenciados, inicioDiaChile, LIMITE_FILAS, nombrePersona, origenLegible, referenciasVacias, siNo,
  type CambioAuditoria, type Referencias,
} from '../lib/exportar'
import {
  CATEGORIAS, ESTADOS_DOSIS, ESTADOS_PRODUCTIVOS, etiqueta, MOTIVOS_AJUSTE, MOTIVOS_BAJA, ORIGENES, referenciaAlerta,
  ROLES, SEXOS, TIPOS_ALERTA, TIPOS_MOVIMIENTO, cantidadConSigno,
} from '../lib/etiquetas'
import { formatoChip } from '../lib/lectura'
import { textoDiio } from '../lib/formato'
import { getSupabase } from '../lib/supabase'
import { estadoStock } from '../lib/vencimiento'
import type { Celda, ColumnaXlsx, TipoColumna } from '../lib/xlsx'
import { comprobar, ErrorDatos } from './base'
import type { Alerta } from './tipos'

// ---------------------------------------------------------------------
// Usuarios con nombre (fn_usuarios_publico: sin correo, RUT ni Telegram)
// ---------------------------------------------------------------------

export interface UsuarioPublico { id: number; nombres: string; apellidos: string; rol: string }

let cacheUsuarios: { cuando: number; datos: Promise<UsuarioPublico[]> } | null = null

/** Nombres de todas las cuentas. Se guarda un minuto para no repetir la consulta en cada página. */
export function listarUsuariosPublico(): Promise<UsuarioPublico[]> {
  if (cacheUsuarios && Date.now() - cacheUsuarios.cuando < 60_000) return cacheUsuarios.datos
  const datos = (async () => {
    const res = await getSupabase().rpc('fn_usuarios_publico')
    return comprobar(res as { data: UsuarioPublico[] | null; error: PostgrestError | null })
  })()
  cacheUsuarios = { cuando: Date.now(), datos }
  datos.catch(() => { cacheUsuarios = null })
  return datos
}

export function mapaUsuarios(lista: UsuarioPublico[]): Map<number, string> {
  return new Map(lista.map((u) => [u.id, nombrePersona(u)]))
}

// ---------------------------------------------------------------------
// Módulos
// ---------------------------------------------------------------------

export type ClaveModulo = 'tratamientos' | 'inventario' | 'movimientos' | 'animales' | 'historial' | 'alertas' | 'usuarios'

export interface Modulo {
  clave: ClaveModulo
  titulo: string
  /** Qué trae el archivo, en una línea. */
  detalle: string
  soloAdmin: boolean
  /** Texto del filtro por persona; si falta, el módulo no se filtra por persona. */
  filtroUsuario?: string
  /** Qué fecha usan los filtros Desde/Hasta; si falta, el módulo no se filtra por fecha. */
  filtroFecha?: string
}

export const MODULOS: Modulo[] = [
  {
    clave: 'tratamientos', titulo: 'Tratamientos y dosis', soloAdmin: false,
    detalle: 'Cada dosis: animal, remedio y quién la puso.',
    filtroUsuario: 'Quien registró el tratamiento o aplicó la dosis', filtroFecha: 'Fecha del tratamiento',
  },
  {
    clave: 'inventario', titulo: 'Inventario', soloAdmin: false,
    detalle: 'Cuánto queda de cada remedio y cuándo vence.',
  },
  {
    clave: 'movimientos', titulo: 'Movimientos de stock', soloAdmin: false,
    detalle: 'Lo que entró y salió de bodega.',
    filtroUsuario: 'Quien registró el movimiento', filtroFecha: 'Fecha del movimiento',
  },
  {
    clave: 'animales', titulo: 'Animales', soloAdmin: false,
    detalle: 'Todos los animales, con su chip, madre y padre.',
  },
  {
    clave: 'historial', titulo: 'Historial', soloAdmin: false,
    detalle: 'Quién cambió qué y cuándo.',
    filtroUsuario: 'Quien hizo el cambio', filtroFecha: 'Fecha del cambio',
  },
  {
    clave: 'alertas', titulo: 'Alertas', soloAdmin: true,
    detalle: 'Alertas abiertas y resueltas.',
    filtroUsuario: 'Quien resolvió la alerta', filtroFecha: 'Fecha de la alerta',
  },
  {
    clave: 'usuarios', titulo: 'Usuarios', soloAdmin: true,
    detalle: 'Cuentas del sistema con su rol y si tienen Telegram.',
  },
]

/** Módulos que el rol puede exportar (según las políticas de lectura). */
export function modulosPara(rol: string | null | undefined): Modulo[] {
  if (rol === 'ADMIN') return MODULOS
  return rol === 'AUDITOR' ? MODULOS.filter((m) => !m.soloAdmin) : []
}

export interface FiltrosExportacion {
  usuarioId: number | null
  /** 'AAAA-MM-DD' (inclusive) */
  desde: string | null
  /** 'AAAA-MM-DD' (inclusive) */
  hasta: string | null
}

export interface TablaExportada {
  columnas: ColumnaXlsx[]
  filas: Celda[][]
  /** true si se alcanzó el límite de filas. */
  truncado: boolean
}

const col = (titulo: string, tipo: TipoColumna = 'texto'): ColumnaXlsx => ({ titulo, tipo })

// ---------------------------------------------------------------------
// Lectura por páginas
// ---------------------------------------------------------------------

type Respuesta = PromiseLike<{ data: unknown[] | null; error: PostgrestError | null }>

const TAMANO_PAGINA = 1000

/** Lee de a páginas hasta `limite` filas (+1 para saber si había más). */
async function leerPaginas<T>(pedir: (desde: number, hasta: number) => Respuesta, limite = LIMITE_FILAS): Promise<T[]> {
  const filas: T[] = []
  const tope = limite + 1
  while (filas.length < tope) {
    const desde = filas.length
    const hasta = Math.min(desde + TAMANO_PAGINA, tope) - 1
    const pagina = comprobar(await pedir(desde, hasta)) as T[]
    filas.push(...pagina)
    if (pagina.length < hasta - desde + 1) break
  }
  return filas
}

function recortar<T>(filas: T[], limite = LIMITE_FILAS): { filas: T[]; truncado: boolean } {
  return filas.length > limite ? { filas: filas.slice(0, limite), truncado: true } : { filas, truncado: false }
}

function rangoFechas(f: FiltrosExportacion): { desde: string | null; hasta: string | null } {
  return {
    desde: f.desde ? inicioDiaChile(f.desde) : null,
    hasta: f.hasta ? inicioDiaChile(diaSiguiente(f.hasta)) : null,
  }
}

async function mapaSimple(tabla: string, campo: string, ids?: number[]): Promise<Map<number, string>> {
  const mapa = new Map<number, string>()
  const agregar = (filas: Record<string, unknown>[]) => {
    for (const f of filas) mapa.set(Number(f.id), String(f[campo] ?? '').trim())
  }
  if (!ids) {
    agregar(await leerPaginas<Record<string, unknown>>((d, h) =>
      getSupabase().from(tabla).select(`id, ${campo}`).order('id').range(d, h), 50_000))
    return mapa
  }
  // De a 200 ids para no armar direcciones demasiado largas.
  for (let i = 0; i < ids.length; i += 200) {
    const res = await getSupabase().from(tabla).select(`id, ${campo}`).in('id', ids.slice(i, i + 200))
    agregar(comprobar(res) as unknown as Record<string, unknown>[])
  }
  return mapa
}

const mapaLotes = (ids?: number[]) => mapaSimple('lote', 'numero_lote', ids)
const mapaPropietarios = (ids?: number[]) => mapaSimple('propietario', 'nombre_completo', ids)
const mapaMedicamentos = (ids?: number[]) => mapaSimple('medicamento', 'nombre_comercial', ids)
async function mapaAnimales(ids?: number[]): Promise<Map<number, string>> {
  const m = await mapaSimple('animal', 'diio', ids)
  for (const [k, v] of m) m.set(k, textoDiio(v))
  return m
}

// ---------------------------------------------------------------------
// Tratamientos y dosis
// ---------------------------------------------------------------------

export interface RegistroDosis {
  id: number
  cantidad: number
  estado: string
  fecha_programada: string | null
  fecha_aplicada: string | null
  aplicado_por: number | null
  origen: string | null
  fin_resguardo_leche: string | null
  motivo_estado: string | null
  lote_id: number | null
  medicamento: { nombre_comercial: string; unidad_base: string } | null
  tratamiento: {
    fecha_creacion: string
    motivo: string | null
    creado_por: number | null
    fecha_anulacion: string | null
    animal: { diio: string | null } | null
  } | null
}

export const COLUMNAS_TRATAMIENTOS: ColumnaXlsx[] = [
  col('Fecha', 'fechaHora'), col('Animal (DIIO)'), col('Motivo'), col('Medicamento'), col('Cantidad', 'numero'),
  col('Unidad'), col('Fecha programada', 'fechaHora'), col('Estado'), col('Fecha aplicada', 'fechaHora'), col('Lote'),
  col('Registrado por'), col('Aplicada por'), col('Origen'), col('Motivo del estado'), col('Resguardo de leche hasta', 'fechaHora'),
]

export function filasTratamientos(dosis: RegistroDosis[], refs: Referencias): Celda[][] {
  const orden = [...dosis].sort((a, b) =>
    (a.tratamiento?.fecha_creacion ?? '').localeCompare(b.tratamiento?.fecha_creacion ?? '')
    || (a.fecha_programada ?? '').localeCompare(b.fecha_programada ?? ''))
  return orden.map((d) => [
    d.tratamiento?.fecha_creacion ?? null,
    textoDiio(d.tratamiento?.animal?.diio),
    d.tratamiento?.motivo ?? '',
    d.medicamento?.nombre_comercial ?? '',
    Number(d.cantidad),
    d.medicamento?.unidad_base ?? '',
    d.fecha_programada,
    etiqueta(ESTADOS_DOSIS, d.estado),
    d.fecha_aplicada,
    d.lote_id !== null ? refs.lotes.get(d.lote_id) ?? '' : '',
    d.tratamiento?.creado_por ? refs.usuarios.get(d.tratamiento.creado_por) ?? '' : '',
    d.aplicado_por ? refs.usuarios.get(d.aplicado_por) ?? '' : '',
    origenLegible(d.origen),
    humanizarTexto(d.motivo_estado),
    d.fin_resguardo_leche,
  ])
}

const COLS_DOSIS =
  'id, cantidad, estado, fecha_programada, fecha_aplicada, aplicado_por, origen, fin_resguardo_leche, motivo_estado, lote_id, ' +
  'medicamento:medicamento_id(nombre_comercial, unidad_base), ' +
  'tratamiento:tratamiento_id!inner(fecha_creacion, motivo, creado_por, fecha_anulacion, animal:animal_id(diio))'

async function leerDosis(f: FiltrosExportacion, porCreador: boolean): Promise<RegistroDosis[]> {
  const { desde, hasta } = rangoFechas(f)
  return leerPaginas<RegistroDosis>((d, h) => {
    let q = getSupabase().from('dosis').select(COLS_DOSIS)
    if (desde) q = q.gte('tratamiento.fecha_creacion', desde)
    if (hasta) q = q.lt('tratamiento.fecha_creacion', hasta)
    if (f.usuarioId !== null) q = porCreador ? q.eq('tratamiento.creado_por', f.usuarioId) : q.eq('aplicado_por', f.usuarioId)
    return q.order('id').range(d, h)
  })
}

async function exportarTratamientos(f: FiltrosExportacion, refs: Referencias): Promise<TablaExportada> {
  let dosis: RegistroDosis[]
  if (f.usuarioId === null) {
    dosis = await leerDosis(f, false)
  } else {
    // Quien registró el tratamiento o quien aplicó la dosis: dos consultas y se unen sin repetir.
    const [aplicadas, creadas] = await Promise.all([leerDosis(f, false), leerDosis(f, true)])
    const vistas = new Map<number, RegistroDosis>()
    for (const x of [...aplicadas, ...creadas]) vistas.set(x.id, x)
    dosis = [...vistas.values()].sort((a, b) => a.id - b.id)
  }
  const { filas, truncado } = recortar(dosis)
  refs.lotes = await mapaLotes([...new Set(filas.map((x) => x.lote_id).filter((x): x is number => x !== null))])
  return { columnas: COLUMNAS_TRATAMIENTOS, filas: filasTratamientos(filas, refs), truncado }
}

// ---------------------------------------------------------------------
// Inventario
// ---------------------------------------------------------------------

export interface RegistroInventario {
  nombre_comercial: string
  principio_activo: string | null
  unidad_base: string
  stock_actual: number
  stock_minimo: number
  lote: { numero_lote: string; fecha_vencimiento: string; stock_lote: number; activo: boolean }[] | null
}

export const COLUMNAS_INVENTARIO: ColumnaXlsx[] = [
  col('Medicamento'), col('Principio activo'), col('Unidad'), col('Stock total', 'numero'), col('Stock mínimo', 'numero'),
  col('Estado'), col('Lote'), col('Vencimiento', 'fecha'), col('Stock del lote', 'numero'),
]

export function filasInventario(meds: RegistroInventario[]): Celda[][] {
  const filas: Celda[][] = []
  for (const m of meds) {
    const base: Celda[] = [
      m.nombre_comercial, m.principio_activo ?? '', m.unidad_base, Number(m.stock_actual), Number(m.stock_minimo),
      estadoStock(Number(m.stock_actual), Number(m.stock_minimo)) === 'bajo' ? 'Bajo mínimo' : 'OK',
    ]
    const lotes = (m.lote ?? []).filter((l) => l.activo).sort((a, b) => a.fecha_vencimiento.localeCompare(b.fecha_vencimiento))
    if (lotes.length === 0) filas.push([...base, 'Sin lotes', null, null])
    for (const l of lotes) filas.push([...base, l.numero_lote, l.fecha_vencimiento, Number(l.stock_lote)])
  }
  return filas
}

async function exportarInventario(): Promise<TablaExportada> {
  const meds = await leerPaginas<RegistroInventario>((d, h) =>
    getSupabase()
      .from('medicamento')
      .select('nombre_comercial, principio_activo, unidad_base, stock_actual, stock_minimo, lote!lote_medicamento_id_fkey(numero_lote, fecha_vencimiento, stock_lote, activo)')
      .eq('activo', true)
      .order('nombre_comercial')
      .order('id')
      .range(d, h))
  const { filas, truncado } = recortar(filasInventario(meds))
  return { columnas: COLUMNAS_INVENTARIO, filas, truncado: truncado || meds.length > LIMITE_FILAS }
}

// ---------------------------------------------------------------------
// Movimientos de stock
// ---------------------------------------------------------------------

export interface RegistroMovimiento {
  fecha_evento: string
  tipo: string
  cantidad: number
  motivo: string | null
  observaciones: string | null
  usuario_id: number | null
  origen: string | null
  lote_id: number | null
  medicamento_id: number
}

export const COLUMNAS_MOVIMIENTOS: ColumnaXlsx[] = [
  col('Fecha', 'fechaHora'), col('Medicamento'), col('Lote'), col('Movimiento'), col('Cantidad', 'numero'),
  col('Usuario'), col('Origen'), col('Observaciones'),
]

export function textoMovimiento(tipo: string, motivo: string | null): string {
  const t = etiqueta(TIPOS_MOVIMIENTO, tipo)
  return motivo ? `${t} (${etiqueta(MOTIVOS_AJUSTE, motivo).toLowerCase()})` : t
}

export function filasMovimientos(movs: RegistroMovimiento[], refs: Referencias): Celda[][] {
  return [...movs]
    .sort((a, b) => a.fecha_evento.localeCompare(b.fecha_evento))
    .map((m) => [
      m.fecha_evento,
      refs.medicamentos.get(m.medicamento_id) ?? '',
      m.lote_id !== null ? refs.lotes.get(m.lote_id) ?? '' : '',
      textoMovimiento(m.tipo, m.motivo),
      cantidadConSigno(m.tipo, Number(m.cantidad)),
      m.usuario_id ? refs.usuarios.get(m.usuario_id) ?? '' : '',
      origenLegible(m.origen),
      humanizarTexto(m.observaciones),
    ])
}

async function exportarMovimientos(f: FiltrosExportacion, refs: Referencias): Promise<TablaExportada> {
  const { desde, hasta } = rangoFechas(f)
  const movs = await leerPaginas<RegistroMovimiento>((d, h) => {
    let q = getSupabase()
      .from('movimiento_inventario')
      .select('fecha_evento, tipo, cantidad, motivo, observaciones, usuario_id, origen, lote_id, medicamento_id')
    if (desde) q = q.gte('fecha_evento', desde)
    if (hasta) q = q.lt('fecha_evento', hasta)
    if (f.usuarioId !== null) q = q.eq('usuario_id', f.usuarioId)
    return q.order('id').range(d, h)
  })
  const { filas, truncado } = recortar(movs)
  const [lotes, meds] = await Promise.all([
    mapaLotes([...new Set(filas.map((m) => m.lote_id).filter((x): x is number => x !== null))]),
    mapaMedicamentos([...new Set(filas.map((m) => m.medicamento_id))]),
  ])
  refs.lotes = lotes
  refs.medicamentos = meds
  return { columnas: COLUMNAS_MOVIMIENTOS, filas: filasMovimientos(filas, refs), truncado }
}

// ---------------------------------------------------------------------
// Animales
// ---------------------------------------------------------------------

export interface RegistroAnimal {
  id: number
  diio: string | null
  categoria: string | null
  estado_productivo: string | null
  propietario_id: number | null
  fecha_nacimiento: string | null
  madre_id: number | null
  fecha_baja: string | null
  motivo_baja: string | null
  origen_ingreso: string | null
  observaciones: string | null
  /** 0024 (opcionales: un archivo de antes no los trae) */
  chip?: string | null
  sexo?: string | null
  padre_id?: number | null
  padre_externo?: string | null
}

export const COLUMNAS_ANIMALES: ColumnaXlsx[] = [
  col('DIIO'), col('Chip'), col('Categoría'), col('Sexo'), col('Estado productivo'), col('Propietario'), col('Nacimiento', 'fecha'),
  col('Madre (DIIO)'), col('Padre'), col('Origen'), col('Activo'), col('Fecha de baja', 'fecha'), col('Motivo de baja'), col('Observaciones'),
]

const vacio = (mapa: Record<string, string>, c: string | null): string => (c ? etiqueta(mapa, c) : '')

export function filasAnimales(animales: RegistroAnimal[], refs: Referencias): Celda[][] {
  return animales.map((a) => [
    textoDiio(a.diio),
    a.chip ? formatoChip(a.chip) : '',
    vacio(CATEGORIAS, a.categoria),
    vacio(SEXOS, a.sexo ?? null),
    vacio(ESTADOS_PRODUCTIVOS, a.estado_productivo),
    a.propietario_id !== null ? refs.propietarios.get(a.propietario_id) ?? '' : '',
    a.fecha_nacimiento,
    a.madre_id !== null ? refs.animales.get(a.madre_id) ?? '' : '',
    a.padre_id ? refs.animales.get(a.padre_id) ?? '' : a.padre_externo ?? '',
    vacio(ORIGENES, a.origen_ingreso),
    siNo(a.fecha_baja === null),
    a.fecha_baja,
    vacio(MOTIVOS_BAJA, a.motivo_baja),
    a.observaciones ?? '',
  ])
}

async function exportarAnimales(refs: Referencias): Promise<TablaExportada> {
  const animales = await leerPaginas<RegistroAnimal>((d, h) =>
    getSupabase()
      .from('animal')
      .select('id, diio, categoria, estado_productivo, propietario_id, fecha_nacimiento, madre_id, fecha_baja, motivo_baja, origen_ingreso, observaciones, chip, sexo, padre_id, padre_externo')
      .order('diio', { nullsFirst: false })
      .order('id')
      .range(d, h))
  const { filas, truncado } = recortar(animales)
  refs.animales = new Map(animales.map((a) => [a.id, textoDiio(a.diio)]))
  const faltan = [...new Set(filas.flatMap((a) => [a.madre_id, a.padre_id ?? null]).filter((x): x is number => x !== null && !refs.animales.has(x)))]
  if (faltan.length > 0) for (const [k, v] of await mapaAnimales(faltan)) refs.animales.set(k, v)
  refs.propietarios = await mapaPropietarios()
  return { columnas: COLUMNAS_ANIMALES, filas: filasAnimales(filas, refs), truncado }
}

// ---------------------------------------------------------------------
// Historial (auditoría)
// ---------------------------------------------------------------------

export interface RegistroAuditoriaCompleto {
  id: number
  fecha: string
  usuario_id: number | null
  accion: string
  entidad: string
  origen: string | null
  descripcion: string | null
  auditoria_detalle: CambioAuditoria[] | null
}

export const COLUMNAS_HISTORIAL: ColumnaXlsx[] = [
  col('Fecha', 'fecha'), col('Hora', 'hora'), col('Usuario'), col('Acción'), col('Qué'), col('Desde'),
  col('Detalle'), col('Cambios'),
]

export function nombreUsuario(id: number | null, refs: Referencias): string {
  if (id === null) return 'El sistema'
  return refs.usuarios.get(id) ?? 'Usuario sin nombre'
}

export function filasHistorial(registros: RegistroAuditoriaCompleto[], refs: Referencias): Celda[][] {
  return [...registros]
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
    .map((r) => [
      r.fecha,
      r.fecha,
      nombreUsuario(r.usuario_id, refs),
      accionLegible(r.accion),
      cosaLegible(r.entidad),
      origenLegible(r.origen),
      humanizarTexto(r.descripcion),
      cambiosLegibles(r.auditoria_detalle, refs).join('\n'),
    ])
}

/** Completa las referencias con los nombres de lotes, animales, etc. que aparecen en los cambios. */
export async function resolverReferencias(cambios: CambioAuditoria[], refs: Referencias): Promise<void> {
  const ids = idsReferenciados(cambios)
  const [lotes, animales, propietarios, medicamentos] = await Promise.all([
    mapaLotes(ids.lotes), mapaAnimales(ids.animales), mapaPropietarios(ids.propietarios), mapaMedicamentos(ids.medicamentos),
  ])
  for (const [k, v] of lotes) refs.lotes.set(k, v)
  for (const [k, v] of animales) refs.animales.set(k, v)
  for (const [k, v] of propietarios) refs.propietarios.set(k, v)
  for (const [k, v] of medicamentos) refs.medicamentos.set(k, v)
}

const COLS_AUDITORIA = 'id, fecha, usuario_id, accion, entidad, origen, descripcion, auditoria_detalle(campo, valor_anterior, valor_nuevo)'

async function exportarHistorial(f: FiltrosExportacion, refs: Referencias): Promise<TablaExportada> {
  const { desde, hasta } = rangoFechas(f)
  const registros = await leerPaginas<RegistroAuditoriaCompleto>((d, h) => {
    let q = getSupabase().from('auditoria').select(COLS_AUDITORIA)
    if (desde) q = q.gte('fecha', desde)
    if (hasta) q = q.lt('fecha', hasta)
    if (f.usuarioId !== null) q = q.eq('usuario_id', f.usuarioId)
    return q.order('id').range(d, h)
  })
  const { filas, truncado } = recortar(registros)
  await resolverReferencias(filas.flatMap((r) => r.auditoria_detalle ?? []), refs)
  return { columnas: COLUMNAS_HISTORIAL, filas: filasHistorial(filas, refs), truncado }
}

// ---------------------------------------------------------------------
// Alertas (solo ADMIN)
// ---------------------------------------------------------------------

export type RegistroAlerta = Alerta & { resuelta_por: number | null }

export const COLUMNAS_ALERTAS: ColumnaXlsx[] = [
  col('Fecha', 'fechaHora'), col('Tipo'), col('Referencia'), col('Estado'), col('Resuelta el', 'fechaHora'),
  col('Resuelta por'), col('Comentario'),
]

export function filasAlertas(alertas: RegistroAlerta[], refs: Referencias): Celda[][] {
  return [...alertas]
    .sort((a, b) => a.fecha_creacion.localeCompare(b.fecha_creacion))
    .map((a) => {
      const ref = referenciaAlerta(a)
      return [
        a.fecha_creacion,
        etiqueta(TIPOS_ALERTA, a.tipo),
        ref === '—' ? '' : ref,
        etiqueta(ESTADOS_ALERTA, a.estado),
        a.fecha_resolucion,
        a.resuelta_por ? refs.usuarios.get(a.resuelta_por) ?? '' : '',
        humanizarTexto(a.comentario),
      ]
    })
}

async function exportarAlertas(f: FiltrosExportacion, refs: Referencias): Promise<TablaExportada> {
  const { desde, hasta } = rangoFechas(f)
  const alertas = await leerPaginas<RegistroAlerta>((d, h) => {
    let q = getSupabase()
      .from('alerta')
      .select(
        'id, tipo, estado, fecha_creacion, fecha_resolucion, resuelta_por, comentario, medicamento:medicamento_id(nombre_comercial), lote:lote_id(numero_lote, medicamento:medicamento_id(nombre_comercial)), dosis:dosis_id(medicamento:medicamento_id(nombre_comercial), tratamiento:tratamiento_id(animal:animal_id(diio)))',
      )
    if (desde) q = q.gte('fecha_creacion', desde)
    if (hasta) q = q.lt('fecha_creacion', hasta)
    if (f.usuarioId !== null) q = q.eq('resuelta_por', f.usuarioId)
    return q.order('id').range(d, h)
  })
  const { filas, truncado } = recortar(alertas)
  return { columnas: COLUMNAS_ALERTAS, filas: filasAlertas(filas, refs), truncado }
}

// ---------------------------------------------------------------------
// Usuarios (solo ADMIN)
// ---------------------------------------------------------------------

export interface RegistroUsuario {
  nombres: string
  apellidos: string
  email: string
  rol: string
  activo: boolean
  telegram_user_id: number | null
  ultimo_acceso: string | null
}

export const COLUMNAS_USUARIOS: ColumnaXlsx[] = [
  col('Nombre'), col('Correo'), col('Rol'), col('Activo'), col('Telegram'), col('Último ingreso', 'fechaHora'),
]

export function filasUsuarios(usuarios: RegistroUsuario[]): Celda[][] {
  return usuarios.map((u) => [
    nombrePersona(u), u.email, etiqueta(ROLES, u.rol), siNo(u.activo),
    u.telegram_user_id !== null ? 'Vinculado' : 'No vinculado', u.ultimo_acceso,
  ])
}

async function exportarUsuarios(): Promise<TablaExportada> {
  const usuarios = await leerPaginas<RegistroUsuario>((d, h) =>
    getSupabase()
      .from('usuario')
      .select('nombres, apellidos, email, rol, activo, telegram_user_id, ultimo_acceso')
      .order('nombres')
      .order('id')
      .range(d, h))
  const { filas, truncado } = recortar(usuarios)
  return { columnas: COLUMNAS_USUARIOS, filas: filasUsuarios(filas), truncado }
}

// ---------------------------------------------------------------------

/** Lee y "humaniza" un módulo: columnas en palabras, sin ids, Sí/No y fechas en hora de Chile. */
export async function obtenerModulo(clave: ClaveModulo, filtros: FiltrosExportacion): Promise<TablaExportada> {
  const refs = referenciasVacias()
  refs.usuarios = mapaUsuarios(await listarUsuariosPublico())
  switch (clave) {
    case 'tratamientos': return exportarTratamientos(filtros, refs)
    case 'inventario': return exportarInventario()
    case 'movimientos': return exportarMovimientos(filtros, refs)
    case 'animales': return exportarAnimales(refs)
    case 'historial': return exportarHistorial(filtros, refs)
    case 'alertas': return exportarAlertas(filtros, refs)
    case 'usuarios': return exportarUsuarios()
    default: throw new ErrorDatos('Módulo no válido.')
  }
}

/** Texto de los filtros para el registro de la exportación ("Persona: Ana Pérez; desde 01-11-2026"). */
export function textoFiltros(f: FiltrosExportacion, nombre: string | null): string {
  const partes: string[] = []
  if (f.usuarioId !== null && nombre) partes.push(`Persona: ${nombre}`)
  if (f.desde) partes.push(`desde ${fechaLegible(f.desde)}`)
  if (f.hasta) partes.push(`hasta ${fechaLegible(f.hasta)}`)
  return partes.join('; ')
}

// ---------------------------------------------------------------------
// Historial en pantalla (página de a 50, con filtros)
// ---------------------------------------------------------------------

export const FILAS_HISTORIAL = 50

export interface RegistroHistorial {
  id: number
  fecha: string
  accion: string
  entidad: string
  origen: string | null
  usuario: { nombres: string; apellidos: string } | null
  usuarioId: number | null
  descripcion: string
  cambios: string[]
}

export interface FiltrosHistorial { usuarioId: number | null; origen: string | null }

export interface PaginaHistorial { filas: RegistroHistorial[]; hayMas: boolean }

/** Una página del historial con el nombre de quien hizo cada cambio (también para el AUDITOR). */
export async function listarHistorial(pagina: number, filtros: FiltrosHistorial): Promise<PaginaHistorial> {
  const desde = pagina * FILAS_HISTORIAL
  let q = getSupabase().from('auditoria').select(COLS_AUDITORIA)
  if (filtros.usuarioId !== null) q = q.eq('usuario_id', filtros.usuarioId)
  if (filtros.origen) q = q.eq('origen', filtros.origen)
  // Se pide una fila de más para saber si existe una página siguiente.
  const [res, usuarios] = await Promise.all([
    q.order('fecha', { ascending: false }).order('id', { ascending: false }).range(desde, desde + FILAS_HISTORIAL),
    listarUsuariosPublico(),
  ])
  const registros = comprobar(res) as unknown as RegistroAuditoriaCompleto[]
  const visibles = registros.slice(0, FILAS_HISTORIAL)
  const refs = referenciasVacias()
  const porId = new Map(usuarios.map((u) => [u.id, u]))
  refs.usuarios = mapaUsuarios(usuarios)
  await resolverReferencias(visibles.flatMap((r) => r.auditoria_detalle ?? []), refs)
  return {
    hayMas: registros.length > FILAS_HISTORIAL,
    filas: visibles.map((r) => {
      const u = r.usuario_id !== null ? porId.get(r.usuario_id) : undefined
      return {
        id: r.id,
        fecha: r.fecha,
        accion: r.accion,
        entidad: r.entidad,
        origen: r.origen,
        usuarioId: r.usuario_id,
        usuario: r.usuario_id === null ? null : u ? { nombres: u.nombres, apellidos: u.apellidos } : { nombres: 'Usuario', apellidos: 'sin nombre' },
        descripcion: humanizarTexto(r.descripcion),
        cambios: cambiosLegibles(r.auditoria_detalle, refs),
      }
    }),
  }
}
