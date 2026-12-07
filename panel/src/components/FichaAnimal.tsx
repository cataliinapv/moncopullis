import type { ReactNode } from 'react'
import type { AnimalCorto, Ficha } from '../data/lector'
import { CATEGORIAS, ESTADOS_PRODUCTIVOS, MOTIVOS_BAJA, ORIGENES, SEXOS, etiqueta, textoResguardo } from '../lib/etiquetas'
import { formatoFecha, formatoFechaHora, formatoNumero, textoDiio } from '../lib/formato'
import { formatoChip } from '../lib/lectura'
import { Insignia } from './Estado'

/** "3 años y 2 meses", "5 meses", "12 días". */
export function edad(nacimiento: string | null, hoy = new Date()): string | null {
  if (!nacimiento) return null
  const n = new Date(`${nacimiento}T00:00:00`)
  if (Number.isNaN(n.getTime())) return null
  let meses = (hoy.getFullYear() - n.getFullYear()) * 12 + (hoy.getMonth() - n.getMonth())
  if (hoy.getDate() < n.getDate()) meses--
  if (meses < 1) {
    const dias = Math.max(0, Math.floor((hoy.getTime() - n.getTime()) / 86_400_000))
    return dias === 1 ? '1 día' : `${dias} días`
  }
  const a = Math.floor(meses / 12)
  const m = meses % 12
  const tm = m === 1 ? '1 mes' : `${m} meses`
  if (!a) return tm
  const ta = a === 1 ? '1 año' : `${a} años`
  return m ? `${ta} y ${tm}` : ta
}

function nombreCorto(a: AnimalCorto): string {
  return a.diio ? textoDiio(a.diio) : a.chip ? `Chip ${formatoChip(a.chip)}` : `Sin DIIO (n.º ${a.id})`
}

/** Casilla del árbol: animal registrado (se puede abrir), texto externo o "sin registrar". */
function Casilla({ rotulo, a, externo, abrir }: { rotulo: string; a: AnimalCorto | null; externo?: string | null; abrir: (id: number) => void }) {
  if (a) {
    return (
      <button type="button" className="arbol-casilla arbol-con-dato" onClick={() => abrir(a.id)}>
        <span className="arbol-rotulo">{rotulo}</span>
        <span className="arbol-nombre">{nombreCorto(a)}</span>
        <span className="arbol-extra">{etiqueta(CATEGORIAS, a.categoria)}{a.de_baja ? ' · de baja' : ''}</span>
      </button>
    )
  }
  return (
    <div className="arbol-casilla">
      <span className="arbol-rotulo">{rotulo}</span>
      <span className="arbol-nombre">{externo || 'Sin registrar'}</span>
      {externo && <span className="arbol-extra">Fuera del predio</span>}
    </div>
  )
}

function Seccion({ titulo, vacio, children, hay }: { titulo: string; vacio: string; hay: boolean; children: ReactNode }) {
  return (
    <section className="ficha-seccion">
      <h3>{titulo}</h3>
      {hay ? children : <p className="muted">{vacio}</p>}
    </section>
  )
}

/** Todo el animal en una pantalla: datos, resguardo de leche, árbol genealógico e historial. */
export function FichaAnimal({ ficha, abrir, acciones }: { ficha: Ficha; abrir: (id: number) => void; acciones?: ReactNode }) {
  const a = ficha.animal
  const resguardo = textoResguardo(ficha.resguardo_hasta)
  const anos = edad(a.fecha_nacimiento)
  const datos = [
    etiqueta(CATEGORIAS, a.categoria),
    a.sexo ? etiqueta(SEXOS, a.sexo) : null,
    a.estado_productivo ? etiqueta(ESTADOS_PRODUCTIVOS, a.estado_productivo) : null,
    anos,
  ].filter(Boolean).join(' · ')

  return (
    <article className="ficha" aria-labelledby="ficha-titulo">
      <header className="ficha-cabeza">
        <div>
          <h2 id="ficha-titulo">{a.diio ? `DIIO ${textoDiio(a.diio)}` : 'Animal sin DIIO'}</h2>
          <p className="ficha-datos">{datos}</p>
          <p className="muted">
            {a.chip ? `Chip ${formatoChip(a.chip)}` : 'Sin chip asignado'}
            {a.fecha_nacimiento ? ` · Nació el ${formatoFecha(a.fecha_nacimiento)}` : ''}
            {a.propietario ? ` · Propietario: ${a.propietario}` : ''}
            {a.origen_ingreso ? ` · ${etiqueta(ORIGENES, a.origen_ingreso)}` : ''}
          </p>
        </div>
        {a.fecha_baja && <Insignia tono="neutro">De baja ({etiqueta(MOTIVOS_BAJA, a.motivo_baja)})</Insignia>}
      </header>

      {resguardo ? (
        <p role="note" className="advertencia advertencia-fuerte">{resguardo}.</p>
      ) : (
        <p className="ficha-ok">Sin resguardo de leche vigente.</p>
      )}
      {acciones && <div className="form-acciones ficha-acciones">{acciones}</div>}

      <section className="ficha-seccion" aria-label="Árbol genealógico">
        <h3>Árbol genealógico</h3>
        <div className="arbol">
          <div className="arbol-fila arbol-abuelos">
            <Casilla rotulo="Abuela materna" a={ficha.abuelos.materna} abrir={abrir} />
            <Casilla rotulo="Abuelo materno" a={ficha.abuelos.materno} externo={ficha.abuelos.materno_externo} abrir={abrir} />
            <Casilla rotulo="Abuela paterna" a={ficha.abuelos.paterna} abrir={abrir} />
            <Casilla rotulo="Abuelo paterno" a={ficha.abuelos.paterno} externo={ficha.abuelos.paterno_externo} abrir={abrir} />
          </div>
          <div className="arbol-fila arbol-padres">
            <Casilla rotulo="Madre" a={ficha.madre} abrir={abrir} />
            <Casilla rotulo="Padre" a={ficha.padre} externo={a.padre_externo} abrir={abrir} />
          </div>
          <div className="arbol-fila">
            <div className="arbol-casilla arbol-actual">
              <span className="arbol-rotulo">Este animal</span>
              <span className="arbol-nombre">{a.diio ? textoDiio(a.diio) : 'Sin DIIO'}</span>
            </div>
          </div>
        </div>
        <h4>Crías ({ficha.crias.length})</h4>
        {ficha.crias.length ? (
          <div className="arbol-crias">
            {ficha.crias.map((c) => <Casilla key={c.id} rotulo={c.fecha_nacimiento ? formatoFecha(c.fecha_nacimiento) : 'Cría'} a={c} abrir={abrir} />)}
          </div>
        ) : (
          <p className="muted">Sin crías registradas.</p>
        )}
      </section>

      <Seccion titulo="Dosis por aplicar" vacio="Nada pendiente." hay={ficha.pendientes.length > 0}>
        <ul className="ficha-lista">
          {ficha.pendientes.map((p) => (
            <li key={p.dosis_id} className={p.atrasada ? 'ficha-atrasada' : undefined}>
              <strong>{formatoFechaHora(p.fecha_programada)}</strong> · {p.medicamento} {formatoNumero(p.cantidad)} {p.unidad.toLowerCase()}
              {p.atrasada ? ' · atrasada' : ''}
            </li>
          ))}
        </ul>
      </Seccion>

      <Seccion titulo="Últimas dosis aplicadas" vacio="Ninguna todavía." hay={ficha.dosis.length > 0}>
        <ul className="ficha-lista">
          {ficha.dosis.map((d, i) => (
            <li key={i}>
              <strong>{formatoFechaHora(d.fecha)}</strong> · {d.medicamento} {formatoNumero(d.cantidad)} {d.unidad.toLowerCase()}
              {d.lote ? ` · lote ${d.lote}` : ''}{d.por ? ` · ${d.por}` : ''}
            </li>
          ))}
        </ul>
      </Seccion>

      <Seccion titulo="Tratamientos" vacio="Sin tratamientos." hay={ficha.tratamientos.length > 0}>
        <ul className="ficha-lista">
          {ficha.tratamientos.map((t) => (
            <li key={t.id}>
              <strong>{formatoFecha(t.fecha)}</strong> · {t.motivo || t.medicamentos || 'Sin motivo'}
              {t.anulado ? ' · anulado' : t.pendientes > 0 ? ' · en curso' : ' · terminado'}
            </li>
          ))}
        </ul>
      </Seccion>

      <Seccion titulo="Últimas lecturas del bastón" vacio="Todavía no se ha pistoleado." hay={ficha.lecturas.length > 0}>
        <ul className="ficha-lista">
          {ficha.lecturas.map((l, i) => (
            <li key={i}>
              <strong>{formatoFechaHora(l.fecha)}</strong>{l.por ? ` · ${l.por}` : ''} · {l.origen === 'APPMOVIL' ? 'app' : 'panel'}
              {l.dispositivo ? ` · ${l.dispositivo}` : ''}
            </li>
          ))}
        </ul>
      </Seccion>

      {a.observaciones && (
        <section className="ficha-seccion">
          <h3>Observaciones</h3>
          <p>{a.observaciones}</p>
        </section>
      )}
    </article>
  )
}
