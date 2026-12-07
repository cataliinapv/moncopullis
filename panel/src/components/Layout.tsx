import { Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { motion, useReducedMotion } from 'framer-motion'
import { puedeOperar } from '../lib/permisos'
import { useSesion } from '../auth/SesionProvider'
import { useConexionTiempoReal } from '../data/tiempoReal'
import { Pagina } from './Animaciones'
import { AvisoProvider } from './Avisos'
import { MenuCuenta } from './MenuCuenta'
import { Esqueleto } from './Estado'
import { BotonLector } from './BotonLector'
import { EtiquetaBeta } from './EtiquetaBeta'
import { ICONO_VACA, IconoVaca } from './IconoVaca'
import { TRAZO_LECTOR } from './IconoLector'

// Trazos de 24x24 (estilo línea), dibujados con currentColor.
interface Enlace {
  a: string
  texto: string
  icono: string
  /** Función en prueba: se marca con la etiqueta Beta. */
  beta?: boolean
  roles: string[]
  /** Va en la barra inferior del teléfono; el resto queda en "Más". */
  barra?: boolean
}

const TODOS = ['ADMIN', 'OPERARIO', 'AUDITOR']
const OPERAN = ['ADMIN', 'OPERARIO']
const ENLACES: Enlace[] = [
  { a: '/', texto: 'Inicio', icono: 'M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6', roles: TODOS, barra: true },
  { a: '/animales', texto: 'Animales', icono: ICONO_VACA, roles: TODOS, barra: true },
  { a: '/inventario', texto: 'Inventario', icono: 'M3 7l9-4 9 4-9 4zM3 7v10l9 4 9-4V7M12 11v10', roles: TODOS, barra: true },
  { a: '/tratamientos', texto: 'Tratamientos', icono: 'M17 3l4 4M19 5l-9 9M14 6l4 4M6 14l4 4M3 21l4-4M7 13l4 4', roles: TODOS, barra: true },
  { a: '/lector', texto: 'Lector de bastón', icono: TRAZO_LECTOR, roles: TODOS, beta: true },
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
const ICONO_SUMAR = 'M12 5v14M5 12h14'
const ICONO_DOSIS = 'M8 12.5l3 3 5-6M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z'
const ICONO_TRATAMIENTO = 'M14 3v4a1 1 0 0 0 1 1h4M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2zM12 11v6M9 14h6'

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
              {e.icono === ICONO_VACA ? <IconoVaca tam={28} /> : <Icono d={e.icono} />}
              <span className="nav-texto">{e.texto}</span>
              {e.beta && <EtiquetaBeta />}
            </>
          )}
        </NavLink>
      ))}
    </>
  )
}

/** Las dos acciones principales: aplicar las dosis del día y registrar un tratamiento nuevo. */
function BotonesRegistrar({ clase = '' }: { clase?: string }) {
  return (
    <div className={`registrar-acciones ${clase}`}>
      <NavLink to="/dosis" className="btn btn-primario registrar-lateral registrar-dosis">
        <Icono d={ICONO_DOSIS} tam={24} />
        <span className="nav-texto">Registrar dosis</span>
      </NavLink>
      <Link to="/tratamientos?nuevo=1" className="btn registrar-lateral registrar-tratamiento">
        <Icono d={ICONO_TRATAMIENTO} tam={24} />
        <span className="nav-texto">Registrar tratamiento</span>
      </Link>
    </div>
  )
}

export function Layout() {
  const { perfil } = useSesion()
  const { pathname, search } = useLocation()
  // Menús del teléfono: "Más" o la hoja con las dos acciones de Registrar
  const [abierto, setAbierto] = useState<'mas' | 'registrar' | null>(null)
  const masAbierto = abierto === 'mas'
  const registrarAbierto = abierto === 'registrar'
  useConexionTiempoReal(perfil?.rol)

  useEffect(() => setAbierto(null), [pathname, search])
  useEffect(() => {
    if (!abierto) return
    const alTeclear = (e: KeyboardEvent) => e.key === 'Escape' && setAbierto(null)
    const fuera = (e: PointerEvent) => {
      const t = e.target as Element | null
      if (!t?.closest('#menu-mas, #menu-registrar, .nav-inferior')) setAbierto(null)
    }
    window.addEventListener('keydown', alTeclear)
    document.addEventListener('pointerdown', fuera)
    return () => {
      window.removeEventListener('keydown', alTeclear)
      document.removeEventListener('pointerdown', fuera)
    }
  }, [abierto])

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
          <img className="logo-emblema" src="/logo-moncopulli.svg" width={40} height={40} alt="" draggable={false} />
          <span className="marca-texto">Moncopulli</span>
        </span>
        <MenuCuenta />
      </header>

      <nav id="nav-lateral" className="nav-lateral vidrio" aria-label="Principal">
        {opera && <BotonesRegistrar />}
        <Enlaces enlaces={enlaces} grupo="lateral" />
      </nav>

      <main className="principal">
        <Pagina key={pathname}>
          <Suspense fallback={<Esqueleto filas={4} />}>
            <Outlet />
          </Suspense>
        </Pagina>
      </main>
      <BotonLector />

      <nav className={`nav-inferior vidrio${opera ? ' con-registrar' : ''}`} aria-label="Principal (teléfono)">
        <Enlaces enlaces={enBarra.slice(0, 2)} grupo="barra" />
        {opera && (
          <button
            type="button"
            className="nav-registrar"
            aria-expanded={registrarAbierto}
            aria-controls="menu-registrar"
            onClick={() => setAbierto((a) => (a === 'registrar' ? null : 'registrar'))}
          >
            <Icono d={registrarAbierto ? ICONO_MAS_CERRAR : ICONO_SUMAR} tam={24} />
            <span className="nav-texto">Registrar</span>
          </button>
        )}
        <Enlaces enlaces={enBarra.slice(2)} grupo="barra" />
        {secundarios.length > 0 && (
          <button
            type="button"
            className="nav-item"
            aria-expanded={masAbierto}
            aria-controls="menu-mas"
            onClick={() => setAbierto((a) => (a === 'mas' ? null : 'mas'))}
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
      {registrarAbierto && (
        <motion.div
          id="menu-registrar"
          className="menu-registrar vidrio"
          role="group"
          aria-label="Registrar"
          onClick={() => setAbierto(null)}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16 }}
        >
          <BotonesRegistrar clase="registrar-hoja" />
        </motion.div>
      )}
    </div>
    </AvisoProvider>
  )
}
