import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { User } from '@supabase/supabase-js'
import { getSupabase, faltanVariables } from '../lib/supabase'
import { obtenerPerfil } from '../data/consultas'
import { limpiarConsultasRecientes } from '../data/useConsulta'
import type { PerfilUsuario } from '../data/tipos'

interface Sesion {
  usuario: User | null
  perfil: PerfilUsuario | null
  errorPerfil: boolean
  cargando: boolean
  salir: () => Promise<void>
  /** Vuelve a leer el perfil (por ejemplo, después de vincular o desvincular Telegram). */
  recargarPerfil: () => void
}

/** Máximo que se espera a Supabase al abrir el panel antes de mostrar el inicio de sesión. */
export const ESPERA_SESION_MS = 6000

const Contexto = createContext<Sesion | null>(null)

export function useSesion(): Sesion {
  const ctx = useContext(Contexto)
  if (!ctx) throw new Error('useSesion debe usarse dentro de SesionProvider')
  return ctx
}

export function SesionProvider({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<User | null>(null)
  const [cargando, setCargando] = useState(!faltanVariables)
  const [perfil, setPerfil] = useState<PerfilUsuario | null>(null)
  const [errorPerfil, setErrorPerfil] = useState(false)
  const [versionPerfil, setVersionPerfil] = useState(0)

  useEffect(() => {
    if (faltanVariables) return
    const sb = getSupabase()
    let vigente = true
    // Si Supabase no responde (sin señal o red lenta), getSession puede tardar minutos reintentando.
    // A los ESPERA_SESION_MS se deja de esperar: se muestra el inicio de sesión y, si la sesión llega
    // después, onAuthStateChange la entrega igual.
    const corte = window.setTimeout(() => {
      if (vigente) setCargando(false)
    }, ESPERA_SESION_MS)
    sb.auth.getSession().then(
      ({ data }) => {
        window.clearTimeout(corte)
        if (!vigente) return
        setUsuario(data.session?.user ?? null)
        setCargando(false)
      },
      () => {
        window.clearTimeout(corte)
        if (vigente) setCargando(false)
      },
    )
    // Dentro del callback solo se actualiza estado: llamar a Supabase aquí puede bloquear.
    // Por eso el último acceso (0023) se anota fuera, con setTimeout; si falla no importa.
    const { data: sub } = sb.auth.onAuthStateChange((evento, s) => {
      setUsuario(s?.user ?? null)
      if (evento === 'SIGNED_IN') {
        setTimeout(() => {
          sb.rpc('fn_registrar_acceso').then(() => undefined, () => undefined)
        }, 0)
      }
    })
    return () => {
      vigente = false
      window.clearTimeout(corte)
      sub.subscription.unsubscribe()
    }
  }, [])

  const usuarioId = usuario?.id ?? null
  const ultimoId = useRef<string | null>(null)
  const perfilRef = useRef<PerfilUsuario | null>(null)
  perfilRef.current = perfil
  useEffect(() => {
    // Si cambia la cuenta se borra el perfil anterior; si solo se recarga, se mantiene mientras llega el nuevo
    if (ultimoId.current !== usuarioId) {
      // Otra cuenta (o cierre de sesión): nada de lo que vio la anterior se muestra a la nueva
      limpiarConsultasRecientes()
      ultimoId.current = usuarioId
      setPerfil(null)
      setErrorPerfil(false)
    }
    if (!usuarioId) return
    let vigente = true
    obtenerPerfil(usuarioId).then(
      (p) => {
        if (!vigente) return
        setPerfil(p)
        setErrorPerfil(false)
      },
      () => {
        // Si falla una recarga se conserva el perfil anterior: solo es error cuando no hay ninguno
        if (vigente && !perfilRef.current) setErrorPerfil(true)
      },
    )
    return () => {
      vigente = false
    }
  }, [usuarioId, versionPerfil])

  const valor = useMemo<Sesion>(
    () => ({
      usuario,
      perfil,
      errorPerfil,
      cargando,
      salir: async () => {
        await getSupabase().auth.signOut()
      },
      recargarPerfil: () => setVersionPerfil((v) => v + 1),
    }),
    [usuario, perfil, errorPerfil, cargando],
  )
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>
}
