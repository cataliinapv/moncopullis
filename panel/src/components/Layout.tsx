import { Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { motion, useReducedMotion } from 'framer-motion'
import { puedeOperar } from '../lib/permisos'
import { useSesion } from '../auth/SesionProvider'
import { Pagina } from './Animaciones'
import { AvisoProvider } from './Avisos'
import { MenuCuenta } from './MenuCuenta'
import { Esqueleto } from './Estado'

// Trazos de 24x24 (estilo línea), dibujados con currentColor.
interface Enlace {
  a: string
  texto: string
  icono: string
  roles: string[]
  /** Va en la barra inferior del teléfono; el resto queda en "Más". */
  barra?: boolean
}

const TODOS = ['ADMIN', 'OPERARIO', 'AUDITOR']
const OPERAN = ['ADMIN', 'OPERARIO']
const ENLACES: Enlace[] = [
  { a: '/', texto: 'Inicio', icono: 'M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6', roles: TODOS, barra: true },
  { a: '/animales', texto: 'Animales', icono: 'M5 9a7 6 0 0 0 14 0M7 9V6l-3-2M17 9V6l3-2M8 15a4 3 0 0 0 8 0M10 12h.01M14 12h.01', roles: TODOS, barra: true },
  { a: '/inventario', texto: 'Inventario', icono: 'M3 7l9-4 9 4-9 4zM3 7v10l9 4 9-4V7M12 11v10', roles: TODOS, barra: true },
  { a: '/tratamientos', texto: 'Tratamientos', icono: 'M17 3l4 4M19 5l-9 9M14 6l4 4M6 14l4 4M3 21l4-4M7 13l4 4', roles: TODOS, barra: true },
  { a: '/alertas', texto: 'Alertas', icono: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4', roles: OPERAN },
  { a: '/maestros', texto: 'Personas y proveedores', icono: 'M16 19v-1a4 4 0 0 0-8 0v1M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6M20 19v-1a3 3 0 0 0-2-2.8M4 19v-1a3 3 0 0 1 2-2.8', roles: OPERAN },
  { a: '/auditoria', texto: 'Historial', icono: 'M12 7v5l3 2M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5', roles: ['ADMIN', 'AUDITOR'] },
  { a: '/importar', texto: 'Importar', icono: 'M12 20V9M7 13l5-5 5 5M5 4h14', roles: ['ADMIN'] },
  { a: '/exportar', texto: 'Exportar', icono: 'M12 4v11M7 11l5 5 5-5M5 20h14', roles: ['ADMIN', 'AUDITOR'] },
]

/** Enlaces visibles para un rol (mientras el perfil carga, solo los comunes). */
export function enlacesPara(rol: string | null | undefined): Enlace[] {
  return ENLACES.filter((e) => (rol ? e.roles.includes(rol) : e.roles === TODOS))
}

const ICONO_MAS = 'M4 6h16M4 12h16M4 18h16'
const ICONO_MAS_CERRAR = 'M6 6l12 12M18 6L6 18'
const ICONO_VACA = ENLACES[1].icono
const ICONO_SUMAR = 'M12 5v14M5 12h14'

function Icono({ d, tam = 22 }: { d: string; tam?: number }) {
  return (
    <svg className="icono" viewBox="0 0 24 24" width={tam} height={tam} aria-hidden="true" focusable="false">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** Enlaces con un indicador verde que se desliza hasta la sección elegida. */
function Enlaces({ enlaces, grupo }: { enlaces: Enlace[]; grupo: string }) {
  const quieto = useReducedMotion()
  return (
    <>
      {enlaces.map((e) => (
        <NavLink key={e.a} to={e.a} end={e.a === '/'} className="nav-item">
          {({ isActive }) => (
            <>
              {isActive && (
                <motion.span
                  layoutId={`indicador-${grupo}`}
                  className="indicador"
                  transition={quieto ? { duration: 0 } : { type: 'spring', stiffness: 520, damping: 38 }}
                />
              )}
              <Icono d={e.icono} />
              <span className="nav-texto">{e.texto}</span>
            </>
          )}
        </NavLink>
      ))}
    </>
  )
}

/** Botón principal: registrar un tratamiento con sus dosis. */
function BotonRegistrar({ clase }: { clase: string }) {
  return (
    <Link to="/tratamientos?nuevo=1" className={clase}>
      <Icono d={ICONO_SUMAR} tam={24} />
      <span className="nav-texto">Registrar</span>
    </Link>
  )
}

export function Layout() {
  const { perfil } = useSesion()
  const { pathname } = useLocation()
  const [masAbierto, setMasAbierto] = useState(false)

  useEffect(() => setMasAbierto(false), [pathname])
  useEffect(() => {
    if (!masAbierto) return
    const alTeclear = (e: KeyboardEvent) => e.key === 'Escape' && setMasAbierto(false)
    const fuera = (e: PointerEvent) => {
      const t = e.target as Element | null
      if (!t?.closest('#menu-mas, .nav-inferior')) setMasAbierto(false)
    }
    window.addEventListener('keydown', alTeclear)
    document.addEventListener('pointerdown', fuera)
    return () => {
      window.removeEventListener('keydown', alTeclear)
      document.removeEventListener('pointerdown', fuera)
    }
  }, [masAbierto])

  const enlaces = enlacesPara(perfil?.rol)
  const opera = puedeOperar(perfil?.rol)
  // Con el botón Registrar al centro caben 2 + 2 en la barra; sin él, 4
  const enBarra = enlaces.filter((e) => e.barra).slice(0, opera ? 3 : 4)
  const secundarios = enlaces.filter((e) => !enBarra.includes(e))

  return (
    <AvisoProvider>
    <div className="app">
      <div className="fondo" aria-hidden="true" />
      <header className="cabecera vidrio">
        <span className="marca">
          <span className="marca-logo"><Icono d={ICONO_VACA} /></span>
          <span className="marca-texto">Moncopulli</span>
        </span>
        <MenuCuenta />
      </header>

      <nav id="nav-lateral" className="nav-lateral vidrio" aria-label="Principal">
        {opera && <BotonRegistrar clase="btn btn-primario registrar-lateral" />}
        <Enlaces enlaces={enlaces} grupo="lateral" />
      </nav>

      <main className="principal">
        <Pagina key={pathname}>
          <Suspense fallback={<Esqueleto filas={4} />}>
            <Outlet />
          </Suspense>
        </Pagina>
      </main>

      <nav className={`nav-inferior vidrio${opera ? ' con-registrar' : ''}`} aria-label="Principal (teléfono)">
        <Enlaces enlaces={enBarra.slice(0, 2)} grupo="barra" />
        {opera && <BotonRegistrar clase="nav-registrar" />}
        <Enlaces enlaces={enBarra.slice(2)} grupo="barra" />
        {secundarios.length > 0 && (
          <button
            type="button"
            className="nav-item"
            aria-expanded={masAbierto}
            aria-controls="menu-mas"
            onClick={() => setMasAbierto((v) => !v)}
          >
            <Icono d={masAbierto ? ICONO_MAS_CERRAR : ICONO_MAS} />
            <span className="nav-texto">Más</span>
          </button>
        )}
      </nav>
      {masAbierto && (
        <motion.div
          id="menu-mas"
          className="menu-mas vidrio"
          role="group"
          aria-label="Más secciones"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16 }}
        >
          <Enlaces enlaces={secundarios} grupo="mas" />
        </motion.div>
      )}
    </div>
    </AvisoProvider>
  )
}
