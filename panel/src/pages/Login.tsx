import { useEffect, useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { useSesion } from '../auth/SesionProvider'
import { Pagina } from '../components/Animaciones'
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
        setError(
          err.status === 400
            ? 'Correo o contraseña incorrectos.'
            : 'No se pudo iniciar sesión. Inténtalo de nuevo en unos minutos.',
        )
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
          <svg viewBox="0 0 24 24" width="48" height="48" focusable="false">
            <path d="M5 9a7 6 0 0 0 14 0M7 9V6l-3-2M17 9V6l3-2M8 15a4 3 0 0 0 8 0M10 12h.01M14 12h.01" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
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
            <input
              id="clave"
              type="password"
              autoComplete="current-password"
              required
              disabled={ocupado}
              value={clave}
              onChange={(e) => setClave(e.target.value)}
            />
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
