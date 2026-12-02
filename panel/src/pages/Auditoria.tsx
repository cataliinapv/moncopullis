import { useState } from 'react'
import { Vista } from '../components/Estado'
import { FILAS_POR_PAGINA, listarAuditoria } from '../data/consultas'
import type { RegistroAuditoria } from '../data/tipos'
import { useConsulta } from '../data/useConsulta'

const VERBO: Record<string, string> = {
  CREAR: 'registró',
  MODIFICAR: 'modificó',
  ANULAR: 'anuló',
  DAR_DE_BAJA: 'dio de baja',
  EXPORTAR: 'exportó',
  IMPORTAR: 'importó',
  ELIMINAR: 'eliminó',
}

const COSA: Record<string, string> = {
  dosis: 'una dosis',
  tratamiento: 'un tratamiento',
  medicamento: 'un medicamento',
  lote: 'un lote',
  movimiento_inventario: 'un movimiento de stock',
  animal: 'un animal',
  propietario: 'un propietario',
  proveedor: 'un proveedor',
  usuario: 'una cuenta de usuario',
  alerta: 'una alerta',
  intercambio: 'datos',
  importacion: 'datos',
  documento_veterinario: 'un documento',
}

const ORIGEN: Record<string, string> = {
  WEBAPP: 'Panel',
  APPMOVIL: 'App',
  TELEGRAM: 'Telegram',
  SISTEMA: 'Automático',
}

/** "Ana Pérez modificó una dosis": el registro dicho como lo contaría una persona. */
export function fraseAuditoria(r: Pick<RegistroAuditoria, 'accion' | 'entidad' | 'usuario'>): string {
  const quien = r.usuario ? `${r.usuario.nombres} ${r.usuario.apellidos}` : 'El sistema'
  const verbo = VERBO[r.accion] ?? r.accion.toLowerCase().replace(/_/g, ' ')
  const cosa = COSA[r.entidad] ?? r.entidad.replace(/_/g, ' ')
  return `${quien} ${verbo} ${cosa}`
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

function agruparPorDia(filas: RegistroAuditoria[]): { dia: string; filas: RegistroAuditoria[] }[] {
  const grupos: { dia: string; filas: RegistroAuditoria[] }[] = []
  for (const r of filas) {
    const dia = nombreDia(new Date(r.fecha))
    const ultimo = grupos[grupos.length - 1]
    if (ultimo && ultimo.dia === dia) ultimo.filas.push(r)
    else grupos.push({ dia, filas: [r] })
  }
  return grupos
}

export function Auditoria() {
  const [pagina, setPagina] = useState(0)
  const q = useConsulta(() => listarAuditoria(pagina), [pagina])
  const hayMas = (q.datos?.length ?? 0) > FILAS_POR_PAGINA

  return (
    <>
      <h1>Historial</h1>
      <Vista
        q={q}
        mensajeVacio={pagina === 0 ? 'Todavía no hay cambios registrados.' : 'No hay más cambios.'}
        filasEsqueleto={6}
      >
        {(filas) => (
          <div className="historial">
            {agruparPorDia(filas.slice(0, FILAS_POR_PAGINA)).map((g) => (
              <section key={g.dia} className="historial-dia" aria-label={g.dia}>
                <h2 className="historial-fecha">{g.dia}</h2>
                <ol className="historial-lista">
                  {g.filas.map((r) => (
                    <li key={r.id} className="historial-item">
                      <span className="historial-hora">{formatoHora.format(new Date(r.fecha))}</span>
                      <span className="historial-frase">{fraseAuditoria(r)}</span>
                      {r.origen && <span className={`origen origen-${r.origen.toLowerCase()}`}>{ORIGEN[r.origen] ?? r.origen}</span>}
                    </li>
                  ))}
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
