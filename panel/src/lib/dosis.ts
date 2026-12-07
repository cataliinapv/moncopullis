const MS_HORA = 3_600_000
export const MAX_DOSIS = 60

/** Fechas de `veces` dosis: la primera en `inicio` y las siguientes cada `cadaHoras`. Vacío si los datos no sirven. */
export function generarRepeticiones(inicio: Date, cadaHoras: number, veces: number): Date[] {
  if (Number.isNaN(inicio.getTime())) return []
  if (!(cadaHoras > 0) || !Number.isInteger(veces) || veces < 1 || veces > MAX_DOSIS) return []
  return Array.from({ length: veces }, (_, i) => new Date(inicio.getTime() + i * cadaHoras * MS_HORA))
}

const dos = (n: number): string => String(n).padStart(2, '0')

/** Valor para <input type="datetime-local"> en hora local: yyyy-MM-ddTHH:mm. */
export function aValorLocal(d: Date): string {
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}T${dos(d.getHours())}:${dos(d.getMinutes())}`
}

/** Convierte el valor de un datetime-local (hora local) a ISO con zona; null si no es válido. */
export function localAISO(valor: string): string | null {
  if (!valor) return null
  const d = new Date(valor)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** Días hacia atrás que se aceptan sin motivo (igual que fn_aplicar_dosis, migración 0023). */
export const DIAS_ATRAS_MAX = 7

export type RevisionFecha = 'futura' | 'hoy' | 'otro_dia' | 'antigua'

/**
 * Cómo es la fecha de aplicación respecto de ahora: 'otro_dia' pide confirmar (el resguardo de leche
 * se cuenta desde esa fecha) y 'antigua' (más de 7 días) solo la puede registrar un ADMIN con motivo.
 */
export function revisarFechaAplicacion(fecha: Date, ahora: Date): RevisionFecha {
  const t = fecha.getTime()
  if (t > ahora.getTime() + 5 * 60_000) return 'futura'
  if (t < ahora.getTime() - DIAS_ATRAS_MAX * 24 * MS_HORA) return 'antigua'
  return aValorLocal(fecha).slice(0, 10) === aValorLocal(ahora).slice(0, 10) ? 'hoy' : 'otro_dia'
}
