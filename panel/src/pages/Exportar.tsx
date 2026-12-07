import { useMemo, useState, type FormEvent } from 'react'
import { useSesion } from '../auth/SesionProvider'
import { useAviso } from '../components/Avisos'
import { CampoSelect, CampoTexto } from '../components/Campos'
import { Tabla, type Columna } from '../components/Tabla'
import { ejecutar } from '../data/ejecutar'
import {
  listarUsuariosPublico, modulosPara, obtenerModulo, textoFiltros, type ClaveModulo, type FiltrosExportacion,
} from '../data/exportacion'
import { useConsulta } from '../data/useConsulta'
import { etiqueta, ROLES } from '../lib/etiquetas'
import { descargar, LIMITE_FILAS, nombreArchivo, nombrePersona, sha256Hex } from '../lib/exportar'
import { formatoNumero } from '../lib/formato'
import { generarXlsx, textoCelda, type Celda, type ColumnaXlsx } from '../lib/xlsx'

const FILAS_VISTA = 10

interface Resultado {
  archivo: string
  modulo: string
  filas: number
  sha256: string
  truncado: boolean
  columnas: ColumnaXlsx[]
  muestra: Celda[][]
}

interface FilaVista { n: number; celdas: Celda[] }

export function Exportar() {
  const { perfil } = useSesion()
  const modulos = modulosPara(perfil?.rol)
  const aviso = useAviso()
  const usuarios = useConsulta(listarUsuariosPublico, [])
  const [clave, setClave] = useState<ClaveModulo | ''>('')
  const [usuarioId, setUsuarioId] = useState('')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState('')
  const [resultado, setResultado] = useState<Resultado | null>(null)
  const modulo = modulos.find((m) => m.clave === clave)

  async function exportar(ev: FormEvent) {
    ev.preventDefault()
    if (!modulo) {
      setError('Elige qué quieres descargar.')
      return
    }
    if (modulo.filtroFecha && desde && hasta && desde > hasta) {
      setError('La fecha "Desde" no puede ser posterior a "Hasta".')
      return
    }
    setError('')
    setResultado(null)
    setTrabajando(true)
    try {
      const filtros: FiltrosExportacion = {
        usuarioId: modulo.filtroUsuario && usuarioId ? Number(usuarioId) : null,
        desde: modulo.filtroFecha && desde ? desde : null,
        hasta: modulo.filtroFecha && hasta ? hasta : null,
      }
      const persona = usuarios.datos?.find((u) => u.id === filtros.usuarioId)
      const tabla = await obtenerModulo(modulo.clave, filtros)
      const bytes = generarXlsx({ nombre: modulo.titulo, columnas: tabla.columnas, filas: tabla.filas })
      const sha256 = await sha256Hex(bytes)
      await ejecutar('fn_registrar_exportacion', {
        p_alcance: modulo.clave, p_formato: 'XLSX', p_filas: tabla.filas.length, p_sha256: sha256,
        p_filtros: textoFiltros(filtros, persona ? nombrePersona(persona) : null) || null,
      })
      const archivo = nombreArchivo(modulo.titulo)
      descargar(bytes, archivo)
      setResultado({
        archivo, modulo: modulo.titulo, filas: tabla.filas.length, sha256, truncado: tabla.truncado,
        columnas: tabla.columnas, muestra: tabla.filas.slice(0, FILAS_VISTA),
      })
      aviso('Archivo Excel descargado.')
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'No se pudo descargar el archivo.')
    }
    setTrabajando(false)
  }

  const columnasVista = useMemo<Columna<FilaVista>[]>(
    () => (resultado?.columnas ?? []).map((c, i) => ({
      titulo: c.titulo,
      numerica: c.tipo === 'numero',
      render: (f: FilaVista) => textoCelda(f.celdas[i], c.tipo) || '—',
    })),
    [resultado],
  )

  if (modulos.length === 0) {
    return (
      <>
        <h1>Exportar</h1>
        <p className="vacio">Tu rol no puede exportar datos.</p>
      </>
    )
  }

  return (
    <>
      <h1>Exportar a Excel</h1>
      <p className="muted">Elige qué datos quieres y toca <strong>Descargar Excel</strong>.</p>
      <form className="exportar-form" onSubmit={(ev) => void exportar(ev)} noValidate>
        <CampoSelect
          etiqueta="¿Qué datos quieres?"
          value={clave}
          ayuda={modulo?.detalle}
          onChange={(e) => {
            setClave(e.target.value as ClaveModulo | '')
            setResultado(null)
            setError('')
          }}
        >
          <option value="">Elige qué descargar</option>
          {modulos.map((m) => (
            <option key={m.clave} value={m.clave}>{m.titulo}</option>
          ))}
        </CampoSelect>
        {modulo?.filtroUsuario && (
          <CampoSelect
            etiqueta="Solo de una persona (opcional)"
            value={usuarioId}
            ayuda={modulo.filtroUsuario}
            onChange={(e) => setUsuarioId(e.target.value)}
          >
            <option value="">Todas las personas</option>
            {(usuarios.datos ?? []).map((u) => (
              <option key={u.id} value={u.id}>{nombrePersona(u)} ({etiqueta(ROLES, u.rol)})</option>
            ))}
          </CampoSelect>
        )}
        {modulo?.filtroFecha && (
          <div className="exportar-fechas">
            <div>
              <CampoTexto etiqueta="Desde el día (opcional)" type="date" value={desde} max={hasta || undefined} onChange={(e) => setDesde(e.target.value)} />
            </div>
            <div>
              <CampoTexto etiqueta="Hasta el día (opcional)" type="date" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} />
            </div>
            <p className="campo-ayuda">Déjalas vacías para traer todo.</p>
          </div>
        )}
        <div className="form-acciones">
          <button type="submit" className="btn btn-primario" disabled={trabajando}>
            {trabajando ? 'Preparando archivo…' : 'Descargar Excel'}
          </button>
        </div>
      </form>
      {error && <p role="alert" className="form-error">{error}</p>}
      {resultado && (
        <section className="detalle exportar-resultado" aria-labelledby="t-resultado">
          <h2 id="t-resultado">Archivo descargado</h2>
          <p>
            <strong>{resultado.archivo}</strong>
            <br />
            {resultado.modulo}: {formatoNumero(resultado.filas)} {resultado.filas === 1 ? 'fila' : 'filas'}.
          </p>
          {resultado.truncado && (
            <p role="note" className="advertencia">
              El archivo llegó al máximo de {formatoNumero(LIMITE_FILAS)} filas: hay más datos que no se incluyeron.
              Usa las fechas o la persona para descargar por partes.
            </p>
          )}
          {resultado.filas === 0 ? (
            <p className="vacio">No hay datos con esos filtros. El archivo solo trae los títulos de las columnas.</p>
          ) : (
            <>
              <h3 className="exportar-vista-titulo">
                {resultado.filas > FILAS_VISTA ? `Así se ve el archivo (primeras ${FILAS_VISTA} filas)` : 'Así se ve el archivo'}
              </h3>
              <div className="exportar-vista">
                <Tabla
                  caption={`Vista previa de ${resultado.archivo}`}
                  columnas={columnasVista}
                  filas={resultado.muestra.map((celdas, n) => ({ n, celdas }))}
                  clave={(f) => f.n}
                />
              </div>
            </>
          )}
          <details className="exportar-huella">
            <summary>Código de verificación del archivo</summary>
            <p className="huella">{resultado.sha256}</p>
            <p className="campo-ayuda">Sirve para comprobar más adelante que el archivo no fue modificado.</p>
          </details>
        </section>
      )}
    </>
  )
}
