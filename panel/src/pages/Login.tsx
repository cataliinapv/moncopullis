import { useEffect, useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { useSesion } from '../auth/SesionProvider'
import { Pagina } from '../components/Animaciones'
import { Logo } from '../components/Logo'
import { getSupabase } from '../lib/supabase'

/** Tiempo que se muestra el visto bueno verde antes de entrar al panel. */
const PAUSA_EXITO_MS = 900

type Estado = 'listo' | 'enviando' | 'exito'

function IconoCargando() {
  return (
    <svg className="icono-cargando" viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.6" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  )
}

function IconoListo() {
  return (
    <svg className="icono-listo" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false">
      <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function Login() {
  const { usuario, cargando } = useSesion()
  const [email, setEmail] = useState('')
  const [clave, setClave] = useState('')
  const [verClave, setVerClave] = useState(false)
  const [estado, setEstado] = useState<Estado>('listo')
  const [entrar, setEntrar] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Tras un inicio correcto se muestra el visto bueno un momento y luego se entra
  useEffect(() => {
    if (estado !== 'exito') return
    const t = window.setTimeout(() => setEntrar(true), PAUSA_EXITO_MS)
    return () => window.clearTimeout(t)
  }, [estado])

  if (!cargando && usuario && (estado !== 'exito' || entrar)) return <Navigate to="/" replace />

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setEstado('enviando')
    setError(null)
    try {
      const { error: err } = await getSupabase().auth.signInWithPassword({ email: email.trim(), password: clave })
      if (err) {
        setEstado('listo')
        setError(mensajeErrorLogin(err.status))
        return
      }
      setEstado('exito')
    } catch {
      setEstado('listo')
      setError('No se pudo conectar con el servidor. Revisa tu conexión.')
    }
  }

  const ocupado = estado !== 'listo'

  return (
    <div className="login-pantalla">
      <div className="login-foto" aria-hidden="true" />
      <header className="login-portada">
        <span className="login-logo" aria-hidden="true">
          <Logo tam={104} />
        </span>
        <h1>Moncopulli</h1>
        <p>Medicamentos y tratamientos del campo</p>
      </header>
      <Pagina>
        <main className="login">
          <h2>Iniciar sesión</h2>
          <p className="muted">Usa la misma cuenta de la app móvil.</p>
          <form onSubmit={(e) => void enviar(e)} noValidate>
            <label htmlFor="email">Correo electrónico</label>
            <input
              id="email"
              type="email"
              autoComplete="username"
              inputMode="email"
              required
              disabled={ocupado}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <label htmlFor="clave">Contraseña</label>
            <div className="campo-clave">
              <input
                id="clave"
                type={verClave ? 'text' : 'password'}
                autoComplete="current-password"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                disabled={ocupado}
                value={clave}
                onChange={(e) => setClave(e.target.value)}
              />
              <button
                type="button"
                className="btn-ver-clave"
                aria-label={verClave ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                aria-pressed={verClave}
                aria-controls="clave"
                onClick={() => setVerClave((v) => !v)}
              >
                <OjoAnimado abierto={verClave} />
              </button>
            </div>
            <div aria-live="assertive" className="mensaje-error">
              {error}
            </div>
            <button
              type="submit"
              className={`btn btn-primario btn-entrar btn-entrar-${estado}`}
              disabled={ocupado || !email || !clave}
              aria-busy={estado === 'enviando'}
            >
              {estado === 'listo' && 'Entrar'}
              {estado === 'enviando' && (<><IconoCargando /><span className="sr-only">Entrando…</span></>)}
              {estado === 'exito' && (<><IconoListo /><span className="sr-only">Sesión iniciada</span></>)}
            </button>
          </form>
        </main>
        <p className="login-pie">Agrícola Moncopulli · Puyehue</p>
      </Pagina>
    </div>
  )
}

/**
 * Texto para el error de inicio de sesión. Sin respuesta del servidor (status 0 o sin status) es un problema
 * de conexión, no de contraseña: decirlo claro evita que la persona crea que su clave cambió.
 */
export function mensajeErrorLogin(status: number | undefined): string {
  if (status === 400) return 'Correo o contraseña incorrectos.'
  if (status === 429) return 'Demasiados intentos. Espera unos minutos y vuelve a intentarlo.'
  if (!status) return 'No se pudo conectar con el servidor. Revisa tu internet (prueba con datos móviles) y vuelve a intentarlo.'
  return 'No se pudo iniciar sesión. Inténtalo de nuevo en unos minutos.'
}

/**
 * Ojo que se abre al mostrar la contraseña. Cerrado: el párpado superior baja (queda como una sola curva)
 * y se ven las pestañas; abierto: el párpado sube y aparece la pupila. Solo usa transform y opacity,
 * que se animan bien también en Safari del iPhone.
 */
function OjoAnimado({ abierto }: { abierto: boolean }) {
  return (
    <svg className={`ojo${abierto ? ' ojo-abierto' : ''}`} viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"
      fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path className="ojo-parpado" d="M2 12C6 5.5 18 5.5 22 12" />
      <path d="M2 12C6 18.5 18 18.5 22 12" />
      <circle className="ojo-pupila" cx="12" cy="12" r="3" fill="currentColor" stroke="none" />
      <g className="ojo-pestanas">
        <path d="M6 16.2 4.6 18.4M10 17.6 9.5 20.1M14 17.6 14.5 20.1M18 16.2 19.4 18.4" />
      </g>
    </svg>
  )
}
