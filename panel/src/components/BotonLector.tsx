import { Link, useLocation } from 'react-router-dom'
import { IconoLector } from './IconoLector'

/** Botón flotante translúcido para abrir el lector de bastón desde cualquier pantalla. */
export function BotonLector() {
  const { pathname } = useLocation()
  if (pathname.startsWith('/lector')) return null
  return (
    <Link to="/lector" className="boton-lector" aria-label="Lector de bastón (beta): pistolear un animal" title="Lector de bastón">
      <IconoLector tam={28} />
      <span className="boton-lector-beta" aria-hidden="true">Beta</span>
    </Link>
  )
}
