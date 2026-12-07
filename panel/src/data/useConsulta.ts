import { useCallback, useEffect, useRef, useState, type DependencyList } from 'react'

export interface Consulta<T> {
  estado: 'cargando' | 'error' | 'ok'
  datos: T | null
  recargar: () => void
  /** Vuelve a consultar sin mostrar el esqueleto ni perder los datos si falla (tiempo real). */
  refrescar: () => void
}

/**
 * Últimos datos de cada consulta (en memoria, solo mientras la pestaña está abierta). Al volver a una pantalla
 * se muestran al instante y se actualizan por detrás, sin esqueleto: el servidor está lejos (EE. UU.) y cada
 * ida y vuelta toma cientos de milisegundos. Se borra al cambiar de cuenta (SesionProvider).
 */
const recientes = new Map<string, unknown>()
const LIMITE_RECIENTES = 60

export function limpiarConsultasRecientes(): void {
  recientes.clear()
}

function claveDe(nombre: string | undefined, deps: DependencyList): string | null {
  if (!nombre) return null
  try {
    return nombre + '|' + JSON.stringify(deps)
  } catch {
    return null // deps que no se pueden serializar: sin memoria, como antes
  }
}

/**
 * Ejecuta `fn` al montar y cuando cambian `deps`. Ignora respuestas obsoletas.
 * Con `memoria` (un nombre único por consulta, p. ej. 'inventario.medicamentos') recuerda el último resultado
 * para mostrarlo al instante al volver a la pantalla; sin él, se comporta como siempre.
 */
export function useConsulta<T>(fn: () => Promise<T>, deps: DependencyList, memoria?: string): Consulta<T> {
  const clave = claveDe(memoria, deps)
  const previo = clave !== null && recientes.has(clave) ? (recientes.get(clave) as T) : null
  const [estado, setEstado] = useState<Consulta<T>['estado']>(previo !== null ? 'ok' : 'cargando')
  const [datos, setDatos] = useState<T | null>(previo)
  const [intento, setIntento] = useState(0)
  const enSilencio = useRef(false)
  const tieneDatos = useRef(previo !== null)

  useEffect(() => {
    let vigente = true
    const guardado = clave !== null && recientes.has(clave)
    // Con datos recientes de esta misma consulta se actualiza en silencio (sin esqueleto)
    const silencioso = enSilencio.current || guardado
    enSilencio.current = false
    if (guardado && intento === 0) {
      tieneDatos.current = true
      setDatos(recientes.get(clave as string) as T)
      setEstado('ok')
    } else if (!silencioso) {
      tieneDatos.current = false
      setEstado('cargando')
    }
    fn().then(
      (d) => {
        if (!vigente) return
        if (clave !== null) {
          recientes.delete(clave)
          recientes.set(clave, d)
          if (recientes.size > LIMITE_RECIENTES) recientes.delete(recientes.keys().next().value as string)
        }
        tieneDatos.current = true
        setDatos(d)
        setEstado('ok')
      },
      () => {
        // Un refresco silencioso que falla conserva lo que ya se mostraba
        if (!vigente || (silencioso && tieneDatos.current)) return
        tieneDatos.current = false
        setDatos(null)
        setEstado('error')
      },
    )
    return () => {
      vigente = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, intento])

  const recargar = useCallback(() => setIntento((n) => n + 1), [])
  const refrescar = useCallback(() => {
    enSilencio.current = true
    setIntento((n) => n + 1)
  }, [])
  return { estado, datos, recargar, refrescar }
}
