import { getSupabase } from '../lib/supabase'
import { CATEGORIAS, etiqueta } from '../lib/etiquetas'
import { comprobar, comprobarConteo } from './base'
import type { Dosis } from './tipos'

/** Días hacia adelante que se muestran como "Próximas" en la pantalla de dosis. */
export const DIAS_PROXIMAS = 3
const MS_DIA = 86_400_000

// ---------------------------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------------------------

/** Dosis con quién la aplicó y desde dónde (el nombre sale de fn_usuarios_publico). */
export interface DosisConAutor extends Dosis {
  aplicado_por: number | null
  origen: string | null
  /** "Nombre Apellido" si se pudo leer; null si no hay nombre disponible. */
  autor: string | null
}

/** Dosis de la pantalla "Dosis por aplicar": con el animal del tratamiento. */
export interface DosisDelDia extends DosisConAutor {
  animal: { diio: string | null; categoria: string | null } | null
}

export type Momento = 'atrasada' | 'hoy' | 'proxima'

// ---------------------------------------------------------------------------------------------
// Lógica pura (con pruebas en dosis.test.ts)
// ---------------------------------------------------------------------------------------------

/** Medianoche local del día de `ahora`. */
export function inicioDelDia(ahora: Date): Date {
  return new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate())
}

/** Misma regla que el servidor y la app: atrasada si la hora programada ya pasó. */
export function momentoDosis(fechaProgramada: string | null, ahora: Date = new Date()): Momento {
  if (!fechaProgramada) return 'hoy'
  const f = new Date(fechaProgramada)
  if (f.getTime() < ahora.getTime()) return 'atrasada'
  const manana = inicioDelDia(ahora).getTime() + MS_DIA
  return f.getTime() < manana ? 'hoy' : 'proxima'
}

export const TEXTO_MOMENTO: Record<Momento, string> = { atrasada: 'Atrasada', hoy: 'Hoy', proxima: 'Próxima' }

const fechaMs = (d: { fecha_programada: string | null }) =>
  d.fecha_programada ? new Date(d.fecha_programada).getTime() : Number.POSITIVE_INFINITY

export interface Agrupadas<T> {
  /** Atrasadas y de hoy: las atrasadas primero (la más antigua arriba), luego las de hoy por hora. */
  porAplicar: T[]
  proximas: T[]
  atrasadas: number
}

export function agruparDosis<T extends { id: number; fecha_programada: string | null }>(
  lista: T[],
  ahora: Date = new Date(),
): Agrupadas<T> {
  const orden = [...lista].sort((a, b) => fechaMs(a) - fechaMs(b) || a.id - b.id)
  const porAplicar: T[] = []
  const proximas: T[] = []
  let atrasadas = 0
  for (const d of orden) {
    const m = momentoDosis(d.fecha_programada, ahora)
    if (m === 'proxima') proximas.push(d)
    else {
      if (m === 'atrasada') atrasadas++
      porAplicar.push(d)
    }
  }
  // Al ordenar por fecha las atrasadas (hora ya pasada) quedan siempre antes que las de hoy
  return { porAplicar, proximas, atrasadas }
}

/** "3 por aplicar · 1 atrasada". */
export function textoContadores(total: number, atrasadas: number): string {
  const base = `${total} por aplicar`
  if (atrasadas <= 0) return base
  return `${base} · ${atrasadas} ${atrasadas === 1 ? 'atrasada' : 'atrasadas'}`
}

const dos = (n: number): string => String(n).padStart(2, '0')
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']

export function textoHora(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : `${dos(d.getHours())}:${dos(d.getMinutes())}`
}

/** "mar 08-12" */
export function textoDia(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : `${DIAS[d.getDay()]} ${dos(d.getDate())}-${dos(d.getMonth() + 1)}`
}

/** Hoy: "Hoy"; ayer: "Ayer"; otro día: "mar 08-12". */
export function textoFechaCorta(iso: string | null, ahora: Date = new Date()): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const dif = Math.round((inicioDelDia(d).getTime() - inicioDelDia(ahora).getTime()) / MS_DIA)
  if (dif === 0) return 'Hoy'
  if (dif === -1) return 'Ayer'
  if (dif === 1) return 'Mañana'
  return textoDia(iso)
}

export function textoCategoria(categoria: string | null | undefined): string | null {
  return categoria ? etiqueta(CATEGORIAS, categoria) : null
}

export const ORIGEN_CORTO: Record<string, string> = { APPMOVIL: 'App', WEBAPP: 'Panel', TELEGRAM: 'Telegram' }

export function nombreCompleto(u: { nombres: string | null; apellidos: string | null } | null | undefined): string | null {
  if (!u) return null
  const t = `${u.nombres ?? ''} ${u.apellidos ?? ''}`.replace(/\s+/g, ' ').trim()
  return t || null
}

/** "Aplicada por Liliana Bravo · Hoy 10:32 · desde App". Sin nombre: "Aplicada por Operario". */
export function textoAplicadaPor(
  d: { fecha_aplicada: string | null; origen: string | null; aplicado_por: number | null; autor: string | null },
  ahora: Date = new Date(),
): string | null {
  if (!d.fecha_aplicada) return null
  const partes = [`Aplicada por ${d.autor ?? 'Operario'}`, `${textoFechaCorta(d.fecha_aplicada, ahora)} ${textoHora(d.fecha_aplicada)}`]
  if (d.origen && ORIGEN_CORTO[d.origen]) partes.push(`desde ${ORIGEN_CORTO[d.origen]}`)
  return partes.join(' · ')
}

/** Une los nombres a las dosis; las que no tienen nombre quedan con autor null. */
export function conAutores<T extends { aplicado_por: number | null }>(lista: T[], nombres: Map<number, string>): (T & { autor: string | null })[] {
  return lista.map((d) => ({ ...d, autor: d.aplicado_por !== null ? (nombres.get(d.aplicado_por) ?? null) : null }))
}

// ---------------------------------------------------------------------------------------------
// Nombres de usuarios: fn_usuarios_publico() (la RLS de usuario solo deja leer la fila propia)
// ---------------------------------------------------------------------------------------------

interface UsuarioPublico { id: number; nombres: string | null; apellidos: string | null; rol: string | null }

let nombresCache: Map<number, string> | null = null
let nombresPromesa: Promise<Map<number, string>> | null = null
let nombresLeidosEn = 0
const NOMBRES_VIGENCIA_MS = 60_000

async function leerNombres(): Promise<Map<number, string>> {
  try {
    const res = await getSupabase().rpc('fn_usuarios_publico')
    if (res.error || !Array.isArray(res.data)) return nombresCache ?? new Map()
    const m = new Map<number, string>()
    for (const u of res.data as UsuarioPublico[]) {
      const n = nombreCompleto(u)
      if (n) m.set(Number(u.id), n)
    }
    nombresCache = m
    return m
  } catch {
    // Sin la función (o sin conexión) se muestra "Operario" sin nombre
    return nombresCache ?? new Map()
  } finally {
    nombresLeidosEn = Date.now()
    nombresPromesa = null
  }
}

/** Nombres por id de usuario. Se vuelven a pedir si falta alguno de `ids` y pasó un minuto. */
export async function obtenerNombres(ids: (number | null)[] = []): Promise<Map<number, string>> {
  const faltan = ids.some((id) => id !== null && !nombresCache?.has(id))
  const viejo = Date.now() - nombresLeidosEn > NOMBRES_VIGENCIA_MS
  if (nombresCache && !(faltan && viejo)) return nombresCache
  nombresPromesa ??= leerNombres()
  return nombresPromesa
}

// ---------------------------------------------------------------------------------------------
// Consultas
// ---------------------------------------------------------------------------------------------

const COLS =
  'id, tratamiento_id, medicamento_id, lote_id, cantidad, estado, fecha_programada, fecha_aplicada, fin_resguardo_leche, motivo_estado, aplicado_por, origen, medicamento:medicamento_id(nombre_comercial, unidad_base)'

type FilaDia = Omit<DosisDelDia, 'animal' | 'autor' | 'lote'> & {
  tratamiento: { animal: { diio: string | null; categoria: string | null } | null } | null
}

function aDosisDelDia(f: FilaDia, nombres: Map<number, string>): DosisDelDia {
  const { tratamiento, ...resto } = f
  return {
    ...resto,
    lote: null,
    animal: tratamiento?.animal ?? null,
    autor: f.aplicado_por !== null ? (nombres.get(f.aplicado_por) ?? null) : null,
  }
}

/** Máximo de dosis que trae la pantalla "Dosis por aplicar"; si se llega, la pantalla lo avisa. */
export const LIMITE_DOSIS = 500

/** Cuántas dosis atrasadas o de hoy faltan por aplicar. Cuenta en el servidor: no descarga las filas. */
export async function contarDosisPorAplicar(ahora: Date = new Date()): Promise<number> {
  const manana = new Date(inicioDelDia(ahora).getTime() + MS_DIA)
  const res = await getSupabase()
    .from('dosis')
    .select('id, tratamiento:tratamiento_id!inner(fecha_anulacion)', { count: 'exact', head: true })
    .eq('estado', 'PROGRAMADA')
    .is('tratamiento.fecha_anulacion', null)
    .lt('fecha_programada', manana.toISOString())
  return comprobarConteo(res)
}

/** Programadas de tratamientos vigentes: atrasadas, de hoy y de los próximos días. */
export async function listarDosisPorAplicar(ahora: Date = new Date()): Promise<DosisDelDia[]> {
  const hasta = new Date(inicioDelDia(ahora).getTime() + (1 + DIAS_PROXIMAS) * MS_DIA)
  const res = await getSupabase()
    .from('dosis')
    .select(`${COLS}, tratamiento:tratamiento_id!inner(fecha_anulacion, animal:animal_id(diio, categoria))`)
    .eq('estado', 'PROGRAMADA')
    .is('tratamiento.fecha_anulacion', null)
    .lt('fecha_programada', hasta.toISOString())
    .order('fecha_programada')
    .limit(LIMITE_DOSIS)
  const filas = comprobar(res) as unknown as FilaDia[]
  return filas.map((f) => aDosisDelDia(f, new Map()))
}

/** Aplicadas desde la medianoche, la más reciente primero, con quién y desde dónde. */
export async function listarDosisAplicadasHoy(ahora: Date = new Date(), limite = 50): Promise<DosisDelDia[]> {
  const res = await getSupabase()
    .from('dosis')
    .select(`${COLS}, tratamiento:tratamiento_id(animal:animal_id(diio, categoria))`)
    .eq('estado', 'APLICADA')
    .gte('fecha_aplicada', inicioDelDia(ahora).toISOString())
    .order('fecha_aplicada', { ascending: false })
    .limit(limite)
  const filas = comprobar(res) as unknown as FilaDia[]
  const nombres = await obtenerNombres(filas.map((f) => f.aplicado_por))
  return filas.map((f) => aDosisDelDia(f, nombres))
}

/** Dosis de un tratamiento con lote, quién la aplicó y desde dónde (el lote va aparte: FK compuesta). */
export async function listarDosisConAutor(tratamientoId: number): Promise<DosisConAutor[]> {
  const sb = getSupabase()
  const res = await sb.from('dosis').select(COLS).eq('tratamiento_id', tratamientoId).order('fecha_programada')
  const filas = comprobar(res) as unknown as Omit<DosisConAutor, 'lote' | 'autor'>[]
  const ids = [...new Set(filas.map((d) => d.lote_id).filter((x): x is number => x !== null))]
  const numeros = new Map<number, string>()
  if (ids.length > 0) {
    const r = await sb.from('lote').select('id, numero_lote').in('id', ids)
    for (const l of comprobar(r) as { id: number; numero_lote: string }[]) numeros.set(l.id, l.numero_lote)
  }
  const nombres = await obtenerNombres(filas.map((f) => f.aplicado_por))
  return conAutores(filas, nombres).map((d) => ({
    ...d,
    lote: d.lote_id !== null && numeros.has(d.lote_id) ? { numero_lote: numeros.get(d.lote_id) as string } : null,
  }))
}

/** Fin del resguardo de leche de una dosis recién aplicada (fn_aplicar_dosis no lo devuelve). */
export async function leerResguardo(dosisId: number): Promise<{ fin: string | null; lote: string | null }> {
  const sb = getSupabase()
  const res = await sb.from('dosis').select('fin_resguardo_leche, lote_id').eq('id', dosisId).maybeSingle()
  if (res.error || !res.data) return { fin: null, lote: null }
  const fila = res.data as { fin_resguardo_leche: string | null; lote_id: number | null }
  let lote: string | null = null
  if (fila.lote_id !== null) {
    const r = await sb.from('lote').select('numero_lote').eq('id', fila.lote_id).maybeSingle()
    lote = (r.data as { numero_lote: string } | null)?.numero_lote ?? null
  }
  return { fin: fila.fin_resguardo_leche, lote }
}
