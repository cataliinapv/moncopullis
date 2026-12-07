import {
  CATEGORIAS, ESTADOS_DOSIS, ESTADOS_PRODUCTIVOS, MOTIVOS_AJUSTE, MOTIVOS_BAJA, ORIGENES, ROLES, TIPOS_ALERTA,
  TIPOS_MOVIMIENTO, UNIDADES, type Mapa,
} from './etiquetas'
import { partesChile, partesDeValor, TIPO_XLSX } from './xlsx'

/** Máximo de filas por archivo. Si se alcanza, la pantalla avisa que puede faltar información. */
export const LIMITE_FILAS = 10_000

export const ESTADOS_ALERTA: Mapa = { ABIERTA: 'Abierta', RESUELTA: 'Resuelta' }

/** Desde dónde se hizo un cambio. */
export const ORIGENES_ACCION: Mapa = {
  WEBAPP: 'Panel',
  APPMOVIL: 'App',
  TELEGRAM: 'Telegram',
  SISTEMA: 'Automático',
}

/** Verbo de la acción en pasado, para frases como "Ana Pérez modificó una dosis". */
export const VERBOS: Mapa = {
  CREAR: 'registró',
  MODIFICAR: 'modificó',
  ANULAR: 'anuló',
  DAR_DE_BAJA: 'dio de baja',
  EXPORTAR: 'exportó',
  IMPORTAR: 'importó',
  ELIMINAR: 'eliminó',
}

/** Sustantivo de cada entidad, con artículo ("una dosis") y solo ("Dosis"). */
export const COSAS: Record<string, [string, string]> = {
  dosis: ['una dosis', 'Dosis'],
  tratamiento: ['un tratamiento', 'Tratamiento'],
  medicamento: ['un medicamento', 'Medicamento'],
  lote: ['un lote', 'Lote'],
  movimiento_inventario: ['un movimiento de stock', 'Movimiento de stock'],
  animal: ['un animal', 'Animal'],
  propietario: ['un propietario', 'Propietario'],
  proveedor: ['un proveedor', 'Proveedor'],
  usuario: ['una cuenta de usuario', 'Cuenta de usuario'],
  alerta: ['una alerta', 'Alerta'],
  intercambio: ['datos', 'Datos'],
  importacion: ['datos', 'Datos'],
  documento_veterinario: ['un documento', 'Documento'],
}

const palabras = (codigo: string): string => codigo.toLowerCase().replace(/_/g, ' ')
const mayuscula = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)

export function verbo(accion: string): string {
  return VERBOS[accion] ?? palabras(accion)
}

/** "Modificó", "Dio de baja"… para una columna de Excel. */
export function accionLegible(accion: string): string {
  return mayuscula(verbo(accion))
}

export function cosaConArticulo(entidad: string): string {
  return COSAS[entidad]?.[0] ?? palabras(entidad)
}

export function cosaLegible(entidad: string): string {
  return COSAS[entidad]?.[1] ?? mayuscula(palabras(entidad))
}

export function origenLegible(origen: string | null | undefined): string {
  if (!origen) return ''
  return ORIGENES_ACCION[origen] ?? mayuscula(palabras(origen))
}

export function siNo(valor: boolean | null | undefined): string {
  return valor ? 'Sí' : 'No'
}

export interface Persona { nombres: string; apellidos: string }

export function nombrePersona(p: Persona | null | undefined): string {
  return p ? `${p.nombres} ${p.apellidos}`.replace(/\s+/g, ' ').trim() : ''
}

// Todas las enumeraciones conocidas, para traducir códigos que aparecen dentro de un texto.
const CODIGOS: Mapa = {
  ...TIPOS_ALERTA, ...TIPOS_MOVIMIENTO, ...MOTIVOS_AJUSTE, ...CATEGORIAS, ...ESTADOS_PRODUCTIVOS,
  ...ORIGENES, ...MOTIVOS_BAJA, ...ESTADOS_DOSIS, ...ESTADOS_ALERTA, ...ROLES,
  WEBAPP: 'Panel', APPMOVIL: 'App', TELEGRAM: 'Telegram', SISTEMA: 'Automático',
}

// Nombres de tabla que aparecen en las descripciones de exportaciones antiguas.
const TABLAS: Mapa = {
  auditoria: 'Historial', auditoria_detalle: 'Detalle del historial', movimiento_inventario: 'Movimientos de stock',
  tratamiento: 'Tratamientos', dosis: 'Dosis', animal: 'Animales', medicamento: 'Medicamentos', lote: 'Lotes',
  alerta: 'Alertas', propietario: 'Propietarios', proveedor: 'Proveedores', usuario: 'Usuarios',
  intercambio: 'Exportaciones e importaciones', documento_veterinario: 'Documentos veterinarios', mensaje_bot: 'Mensajes del bot',
}

/** Reemplaza códigos como SACRIFICIO_SANITARIO o (CONTEO) por su etiqueta en palabras. */
export function humanizarTexto(texto: string | null | undefined): string {
  if (!texto) return ''
  return texto
    .replace(/^Exportación de ([a-z_]+) \(/, (m, t: string) => (TABLAS[t] ? `Exportación de ${TABLAS[t]} (` : m))
    .replace(/\b[A-Z][A-Z_]{2,}\b/g, (c) => CODIGOS[c] ?? c)
}

const CAMPOS: Mapa = {
  estado: 'Estado',
  lote_id: 'Lote',
  madre_id: 'Madre',
  propietario_id: 'Propietario',
  medicamento_id: 'Medicamento',
  animal_id: 'Animal',
  aplicado_por: 'Aplicada por',
  creado_por: 'Registrado por',
  resuelta_por: 'Resuelta por',
  usuario_id: 'Usuario',
  motivo_baja: 'Motivo de baja',
  fecha_baja: 'Fecha de baja',
  fecha_nacimiento: 'Fecha de nacimiento',
  telegram_user_id: 'Telegram',
  activo: 'Activo',
  nombre_comercial: 'Nombre comercial',
  nombre_completo: 'Nombre',
  principio_activo: 'Principio activo',
  contenido_envase: 'Contenido del envase',
  resguardo_leche_dias: 'Días de resguardo de leche',
  requiere_receta: 'Requiere receta',
  stock_minimo: 'Stock mínimo',
  unidad_base: 'Unidad',
  diio: 'DIIO',
  categoria: 'Categoría',
  estado_productivo: 'Estado productivo',
  origen_ingreso: 'Origen',
  email: 'Correo',
  telefono: 'Teléfono',
  rut: 'RUT',
  rol: 'Rol',
  razon_social: 'Razón social',
  nombre_contacto: 'Contacto',
  nombres: 'Nombres',
  apellidos: 'Apellidos',
  motivo: 'Motivo',
  tipo: 'Tipo',
  cantidad: 'Cantidad',
  observaciones: 'Observaciones',
  comentario: 'Comentario',
}

/** Nombre del campo en palabras ("lote_id" → "Lote"). */
export function etiquetaCampo(campo: string): string {
  return CAMPOS[campo] ?? mayuscula(palabras(campo.replace(/_id$/, '')))
}

const MAPAS_CAMPO: Record<string, Mapa> = {
  estado: { ...ESTADOS_DOSIS, ...ESTADOS_ALERTA },
  motivo_baja: MOTIVOS_BAJA,
  categoria: CATEGORIAS,
  estado_productivo: ESTADOS_PRODUCTIVOS,
  origen_ingreso: ORIGENES,
  rol: ROLES,
  unidad_base: UNIDADES,
  tipo: { ...TIPOS_MOVIMIENTO, ...TIPOS_ALERTA },
  motivo: MOTIVOS_AJUSTE,
  origen: ORIGENES_ACCION,
}

/** Para traducir ids de otras tablas a algo que una persona reconozca. */
export interface Referencias {
  lotes: Map<number, string>
  animales: Map<number, string>
  propietarios: Map<number, string>
  usuarios: Map<number, string>
  medicamentos: Map<number, string>
}

export function referenciasVacias(): Referencias {
  return { lotes: new Map(), animales: new Map(), propietarios: new Map(), usuarios: new Map(), medicamentos: new Map() }
}

/** Campos que guardan el id de otra tabla y dónde buscar su nombre. */
export const CAMPOS_REFERENCIA: Record<string, keyof Referencias> = {
  lote_id: 'lotes',
  madre_id: 'animales',
  animal_id: 'animales',
  propietario_id: 'propietarios',
  medicamento_id: 'medicamentos',
  aplicado_por: 'usuarios',
  creado_por: 'usuarios',
  resuelta_por: 'usuarios',
  usuario_id: 'usuarios',
}

const dos = (n: number): string => String(n).padStart(2, '0')

/** dd-mm-aaaa para fechas sin hora; dd-mm-aaaa hh:mm (hora de Chile) para marcas de tiempo. */
export function fechaLegible(valor: string | Date | null | undefined): string {
  if (!valor) return ''
  const p = partesDeValor(valor)
  if (!p) return typeof valor === 'string' ? valor : ''
  const f = `${dos(p.dia)}-${dos(p.mes)}-${p.anio}`
  const soloFecha = typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor)
  return soloFecha ? f : `${f} ${dos(p.hora)}:${dos(p.minuto)}`
}

/** Valor de un cambio de auditoría en palabras; null si no se puede mostrar sin exponer un id. */
export function valorLegible(campo: string, valor: string | null | undefined, refs: Referencias): string | null {
  if (campo === 'telegram_user_id') return valor ? 'Vinculado' : 'Sin vincular'
  if (valor === null || valor === undefined || valor === '') return null
  const ref = CAMPOS_REFERENCIA[campo]
  if (ref) {
    const n = Number(valor)
    return Number.isInteger(n) ? refs[ref].get(n) ?? null : null
  }
  if (valor === 'true') return 'Sí'
  if (valor === 'false') return 'No'
  const mapa = MAPAS_CAMPO[campo]
  if (mapa) return mapa[valor] ?? humanizarTexto(valor)
  if (campo === 'id' || campo === 'uuid' || /_id$|_uuid$|hash|sha256/.test(campo)) return null
  if (campo.startsWith('fecha') || /^\d{4}-\d{2}-\d{2}([T ][\d:.]+([+-]\d{2}(:?\d{2})?|Z)?)?$/.test(valor)) {
    return fechaLegible(valor)
  }
  return humanizarTexto(valor)
}

export interface CambioAuditoria { campo: string; valor_anterior: string | null; valor_nuevo: string | null }

/** "Estado: Programada → Aplicada", "Lote: L-2311". Nunca muestra ids. */
export function cambioLegible(c: CambioAuditoria, refs: Referencias): string {
  const nombre = etiquetaCampo(c.campo)
  const antes = valorLegible(c.campo, c.valor_anterior, refs)
  const despues = valorLegible(c.campo, c.valor_nuevo, refs)
  const habiaAntes = c.campo === 'telegram_user_id' || (c.valor_anterior !== null && c.valor_anterior !== '')
  if (antes === null && despues === null) return `${nombre}: cambió`
  if (antes === null) return habiaAntes ? `${nombre}: cambió a ${despues}` : `${nombre}: ${despues}`
  if (despues === null) return `${nombre}: ${antes} → sin dato`
  return `${nombre}: ${antes} → ${despues}`
}

export function cambiosLegibles(cambios: CambioAuditoria[] | null | undefined, refs: Referencias): string[] {
  return (cambios ?? []).map((c) => cambioLegible(c, refs))
}

/** Ids (por tabla) que aparecen en los cambios, para pedir sus nombres. */
export function idsReferenciados(cambios: CambioAuditoria[]): Record<keyof Referencias, number[]> {
  const ids: Record<keyof Referencias, Set<number>> = {
    lotes: new Set(), animales: new Set(), propietarios: new Set(), usuarios: new Set(), medicamentos: new Set(),
  }
  for (const c of cambios) {
    const ref = CAMPOS_REFERENCIA[c.campo]
    if (!ref) continue
    for (const v of [c.valor_anterior, c.valor_nuevo]) {
      const n = Number(v)
      if (v && Number.isInteger(n)) ids[ref].add(n)
    }
  }
  return {
    lotes: [...ids.lotes], animales: [...ids.animales], propietarios: [...ids.propietarios],
    usuarios: [...ids.usuarios], medicamentos: [...ids.medicamentos],
  }
}

/** Instante (ISO) en que empieza un día del calendario en Chile ('AAAA-MM-DD'). */
export function inicioDiaChile(fecha: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha)
  if (!m) throw new Error('Fecha no válida.')
  const objetivo = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  let t = objetivo
  // Dos pasadas bastan para ajustar la diferencia horaria (incluido el cambio de hora).
  for (let i = 0; i < 2; i++) {
    const p = partesChile(new Date(t))
    const reloj = Date.UTC(p.anio, p.mes - 1, p.dia, p.hora, p.minuto, p.segundo)
    t += objetivo - reloj
  }
  return new Date(t).toISOString()
}

/** 'AAAA-MM-DD' del día siguiente. */
export function diaSiguiente(fecha: string): string {
  const [a, m, d] = fecha.split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, d + 1)).toISOString().slice(0, 10)
}

export function nombreArchivo(modulo: string, ahora: Date = new Date()): string {
  const p = partesChile(ahora)
  const sello = `${p.anio}${dos(p.mes)}${dos(p.dia)}-${dos(p.hora)}${dos(p.minuto)}`
  const limpio = modulo
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return `moncopulli-${limpio}-${sello}.xlsx`
}

/** Huella SHA-256 (hexadecimal en minúsculas) de los bytes del archivo, o del texto en UTF-8. */
export async function sha256Hex(contenido: Uint8Array | string): Promise<string> {
  const bytes = typeof contenido === 'string' ? new TextEncoder().encode(contenido) : contenido
  const hash = await crypto.subtle.digest('SHA-256', bytes as BufferSource)
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function descargar(bytes: Uint8Array, nombre: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: TIPO_XLSX }))
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Revocar en el mismo instante puede cancelar la descarga en algunos navegadores
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
