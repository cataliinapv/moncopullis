import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useSesion } from '../auth/SesionProvider'
import { useAviso } from '../components/Avisos'
import { CampoSelect } from '../components/Campos'
import { FichaAnimal } from '../components/FichaAnimal'
import { FormularioDialogo } from '../components/FormularioDialogo'
import { EtiquetaBeta } from '../components/EtiquetaBeta'
import { IconoLector } from '../components/IconoLector'
import { ZonaArchivo } from '../components/ZonaArchivo'
import {
  FiltroRepetidas, Lineas, buscarLectura, conectarBle, conectarSerie, fichaAnimal, hayBluetoothWeb, hayPuertoSerieWeb,
  registrarLectura, uuidDeTexto, vincularChip, type Conexion, type Ficha, type ResultadoBusqueda,
} from '../data/lector'
import type { Animal } from '../data/tipos'
import { FormAnimal } from '../formularios/FormAnimal'
import { formatoNumero, textoDiio } from '../lib/formato'
import { formatoChip, interpretarLectura, leerCsvBaston, type Lectura } from '../lib/lectura'
import { puedeOperar } from '../lib/permisos'

type Resultado = ResultadoBusqueda | { estado: 'error'; mensaje: string } | null

interface EnSesion {
  id: number
  hora: Date
  lectura: Lectura
  estado: 'encontrado' | 'sugerido' | 'nuevo' | 'error'
  detalle: string
}

interface ResumenCsv {
  archivo: string
  total: number
  hechas: number
  encontrados: number
  nuevos: { lectura: Lectura; diio: string | null }[]
  sugeridos: number
  errores: number
}

const BAUDIOS = [9600, 19200, 38400, 57600, 115200]
const ESPERA_TECLADO_MS = 250 // bastón en modo teclado sin Enter: se procesa tras esta pausa

function animalDeFicha(f: Ficha): Animal {
  const a = f.animal
  return {
    id: a.id, diio: a.diio, categoria: a.categoria, estado_productivo: a.estado_productivo, fecha_baja: a.fecha_baja,
    motivo_baja: a.motivo_baja, propietario_id: a.propietario_id, fecha_nacimiento: a.fecha_nacimiento, madre_id: a.madre_id,
    origen_ingreso: a.origen_ingreso, observaciones: a.observaciones, chip: a.chip, sexo: a.sexo, padre_id: a.padre_id,
    padre_externo: a.padre_externo,
  }
}

function claveDe(l: Lectura): string {
  return l.chip ?? l.diio ?? l.texto
}

function vibrar(ms: number) {
  try {
    navigator.vibrate?.(ms)
  } catch {
    // sin vibración
  }
}

/** Marca de 'repasar una lectura de la sesión' (no es un pistoleo nuevo). */
const REPASO = '__repaso__'

export function Lector() {
  const { perfil } = useSesion()
  const opera = puedeOperar(perfil?.rol)
  const aviso = useAviso()
  const [params, setParams] = useSearchParams()
  const [texto, setTexto] = useState('')
  const [resultado, setResultado] = useState<Resultado>(null)
  const [buscando, setBuscando] = useState(false)
  const [sesion, setSesion] = useState<EnSesion[]>([])
  const [conexion, setConexion] = useState<Conexion | null>(null)
  const [conectando, setConectando] = useState(false)
  const [baudios, setBaudios] = useState(9600)
  const [errorConexion, setErrorConexion] = useState('')
  const [agregar, setAgregar] = useState<{ chip: string | null; diio: string | null } | null>(null)
  const [editar, setEditar] = useState<Animal | null>(null)
  const [vincular, setVincular] = useState<{ chip: string; animalId: number; nombre: string } | null>(null)
  const [csv, setCsv] = useState<ResumenCsv | null>(null)
  const campo = useRef<HTMLInputElement>(null)
  const filtro = useRef(new FiltroRepetidas())
  const contador = useRef(0)
  // Solo la búsqueda más reciente puede mostrar su resultado (una respuesta lenta no pisa a una lectura nueva)
  const vigente = useRef(0)
  const reloj = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const dialogoAbierto = agregar !== null || editar !== null || vincular !== null

  const enfocar = useCallback(() => {
    if (!dialogoAbierto) campo.current?.focus({ preventScroll: true })
  }, [dialogoAbierto])

  const mostrarFicha = useCallback(async (id: number) => {
    const turno = ++vigente.current
    setBuscando(true)
    try {
      const f = await fichaAnimal(id)
      if (turno !== vigente.current) return
      setResultado({ estado: 'encontrado', chip: f.animal.chip, diio: f.animal.diio, ficha: f })
    } catch (e) {
      if (turno !== vigente.current) return
      setResultado({ estado: 'error', mensaje: e instanceof Error ? e.message : 'No se pudo abrir la ficha.' })
    }
    setBuscando(false)
  }, [])

  /** Agrega una lectura a la lista de la sesión, en orden de llegada (la más nueva arriba). */
  const agregarASesion = useCallback((fila: EnSesion) => {
    setSesion((s) => [fila, ...s].sort((x, y) => y.id - x.id).slice(0, 30))
  }, [])

  /** Lo que llega del bastón (cualquier vía) o se escribe a mano. */
  const procesar = useCallback(async (entrada: string, dispositivo: string | null) => {
    const l = interpretarLectura(entrada)
    if (!l) {
      setResultado({ estado: 'error', mensaje: `No reconozco «${entrada.trim().slice(0, 40)}» como chip ni DIIO.` })
      vibrar(200)
      return
    }
    // Repasar una lectura de la sesión no es un pistoleo nuevo: ni filtro ni historial
    const repaso = dispositivo === REPASO
    if (!repaso && !filtro.current.nueva(claveDe(l))) return
    const turno = ++vigente.current
    setBuscando(true)
    const id = ++contador.current
    const hora = new Date()
    try {
      if (opera && !repaso) {
        // El historial de lecturas no debe frenar la ficha: si falla, se avisa y se sigue
        void registrarLectura(crypto.randomUUID(), l, new Date(), dispositivo).catch(() => aviso('No se pudo guardar la lectura en el historial.'))
      }
      const r = await buscarLectura(l)
      const detalle = r.estado === 'encontrado'
        ? `${r.ficha.animal.diio ? textoDiio(r.ficha.animal.diio) : 'Sin DIIO'}${r.ficha.resguardo_hasta ? ' · en resguardo' : ''}`
        : r.estado === 'sugerido' ? '¿Es este animal? Falta confirmar' : 'Animal nuevo'
      // La lista de la sesión guarda todas las lecturas, aunque una más nueva ya esté en pantalla
      if (!repaso) agregarASesion({ id, hora, lectura: l, estado: r.estado, detalle })
      if (turno !== vigente.current) return
      setResultado(r)
      vibrar(r.estado === 'encontrado' ? 60 : 150)
    } catch (e) {
      const mensaje = e instanceof Error ? e.message : 'No se pudo buscar.'
      if (!repaso) agregarASesion({ id, hora, lectura: l, estado: 'error' as const, detalle: mensaje })
      if (turno !== vigente.current) return
      setResultado({ estado: 'error', mensaje })
    }
    setBuscando(false)
  }, [opera, aviso, agregarASesion])

  // Ficha pedida desde otra pantalla: /lector?animal=ID
  const animalPedido = params.get('animal')
  useEffect(() => {
    if (animalPedido && /^\d+$/.test(animalPedido)) void mostrarFicha(Number(animalPedido))
  }, [animalPedido, mostrarFicha])

  useEffect(() => {
    enfocar()
  }, [enfocar, resultado])

  // Bastón en modo teclado aunque el campo no tenga el foco (por ejemplo, después de tocar la ficha):
  // teclas muy seguidas (< 60 ms) seguidas de Enter se toman como una lectura.
  useEffect(() => {
    let acumulado = ''
    let ultima = 0
    const alTeclear = (e: KeyboardEvent) => {
      const destino = e.target as HTMLElement | null
      if (dialogoAbierto || destino?.closest('input, textarea, select, [contenteditable="true"]')) return
      const ahora = performance.now()
      if (ahora - ultima > 60) acumulado = ''
      ultima = ahora
      if (e.key === 'Enter') {
        if (acumulado.length >= 9) {
          e.preventDefault()
          void procesar(acumulado, 'Bastón (teclado)')
        }
        acumulado = ''
      } else if (e.key.length === 1) {
        acumulado += e.key
      }
    }
    window.addEventListener('keydown', alTeclear)
    return () => window.removeEventListener('keydown', alTeclear)
  }, [dialogoAbierto, procesar])

  // Al salir de la pantalla se corta la conexión con el bastón
  useEffect(() => () => conexion?.cerrar(), [conexion])

  function enviarCampo(valor: string) {
    clearTimeout(reloj.current)
    if (!valor.trim()) return
    setTexto('')
    void procesar(valor, 'Bastón (teclado)')
  }

  function cambiarCampo(valor: string) {
    setTexto(valor)
    clearTimeout(reloj.current)
    // Bastón que escribe el número sin Enter: si ya hay un chip completo, se procesa solo tras una pausa corta
    if (interpretarLectura(valor)?.chip) reloj.current = setTimeout(() => enviarCampo(valor), ESPERA_TECLADO_MS)
  }

  async function conectar(tipo: 'ble' | 'serie') {
    setErrorConexion('')
    setConectando(true)
    conexion?.cerrar()
    let nombre = 'Bastón'
    const lineas = new Lineas((linea) => void procesar(linea, nombre))
    const alCortar = () => {
      lineas.cerrar()
      setConexion(null)
      aviso('Se desconectó el bastón.')
    }
    try {
      const c = tipo === 'ble'
        ? await conectarBle((t) => lineas.agregar(t), alCortar)
        : await conectarSerie(baudios, (t) => lineas.agregar(t), alCortar)
      nombre = c.nombre
      setConexion(c)
      aviso(`Conectado: ${c.nombre}. Ya puedes pistolear.`)
    } catch (e) {
      lineas.cerrar()
      const msg = e instanceof Error ? e.message : ''
      // Cancelar la ventana de elección del navegador no es un error
      if (!/cancel|user gesture|No port selected|chooser/i.test(msg)) {
        setErrorConexion(msg || 'No se pudo conectar el bastón.')
      }
    }
    setConectando(false)
  }

  function desconectar() {
    conexion?.cerrar()
    setConexion(null)
  }

  async function cargarCsv(archivo: File) {
    if (archivo.size > 5 * 1024 * 1024) {
      aviso('El archivo pesa más de 5 MB. Divídelo en partes.')
      return
    }
    const filas = leerCsvBaston(await archivo.text())
    if (!filas.length) {
      setCsv({ archivo: archivo.name, total: 0, hechas: 0, encontrados: 0, nuevos: [], sugeridos: 0, errores: 0 })
      return
    }
    const res: ResumenCsv = { archivo: archivo.name, total: filas.length, hechas: 0, encontrados: 0, nuevos: [], sugeridos: 0, errores: 0 }
    setCsv({ ...res })
    const vistos = new Set<string>()
    let i = 0
    // 4 a la vez: rápido sin saturar la conexión
    const trabajar = async () => {
      while (i < filas.length) {
        const f = filas[i++]
        try {
          if (opera) {
            // Si el historial la rechaza (p. ej. lectura de hace más de 60 días) igual se revisa el animal
            const uuid = await uuidDeTexto(`${archivo.name}|${f.linea}|${f.lectura.texto}`)
            await registrarLectura(uuid, f.lectura, f.fecha ?? new Date(), `CSV ${archivo.name}`.slice(0, 80)).catch(() => undefined)
          }
          const clave = claveDe(f.lectura)
          if (!vistos.has(clave)) {
            vistos.add(clave)
            const r = await buscarLectura(f.lectura)
            if (r.estado === 'encontrado') res.encontrados++
            else if (r.estado === 'sugerido') res.sugeridos++
            else res.nuevos.push({ lectura: f.lectura, diio: r.diio ?? r.diio_sugerido })
          }
        } catch {
          res.errores++
        }
        res.hechas++
        if (res.hechas % 10 === 0 || res.hechas === res.total) setCsv({ ...res, nuevos: [...res.nuevos] })
      }
    }
    await Promise.all([trabajar(), trabajar(), trabajar(), trabajar()])
    setCsv({ ...res, nuevos: [...res.nuevos] })
  }

  const r = resultado
  return (
    <>
      <h1 className="titulo-con-etiqueta">Lector de bastón <EtiquetaBeta /></h1>
      <p className="muted">Pistolea el arete y aparece todo el animal. Si es nuevo, te ofrece agregarlo.</p>
      <p className="aviso-beta" role="note">
        <strong>Función en prueba.</strong> La estamos probando con bastones reales y puede cambiar. Si algo no
        funciona con tu bastón, avísanos indicando la marca y el modelo.
      </p>

      <section className="lector-panel" aria-label="Lectura">
        <label htmlFor="lector-campo" className="lector-etiqueta">
          <IconoLector tam={26} /> Número del chip o DIIO
        </label>
        <div className="lector-campo">
          <input
            id="lector-campo"
            ref={campo}
            value={texto}
            inputMode="numeric"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="Pistolea aquí"
            onChange={(e) => cambiarCampo(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                enviarCampo(texto)
              }
            }}
          />
          <button type="button" className="btn btn-primario" disabled={!texto.trim() || buscando} onClick={() => enviarCampo(texto)}>
            Buscar
          </button>
        </div>
        <p className="campo-ayuda">
          {conexion
            ? `Conectado a ${conexion.nombre}. Pistolea cuando quieras.`
            : 'Si tu bastón escribe solo el número, pistolea y listo.'}
        </p>

        <div className="lector-conectar">
          {conexion ? (
            <button type="button" className="btn" onClick={desconectar}>Desconectar bastón</button>
          ) : (
            <>
              {hayBluetoothWeb() && (
                <button type="button" className="btn" disabled={conectando} onClick={() => void conectar('ble')}>
                  Conectar por Bluetooth
                </button>
              )}
              {hayPuertoSerieWeb() && (
                <>
                  <button type="button" className="btn" disabled={conectando} onClick={() => void conectar('serie')}>
                    Conectar por cable o puerto COM
                  </button>
                  <CampoSelect etiqueta="Velocidad del puerto" value={String(baudios)} onChange={(e) => setBaudios(Number(e.target.value))}
                    ayuda="Déjala en 9.600 si no sabes.">
                    {BAUDIOS.map((b) => <option key={b} value={b}>{formatoNumero(b)}</option>)}
                  </CampoSelect>
                </>
              )}
              {!hayBluetoothWeb() && !hayPuertoSerieWeb() && (
                <p className="campo-ayuda">
                  Este equipo no se conecta directo al bastón. Usa la app Android o sube el archivo del bastón aquí abajo.
                </p>
              )}
            </>
          )}
        </div>
        {errorConexion && <p role="alert" className="form-error">{errorConexion}</p>}
      </section>

      <div aria-live="polite">
        {buscando && <p className="muted">Buscando…</p>}
        {r?.estado === 'error' && <p role="alert" className="form-error">{r.mensaje}</p>}
        {r?.estado === 'nuevo' && (
          <section className="lector-aviso">
            <h2>Animal nuevo</h2>
            <p>
              {r.chip ? `El chip ${formatoChip(r.chip)}` : `El DIIO ${textoDiio(r.diio)}`} no está registrado.
              {opera ? ' ¿Quieres agregarlo?' : ' Pídele a un operario o administrador que lo agregue.'}
            </p>
            {opera && (
              <div className="form-acciones">
                <button type="button" className="btn btn-primario" onClick={() => setAgregar({ chip: r.chip, diio: r.diio ?? r.diio_sugerido })}>
                  Agregar animal
                </button>
              </div>
            )}
          </section>
        )}
        {r?.estado === 'sugerido' && r.chip && (
          <section className="lector-aviso">
            <h2>¿Es este animal?</h2>
            <p>
              El chip {formatoChip(r.chip)} no está asignado, pero el animal con DIIO {textoDiio(r.sugerido.diio)} no tiene
              chip y su número calza. Revisa el arete antes de confirmar.
            </p>
            {opera && (
              <div className="form-acciones">
                <button type="button" className="btn" onClick={() => setAgregar({ chip: r.chip, diio: null })}>No, es otro animal</button>
                <button type="button" className="btn btn-primario"
                  onClick={() => setVincular({ chip: r.chip as string, animalId: r.sugerido.id, nombre: textoDiio(r.sugerido.diio) })}>
                  Sí, asignar el chip
                </button>
              </div>
            )}
          </section>
        )}
        {r?.estado === 'encontrado' && (
          <FichaAnimal
            ficha={r.ficha}
            abrir={(id) => {
              setParams({ animal: String(id) })
            }}
            acciones={opera && !r.ficha.animal.fecha_baja ? (
              <button type="button" className="btn" onClick={() => setEditar(animalDeFicha(r.ficha))}>Editar animal</button>
            ) : undefined}
          />
        )}
      </div>

      <section className="ficha-seccion" aria-labelledby="t-csv">
        <h2 id="t-csv">Subir archivo del bastón</h2>
        <p className="muted">Si pistoleaste sin internet, sube aquí el archivo que guarda el bastón (CSV, de cualquier marca).</p>
        <ZonaArchivo
          titulo="Arrastra el archivo aquí"
          ayuda="o toca para elegirlo"
          aceptar=".csv,.txt,text/csv,text/plain"
          elegido={csv?.archivo}
          alElegir={(f) => void cargarCsv(f)}
        />
        {csv && (
          <div className="lector-resumen" aria-live="polite">
            {csv.total === 0 ? (
              <p className="form-error">No encontré números de chip ni DIIO en {csv.archivo}.</p>
            ) : (
              <>
                <p>
                  {csv.hechas < csv.total ? `Procesando ${formatoNumero(csv.hechas)} de ${formatoNumero(csv.total)}…` : `Listo: ${formatoNumero(csv.total)} lecturas.`}
                  {' '}Registrados: {formatoNumero(csv.encontrados)} · Por confirmar: {formatoNumero(csv.sugeridos)} · Nuevos: {formatoNumero(csv.nuevos.length)}
                  {csv.errores ? ` · Con error: ${formatoNumero(csv.errores)}` : ''}
                </p>
                {csv.nuevos.length > 0 && opera && (
                  <ul className="lector-nuevos">
                    {csv.nuevos.slice(0, 50).map((n) => (
                      <li key={claveDe(n.lectura)}>
                        <span>{n.lectura.chip ? formatoChip(n.lectura.chip) : textoDiio(n.lectura.diio)}</span>
                        <button type="button" className="btn btn-chico" onClick={() => setAgregar({ chip: n.lectura.chip, diio: n.diio })}>Agregar</button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        )}
      </section>

      {sesion.length > 0 && (
        <section className="ficha-seccion" aria-labelledby="t-sesion">
          <h2 id="t-sesion">Lecturas de esta sesión</h2>
          <ul className="lector-sesion">
            {sesion.map((s) => (
              <li key={s.id} className={`lector-sesion-${s.estado}`}>
                <button type="button" className="enlace-fila" onClick={() => void procesar(s.lectura.texto, REPASO)}>
                  <strong>{s.hora.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</strong>
                  {' · '}{s.lectura.chip ? formatoChip(s.lectura.chip) : textoDiio(s.lectura.diio)} · {s.detalle}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {agregar && (
        <FormAnimal
          animal={null}
          inicial={agregar}
          alGuardar={(id) => setParams({ animal: String(id) })}
          alExito={() => undefined}
          onCerrar={() => setAgregar(null)}
        />
      )}
      {editar && (
        <FormAnimal animal={editar} alExito={() => void mostrarFicha(editar.id)} onCerrar={() => setEditar(null)} />
      )}
      {vincular && (
        <FormularioDialogo
          titulo="Asignar chip"
          textoEnviar="Sí, asignar"
          exito="Chip asignado."
          enviar={() => vincularChip(vincular.animalId, vincular.chip)}
          alExito={() => void mostrarFicha(vincular.animalId)}
          onCerrar={() => setVincular(null)}
        >
          <p>¿Asignar el chip <strong>{formatoChip(vincular.chip)}</strong> al animal con DIIO <strong>{vincular.nombre}</strong>?</p>
          <p className="muted">Desde ahora, al pistolear ese arete se abrirá su ficha.</p>
        </FormularioDialogo>
      )}
    </>
  )
}
