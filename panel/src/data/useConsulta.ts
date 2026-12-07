import { useCallback, useEffect, useRef, useState, type DependencyList } from 'react'

export interface Consulta<T> {
  estado: 'cargando' | 'error' | 'ok'
  datos: T | null
  recargar: () => void
  /** Vuelve a consultar sin mostrar el esqueleto ni perder los datos si falla (tiempo real). */
  refrescar: () => void
}

/** Ejecuta `fn` al montar y cuando cambian `deps`. Ignora respuestas obsoletas. */
export function useConsulta<T>(fn: () => Promise<T>, deps: DependencyList): Consulta<T> {
  const [estado, setEstado] = useState<Consulta<T>['estado']>('cargando')
  const [datos, setDatos] = useState<T | null>(null)
  const [intento, setIntento] = useState(0)
  const enSilencio = useRef(false)
  const tieneDatos = useRef(false)

  useEffect(() => {
    let vigente = true
    const silencioso = enSilencio.current
    enSilencio.current = false
    if (!silencioso) {
      tieneDatos.current = false
      setEstado('cargando')
    }
    fn().then(
      (d) => {
        if (!vigente) return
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
