import { useState } from 'react'
import { CampoSelect } from '../components/Campos'
import { Vista } from '../components/Estado'
import { listarHistorial, listarUsuariosPublico, type RegistroHistorial } from '../data/exportacion'
import type { RegistroAuditoria } from '../data/tipos'
import { useConsulta } from '../data/useConsulta'
import { useTiempoReal } from '../data/tiempoReal'
import { etiqueta, ROLES } from '../lib/etiquetas'
import { cosaConArticulo, nombrePersona, ORIGENES_ACCION, origenLegible, verbo } from '../lib/exportar'

/** "Ana Pérez modificó una dosis": el registro dicho como lo contaría una persona. */
export function fraseAuditoria(r: Pick<RegistroAuditoria, 'accion' | 'entidad' | 'usuario'>): string {
  return `${quienLo(r.usuario)} ${verbo(r.accion)} ${cosaConArticulo(r.entidad)}`
}

function quienLo(usuario: RegistroAuditoria['usuario']): string {
  return usuario ? nombrePersona(usuario) : 'El sistema'
}

const formatoDia = new Intl.DateTimeFormat('es-CL', { weekday: 'long', day: 'numeric', month: 'long' })
const formatoHora = new Intl.DateTimeFormat('es-CL', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

function claveDia(fecha: Date): string {
  return `${fecha.getFullYear()}-${fecha.getMonth()}-${fecha.getDate()}`
}

/** "Hoy", "Ayer" o la fecha escrita, para agrupar el historial por día. */
export function nombreDia(fecha: Date, ahora: Date = new Date()): string {
  const ayer = new Date(ahora)
  ayer.setDate(ahora.getDate() - 1)
  if (claveDia(fecha) === claveDia(ahora)) return 'Hoy'
  if (claveDia(fecha) === claveDia(ayer)) return 'Ayer'
  const t = formatoDia.format(fecha)
  return t.charAt(0).toUpperCase() + t.slice(1)
}

function agruparPorDia(filas: RegistroHistorial[]): { dia: string; filas: RegistroHistorial[] }[] {
  const grupos: { dia: string; filas: RegistroHistorial[] }[] = []
  for (const r of filas) {
    const dia = nombreDia(new Date(r.fecha))
    const ultimo = grupos[grupos.length - 1]
    if (ultimo && ultimo.dia === dia) ultimo.filas.push(r)
    else grupos.push({ dia, filas: [r] })
  }
  return grupos
}

function FilaHistorial({ r }: { r: RegistroHistorial }) {
  const [abierta, setAbierta] = useState(false)
  const hayDetalle = r.descripcion !== '' || r.cambios.length > 0
  const hora = formatoHora.format(new Date(r.fecha))
  const contenido = (
    <>
      <span className="historial-hora">{hora}</span>
      <span className="historial-frase">
        <strong className="historial-quien">{quienLo(r.usuario)}</strong> {verbo(r.accion)} {cosaConArticulo(r.entidad)}
      </span>
      {r.origen && <span className={`origen origen-${r.origen.toLowerCase()}`}>{origenLegible(r.origen)}</span>}
    </>
  )
  return (
    <li className="historial-item historial-item-c">
      {hayDetalle ? (
        <button type="button" className="historial-boton" aria-expanded={abierta} onClick={() => setAbierta((x) => !x)}>
          {contenido}
          <span className="historial-ver">{abierta ? 'Ocultar' : 'Ver detalle'}</span>
        </button>
      ) : (
        <div className="historial-boton historial-sin-detalle">{contenido}</div>
      )}
      {abierta && (
        <div className="historial-detalle">
          {r.descripcion && <p>{r.descripcion}</p>}
          {r.cambios.length > 0 && (
            <ul className="historial-cambios">
              {r.cambios.map((c, i) => <li key={i}>{c}</li>)}
            </ul>
          )}
        </div>
      )}
    </li>
  )
}

export function Auditoria() {
  const [pagina, setPagina] = useState(0)
  const [usuarioId, setUsuarioId] = useState('')
  const [origen, setOrigen] = useState('')
  const usuarios = useConsulta(listarUsuariosPublico, [])
  const q = useConsulta(
    () => listarHistorial(pagina, { usuarioId: usuarioId ? Number(usuarioId) : null, origen: origen || null }),
    [pagina, usuarioId, origen],
  )
  useTiempoReal(['auditoria'], q.refrescar)
  const hayMas = q.datos?.hayMas ?? false
  const filtrado = usuarioId !== '' || origen !== ''

  return (
    <>
      <h1>Historial</h1>
      <div className="historial-filtros">
        <div>
          <CampoSelect
            etiqueta="Persona"
            value={usuarioId}
            onChange={(e) => {
              setUsuarioId(e.target.value)
              setPagina(0)
            }}
          >
            <option value="">Todas las personas</option>
            {(usuarios.datos ?? []).map((u) => (
              <option key={u.id} value={u.id}>{nombrePersona(u)} ({etiqueta(ROLES, u.rol)})</option>
            ))}
          </CampoSelect>
        </div>
        <div>
          <CampoSelect
            etiqueta="Hecho desde"
            value={origen}
            onChange={(e) => {
              setOrigen(e.target.value)
              setPagina(0)
            }}
          >
            <option value="">Todos</option>
            {Object.entries(ORIGENES_ACCION).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </CampoSelect>
        </div>
        {filtrado && (
          <button
            type="button"
            className="btn historial-limpiar"
            onClick={() => {
              setUsuarioId('')
              setOrigen('')
              setPagina(0)
            }}
          >
            Ver todo
          </button>
        )}
      </div>
      <Vista
        q={q}
        mensajeVacio={
          pagina > 0 ? 'No hay más cambios.' : filtrado ? 'No hay cambios con estos filtros.' : 'Todavía no hay cambios registrados.'
        }
        esVacio={(d) => d.filas.length === 0}
        filasEsqueleto={6}
      >
        {(datos) => (
          <div className="historial">
            {agruparPorDia(datos.filas).map((g) => (
              <section key={g.dia} className="historial-dia" aria-label={g.dia}>
                <h2 className="historial-fecha">{g.dia}</h2>
                <ol className="historial-lista">
                  {g.filas.map((r) => <FilaHistorial key={r.id} r={r} />)}
                </ol>
              </section>
            ))}
          </div>
        )}
      </Vista>
      {(pagina > 0 || hayMas) && (
        <nav className="paginacion" aria-label="Páginas del historial">
          <button type="button" className="btn" disabled={pagina === 0} onClick={() => setPagina((p) => p - 1)}>
            Más recientes
          </button>
          <button type="button" className="btn" disabled={!hayMas} onClick={() => setPagina((p) => p + 1)}>
            Más antiguos
          </button>
        </nav>
      )}
    </>
  )
}
