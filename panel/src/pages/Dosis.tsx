import { useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ErrorCarga, Esqueleto, Insignia } from '../components/Estado'
import { ResultadoAplicacion, type DosisAplicada } from '../components/ResultadoAplicacion'
import {
  agruparDosis, LIMITE_DOSIS, listarDosisAplicadasHoy, listarDosisPorAplicar, momentoDosis, TEXTO_MOMENTO, textoAplicadaPor,
  textoCategoria, textoFechaCorta, textoHora, type DosisDelDia,
} from '../data/dosis'
import { useEstadoTiempoReal, useTiempoReal } from '../data/tiempoReal'
import { useConsulta } from '../data/useConsulta'
import { FormAplicar } from '../formularios/FormAplicar'
import { FormMotivo } from '../formularios/FormMotivo'
import { formatoNumero, textoDiio } from '../lib/formato'

const ICONO_RELOJ = 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z'

const fechaLargaFmt = new Intl.DateTimeFormat('es-CL', { weekday: 'long', day: 'numeric', month: 'long' })
function fechaLarga(d: Date): string {
  const t = fechaLargaFmt.format(d)
  return t.charAt(0).toUpperCase() + t.slice(1)
}

const cantidad = (d: DosisDelDia) => `${formatoNumero(d.cantidad)} ${d.medicamento?.unidad_base ?? ''}`.trim()

/** Punto "En vivo": los cambios llegan solos. */
export function EnVivo() {
  const estado = useEstadoTiempoReal()
  if (estado !== 'en_vivo') return null
  return (
    <span className="en-vivo">
      <span className="en-vivo-punto" aria-hidden="true" />
      En vivo
    </span>
  )
}

interface TarjetaProps {
  d: DosisDelDia
  ahora: Date
  onAplicar?: () => void
  onOmitir?: () => void
}

function TarjetaDosis({ d, ahora, onAplicar, onOmitir }: TarjetaProps) {
  const quieto = useReducedMotion()
  const aplicada = d.estado === 'APLICADA'
  const momento = momentoDosis(d.fecha_programada, ahora)
  const fecha = aplicada ? d.fecha_aplicada : d.fecha_programada
  const categoria = textoCategoria(d.animal?.categoria)
  return (
    <motion.article
      layout={!quieto}
      initial={quieto ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={quieto ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.2 }}
      className={`tarjeta-dosis${!aplicada && momento === 'atrasada' ? ' tarjeta-atrasada' : ''}${aplicada ? ' tarjeta-aplicada' : ''}`}
      aria-label={`${textoDiio(d.animal?.diio)}, ${d.medicamento?.nombre_comercial ?? 'dosis'}`}
    >
      <div className="td-cabeza">
        {aplicada ? (
          <Insignia tono="ok">Aplicada</Insignia>
        ) : momento === 'atrasada' ? (
          <Insignia tono="error">{TEXTO_MOMENTO[momento]}</Insignia>
        ) : (
          <span className="insignia insignia-info">{TEXTO_MOMENTO[momento]}</span>
        )}
        <span className="td-cuando">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
            <path d={ICONO_RELOJ} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {textoHora(fecha)} · {textoFechaCorta(fecha, ahora)}
        </span>
      </div>
      <p className="td-diio">{textoDiio(d.animal?.diio)}</p>
      <p className="td-med">{d.medicamento?.nombre_comercial ?? 'Medicamento'} · {cantidad(d)}</p>
      {categoria && <p className="td-cat">{categoria}</p>}
      {aplicada ? (
        <p className="td-autor">{textoAplicadaPor(d, ahora)}</p>
      ) : (
        (onAplicar || onOmitir) && (
          <div className="td-acciones">
            {onOmitir && <button type="button" className="btn" onClick={onOmitir}>Omitir</button>}
            {onAplicar && <button type="button" className="btn btn-primario" onClick={onAplicar}>Aplicar</button>}
          </div>
        )
      )}
    </motion.article>
  )
}

function Grilla({ children }: { children: ReactNode }) {
  return (
    <div className="grilla-dosis">
      <AnimatePresence initial={false} mode="popLayout">{children}</AnimatePresence>
    </div>
  )
}

type Accion = { tipo: 'aplicar' | 'omitir'; dosis: DosisDelDia } | null

export function Dosis() {
  const pendientes = useConsulta(() => listarDosisPorAplicar(), [], 'dosis.pendientes')
  const aplicadas = useConsulta(() => listarDosisAplicadasHoy(), [], 'dosis.aplicadas')
  const refrescar = () => {
    pendientes.refrescar()
    aplicadas.refrescar()
  }
  useTiempoReal(['dosis', 'tratamiento'], refrescar)
  const [accion, setAccion] = useState<Accion>(null)
  const [resultado, setResultado] = useState<DosisAplicada | null>(null)

  // La hora se toma en cada carga para que "Atrasada" y "Hoy" se recalculen con los datos
  const ahora = new Date()
  const g = agruparDosis(pendientes.datos ?? [], ahora)
  const cargando = pendientes.estado === 'cargando'

  return (
    <>
      <header className="hero hero-dosis">
        <div className="hero-fila">
          <p className="hero-dia">{fechaLarga(ahora)}</p>
          <EnVivo />
        </div>
        <h1>Dosis por aplicar</h1>
        <p className="hero-contadores" aria-live="polite">
          {cargando || !pendientes.datos ? (
            '\u00a0'
          ) : (
            <>
              <span>{g.porAplicar.length} por aplicar</span>
              {g.atrasadas > 0 && (
                <>
                  {' · '}
                  <span className="hero-atrasadas">{g.atrasadas} {g.atrasadas === 1 ? 'atrasada' : 'atrasadas'}</span>
                </>
              )}
            </>
          )}
        </p>
      </header>

      {pendientes.estado === 'error' ? (
        <ErrorCarga onReintentar={pendientes.recargar} />
      ) : cargando ? (
        <Esqueleto filas={3} />
      ) : (
        <>
          {(pendientes.datos?.length ?? 0) >= LIMITE_DOSIS && (
            <p role="note" className="advertencia">
              Hay más de {LIMITE_DOSIS} dosis programadas: aquí se muestran las {LIMITE_DOSIS} más antiguas. Aplica u omite estas para ver el resto.
            </p>
          )}
          {g.porAplicar.length === 0 ? (
            <p className="vacio">No quedan dosis por aplicar hoy.</p>
          ) : (
            <Grilla>
              {g.porAplicar.map((d) => (
                <TarjetaDosis
                  key={d.id}
                  d={d}
                  ahora={ahora}
                  onAplicar={() => setAccion({ tipo: 'aplicar', dosis: d })}
                  onOmitir={() => setAccion({ tipo: 'omitir', dosis: d })}
                />
              ))}
            </Grilla>
          )}
          {g.proximas.length > 0 && (
            <section aria-labelledby="t-proximas">
              <h2 id="t-proximas" className="titulo-seccion">Próximas</h2>
              <Grilla>
                {g.proximas.map((d) => (
                  <TarjetaDosis
                    key={d.id}
                    d={d}
                    ahora={ahora}
                    onAplicar={() => setAccion({ tipo: 'aplicar', dosis: d })}
                    onOmitir={() => setAccion({ tipo: 'omitir', dosis: d })}
                  />
                ))}
              </Grilla>
            </section>
          )}
        </>
      )}

      {aplicadas.datos && aplicadas.datos.length > 0 && (
        <section aria-labelledby="t-aplicadas">
          <h2 id="t-aplicadas" className="titulo-seccion">Aplicadas hoy</h2>
          <Grilla>
            {aplicadas.datos.map((d) => (
              <TarjetaDosis key={d.id} d={d} ahora={ahora} />
            ))}
          </Grilla>
        </section>
      )}

      {accion?.tipo === 'aplicar' && (
        <FormAplicar
          dosis={accion.dosis}
          onCerrar={() => setAccion(null)}
          alExito={() => {
            const d = accion.dosis
            setResultado({
              id: d.id,
              diio: d.animal?.diio ?? null,
              medicamento: d.medicamento?.nombre_comercial ?? 'Dosis',
              cantidad: d.cantidad,
              unidad: d.medicamento?.unidad_base ?? '',
            })
            refrescar()
          }}
        />
      )}
      {accion?.tipo === 'omitir' && (
        <FormMotivo
          titulo={`Omitir dosis de ${textoDiio(accion.dosis.animal?.diio)}`}
          etiqueta="Motivo para omitir la dosis"
          textoEnviar="Omitir dosis"
          exito="Dosis omitida."
          rpc="fn_omitir_dosis"
          parametroTexto="p_motivo"
          params={{ p_dosis_id: accion.dosis.id }}
          onCerrar={() => setAccion(null)}
          alExito={refrescar}
        />
      )}
      {resultado && <ResultadoAplicacion dosis={resultado} onCerrar={() => setResultado(null)} />}
    </>
  )
}
