import { useId } from 'react'
import { ICONO_VACA, IconoVaca } from '../components/IconoVaca'
import { Link } from 'react-router-dom'
import { ErrorCarga, Esqueleto, Insignia, Vista } from '../components/Estado'
import { BarraStock } from '../components/Filtros'
import { useSesion } from '../auth/SesionProvider'
import {
  contarAlertasAbiertas,
  contarAnimalesActivos,
  contarLotesPorVencer,
  contarMedicamentosBajoMinimo,
  contarTratamientosAbiertos,
  listarLotesPorVencer,
  listarMedicamentos,
  listarTratamientos,
} from '../data/consultas'
import { contarDosisPorAplicar, listarDosisAplicadasHoy, textoAplicadaPor } from '../data/dosis'
import { useTiempoReal, type Tabla } from '../data/tiempoReal'
import { useConsulta } from '../data/useConsulta'
import { formatoFecha, formatoFechaHora, formatoNumero, textoDiio } from '../lib/formato'
import { puedeOperar } from '../lib/permisos'
import { DIAS_ALERTA, diasParaVencer, estadoStock } from '../lib/vencimiento'

const MAX_LISTA = 5

// Trazos de 24x24, los mismos de la navegación
const IC = {
  stock: 'M3 7l9-4 9 4-9 4zM3 7v10l9 4 9-4V7M12 11v10',
  vence: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  alerta: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
  animal: ICONO_VACA,
  trat: 'M17 3l4 4M19 5l-9 9M14 6l4 4M6 14l4 4M3 21l4-4M7 13l4 4',
  dosis: 'M8 12.5l3 3 5-6M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
}


function Trazo({ d }: { d: string }) {
  if (d === ICONO_VACA) return <IconoVaca tam={22} />
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

interface CifraProps {
  titulo: string
  a: string
  cargar: () => Promise<number>
  icono: string
  /** Tablas que, al cambiar, actualizan la cifra en tiempo real. */
  tablas: Tabla[]
  /** La cifra es una alerta cuando es mayor que cero. */
  alerta?: boolean
}

function Cifra({ titulo, a, cargar, icono, tablas, alerta }: CifraProps) {
  // Un nombre por tarjeta: si compartieran memoria, todas mostrarían la misma cifra
  const q = useConsulta(cargar, [], `resumen.cifra.${a}.${titulo}`)
  useTiempoReal(tablas, q.refrescar)
  const id = useId()
  const enAlerta = alerta && q.estado === 'ok' && (q.datos ?? 0) > 0
  const tono = q.estado !== 'ok' ? '' : enAlerta ? ' cifra-tono-alerta' : alerta ? ' cifra-tono-ok' : ''

  if (q.estado === 'error') {
    return (
      <section className="cifra" aria-labelledby={id}>
        <h2 id={id}>{titulo}</h2>
        <ErrorCarga onReintentar={q.recargar} mensaje="No se pudo obtener la cifra." />
      </section>
    )
  }

  return (
    <Link to={a} className={`cifra cifra-enlace${tono}`} aria-labelledby={id}>
      <h2 id={id}><span className="cifra-icono"><Trazo d={icono} /></span>{titulo}</h2>
      {q.estado === 'cargando' || q.datos === null ? (
        <Esqueleto filas={1} />
      ) : (
        <>
          <p className={`cifra-valor${enAlerta ? ' cifra-alerta' : ''}`}>{formatoNumero(q.datos)}</p>
          {alerta && (
            <p className={`cifra-estado${enAlerta ? ' cifra-estado-alerta' : ''}`}>{enAlerta ? 'Revisar' : 'Al día'}</p>
          )}
        </>
      )}
    </Link>
  )
}

function DiasLote({ fecha }: { fecha: string }) {
  const d = diasParaVencer(fecha)
  if (d === null) return <Insignia tono="neutro">Sin fecha</Insignia>
  if (d < 0) return <Insignia tono="error">Vencido hace {-d} {d === -1 ? 'día' : 'días'}</Insignia>
  if (d === 0) return <Insignia tono="error">Vence hoy</Insignia>
  return <Insignia tono="alerta">Vence en {d} {d === 1 ? 'día' : 'días'}</Insignia>
}

function BajoMinimo() {
  const q = useConsulta(listarMedicamentos, [], 'resumen.medicamentos')
  useTiempoReal(['medicamento'], q.refrescar)
  return (
    <section className="panel-lista" aria-labelledby="t-bajo">
      <h2 id="t-bajo">Medicamentos bajo el mínimo</h2>
      <Vista
        q={q}
        filasEsqueleto={3}
        mensajeVacio="Todo el stock está sobre su mínimo."
        esVacio={(meds) => !meds.some((m) => estadoStock(m.stock_actual, m.stock_minimo) === 'bajo')}
      >
        {(meds) => {
          const bajos = meds.filter((m) => estadoStock(m.stock_actual, m.stock_minimo) === 'bajo')
          return (
            <ul className="lista">
              {bajos.slice(0, MAX_LISTA).map((m) => (
                <li key={m.id}>
                  <span className="lista-principal">{m.nombre_comercial}</span>
                  <span className="lista-dato">
                    {formatoNumero(m.stock_actual)} / {formatoNumero(m.stock_minimo)} {m.unidad_base}
                  </span>
                  <BarraStock actual={m.stock_actual} minimo={m.stock_minimo} />
                </li>
              ))}
              {bajos.length > MAX_LISTA && (
                <li className="lista-mas">
                  <Link to="/inventario?filtro=bajo">Ver los {bajos.length}</Link>
                </li>
              )}
            </ul>
          )
        }}
      </Vista>
    </section>
  )
}

function PorVencer() {
  const q = useConsulta(() => listarLotesPorVencer(MAX_LISTA), [], 'resumen.lotes')
  useTiempoReal(['lote'], q.refrescar)
  return (
    <section className="panel-lista" aria-labelledby="t-vencer">
      <h2 id="t-vencer">Lotes por vencer ({DIAS_ALERTA} días)</h2>
      <Vista q={q} filasEsqueleto={3} mensajeVacio="Ningún lote con stock vence pronto.">
        {(lotes) => (
          <ul className="lista">
            {lotes.map((l) => (
              <li key={l.id}>
                <span className="lista-principal">{l.medicamento?.nombre_comercial ?? '—'}</span>
                <span className="lista-dato">
                  Lote {l.numero_lote} · {formatoFecha(l.fecha_vencimiento)}
                </span>
                <DiasLote fecha={l.fecha_vencimiento} />
              </li>
            ))}
          </ul>
        )}
      </Vista>
    </section>
  )
}

function UltimosTratamientos() {
  const q = useConsulta(() => listarTratamientos(MAX_LISTA), [], 'resumen.tratamientos')
  useTiempoReal(['tratamiento'], q.refrescar)
  return (
    <section className="panel-lista" aria-labelledby="t-trat">
      <h2 id="t-trat">Últimos tratamientos</h2>
      <Vista q={q} filasEsqueleto={3} mensajeVacio="Aún no hay tratamientos registrados.">
        {(filas) => (
          <ul className="lista">
            {filas.map((t) => (
              <li key={t.id}>
                <span className="lista-principal">Animal {textoDiio(t.animal?.diio)}</span>
                <span className="lista-dato">
                  {t.motivo ?? 'Sin motivo'} · {formatoFechaHora(t.fecha_creacion)}
                </span>
                {t.fecha_anulacion ? <Insignia tono="error">Anulado</Insignia> : <Insignia tono="ok">Vigente</Insignia>}
              </li>
            ))}
            <li className="lista-mas">
              <Link to="/tratamientos">Ver todos</Link>
            </li>
          </ul>
        )}
      </Vista>
    </section>
  )
}

function AplicadasHoy({ opera }: { opera: boolean }) {
  const q = useConsulta(() => listarDosisAplicadasHoy(new Date(), MAX_LISTA), [], 'resumen.aplicadas')
  useTiempoReal(['dosis'], q.refrescar)
  return (
    <section className="panel-lista" aria-labelledby="t-aplicadas">
      <h2 id="t-aplicadas">Dosis aplicadas hoy</h2>
      <Vista q={q} filasEsqueleto={3} mensajeVacio="Hoy aún no se aplican dosis.">
        {(filas) => (
          <ul className="lista">
            {filas.map((d) => (
              <li key={d.id}>
                <span className="lista-principal">
                  {textoDiio(d.animal?.diio)} · {d.medicamento?.nombre_comercial ?? 'Dosis'}
                </span>
                <span className="lista-dato">{textoAplicadaPor(d)}</span>
                <Insignia tono="ok">Aplicada</Insignia>
              </li>
            ))}
            {opera && (
              <li className="lista-mas">
                <Link to="/dosis">Ver dosis del día</Link>
              </li>
            )}
          </ul>
        )}
      </Vista>
    </section>
  )
}

const hoyFmt = new Intl.DateTimeFormat('es-CL', { weekday: 'long', day: 'numeric', month: 'long' })
const hoyTexto = () => {
  const t = hoyFmt.format(new Date())
  return t.charAt(0).toUpperCase() + t.slice(1)
}

export function Resumen() {
  const { perfil } = useSesion()
  const opera = puedeOperar(perfil?.rol)
  return (
    <>
      <header className="hero">
        <p className="hero-dia">{hoyTexto()}</p>
        <h1>{perfil ? `Hola, ${perfil.nombres}` : 'Resumen'}</h1>
      </header>
      <div className="cifras">
        {opera && (
          <Cifra
            titulo="Dosis por aplicar"
            a="/dosis"
            cargar={() => contarDosisPorAplicar()}
            icono={IC.dosis}
            tablas={['dosis', 'tratamiento']}
          />
        )}
        <Cifra
          titulo="Bajo el mínimo"
          a="/inventario?filtro=bajo"
          cargar={contarMedicamentosBajoMinimo}
          icono={IC.stock}
          tablas={['medicamento']}
          alerta
        />
        <Cifra
          titulo="Lotes por vencer"
          a="/inventario"
          cargar={contarLotesPorVencer}
          icono={IC.vence}
          tablas={['lote']}
          alerta
        />
        {opera && (
          <Cifra
            titulo="Alertas abiertas"
            a="/alertas"
            cargar={contarAlertasAbiertas}
            icono={IC.alerta}
            tablas={['alerta']}
            alerta
          />
        )}
        <Cifra
          titulo="Animales activos"
          a="/animales"
          cargar={contarAnimalesActivos}
          icono={IC.animal}
          tablas={[]}
        />
        <Cifra
          titulo="Tratamientos en curso"
          a="/tratamientos"
          cargar={contarTratamientosAbiertos}
          icono={IC.trat}
          tablas={['tratamiento', 'dosis']}
        />
      </div>

      <h2 className="titulo-seccion">Para revisar</h2>
      <div className="paneles">
        <AplicadasHoy opera={opera} />
        <BajoMinimo />
        <PorVencer />
        <UltimosTratamientos />
      </div>
    </>
  )
}
