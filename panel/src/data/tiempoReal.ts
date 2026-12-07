import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { getSupabase } from '../lib/supabase'

/**
 * Tiempo real del panel: un solo canal de Supabase Realtime (postgres_changes) compartido por todas
 * las pantallas. Cuando cambia una tabla, cada pantalla que la escucha vuelve a consultar en silencio.
 * Respaldo: refresco cada 20 s mientras el canal no está en vivo y la pestaña está visible, al volver a la pestaña y al recuperar
 * la conexión. Realtime aplica la RLS: cada persona solo recibe cambios de filas que puede leer.
 */

export type Tabla =
  | 'dosis'
  | 'movimiento_inventario'
  | 'tratamiento'
  | 'lote'
  | 'medicamento'
  | 'alerta'
  | 'auditoria'

export type EstadoTiempoReal = 'conectando' | 'en_vivo' | 'sin_conexion'

const COMUNES: Tabla[] = ['dosis', 'movimiento_inventario', 'tratamiento', 'lote', 'medicamento']

/** Tablas que el rol puede leer (las mismas reglas de la RLS); a las demás no vale la pena suscribirse. */
export function tablasParaRol(rol: string | null | undefined): Tabla[] {
  if (!rol) return []
  const tablas = [...COMUNES]
  if (rol === 'ADMIN' || rol === 'OPERARIO') tablas.push('alerta')
  if (rol === 'ADMIN' || rol === 'AUDITOR') tablas.push('auditoria')
  return tablas
}

/** Espera antes de reintentar: 2, 4, 8, 16 y luego 30 s como máximo. */
export function esperaReintento(intento: number): number {
  return Math.min(30_000, 2_000 * 2 ** Math.max(0, intento))
}

export const RESPALDO_MS = 20_000
const AGRUPAR_MS = 350
/** Espera extra al azar (0 a 3 s) para que cientos de pantallas no consulten todas en el mismo instante. */
export const DISPERSION_MS = 3_000

interface Oyente {
  tablas: ReadonlySet<string>
  avisar: () => void
}

const oyentes = new Set<Oyente>()
const observadoresEstado = new Set<() => void>()
let estado: EstadoTiempoReal = 'conectando'

function cambiarEstado(nuevo: EstadoTiempoReal) {
  if (estado === nuevo) return
  estado = nuevo
  observadoresEstado.forEach((f) => f())
}

/** Avisa a quienes escuchan la tabla (o a todos si no se indica). */
export function notificarCambio(tabla?: string) {
  oyentes.forEach((o) => {
    if (!tabla || o.tablas.has(tabla)) o.avisar()
  })
}

/** Abre el canal compartido para el rol y lo mantiene vivo; devuelve la función que lo cierra. */
function conectar(tablas: Tabla[]): () => void {
  let canal: RealtimeChannel | null = null
  let intento = 0
  let reintento: number | undefined
  let cerrado = false

  const abrir = () => {
    if (cerrado) return
    cambiarEstado('conectando')
    const sb = getSupabase()
    let c = sb.channel(`panel-cambios-${Date.now()}`)
    for (const t of tablas) {
      c = c.on('postgres_changes', { event: '*', schema: 'public', table: t }, (p: { table?: string }) => notificarCambio(p.table ?? t))
    }
    canal = c
    c.subscribe((st) => {
      if (cerrado || canal !== c) return
      if (st === 'SUBSCRIBED') {
        // Al reconectar pudo perderse algo: todas las pantallas vuelven a consultar
        if (intento > 0) notificarCambio()
        intento = 0
        cambiarEstado('en_vivo')
      } else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') {
        cambiarEstado('sin_conexion')
        canal = null
        void sb.removeChannel(c)
        window.clearTimeout(reintento)
        reintento = window.setTimeout(abrir, esperaReintento(intento++))
      }
    })
  }

  const respaldo = window.setInterval(() => {
    // Con el canal en vivo los cambios ya llegan solos: el respaldo solo consulta si no hay conexión
    if (estado !== 'en_vivo' && document.visibilityState === 'visible') notificarCambio()
  }, RESPALDO_MS)
  const alVolver = () => {
    if (document.visibilityState === 'visible') notificarCambio()
  }
  const alConectar = () => {
    notificarCambio()
    if (!canal) {
      window.clearTimeout(reintento)
      intento = 0
      abrir()
    }
  }
  document.addEventListener('visibilitychange', alVolver)
  window.addEventListener('online', alConectar)
  abrir()

  return () => {
    cerrado = true
    window.clearTimeout(reintento)
    window.clearInterval(respaldo)
    document.removeEventListener('visibilitychange', alVolver)
    window.removeEventListener('online', alConectar)
    if (canal) void getSupabase().removeChannel(canal)
    canal = null
    cambiarEstado('conectando')
  }
}

/** Lo usa el Layout una vez: conecta el canal según el rol de la sesión y lo cierra al salir. */
export function useConexionTiempoReal(rol: string | null | undefined) {
  const clave = tablasParaRol(rol).join(',')
  useEffect(() => {
    if (!clave) return
    return conectar(clave.split(',') as Tabla[])
  }, [clave])
}

/**
 * Vuelve a consultar cuando cambia alguna de las tablas. Varios cambios seguidos (una aplicación de
 * dosis toca dosis, lote, medicamento, movimiento y auditoría) se agrupan en una sola recarga.
 * Uso: `useTiempoReal(['medicamento', 'lote'], q.refrescar)`.
 */
export function useTiempoReal(tablas: readonly Tabla[], recargar: () => void) {
  const ultima = useRef(recargar)
  useEffect(() => {
    ultima.current = recargar
  })
  const clave = [...tablas].sort().join(',')
  useEffect(() => {
    let espera: number | undefined
    const oyente: Oyente = {
      tablas: new Set(clave.split(',')),
      avisar: () => {
        window.clearTimeout(espera)
        espera = window.setTimeout(() => ultima.current(), AGRUPAR_MS + Math.random() * DISPERSION_MS)
      },
    }
    oyentes.add(oyente)
    return () => {
      window.clearTimeout(espera)
      oyentes.delete(oyente)
    }
  }, [clave])
}

function suscribirEstado(f: () => void) {
  observadoresEstado.add(f)
  return () => {
    observadoresEstado.delete(f)
  }
}

/** Estado del canal, para mostrar "En vivo". */
export function useEstadoTiempoReal(): EstadoTiempoReal {
  return useSyncExternalStore(suscribirEstado, () => estado, () => estado)
}
