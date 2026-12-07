// Lector de bastón: búsqueda, ficha, lecturas y conexiones (migración 0024).
import type { Lectura } from '../lib/lectura'
import { ejecutar } from './ejecutar'

export interface AnimalCorto {
  id: number
  diio: string | null
  chip: string | null
  categoria: string
  sexo: string | null
  fecha_nacimiento: string | null
  de_baja: boolean
  padre_externo: string | null
}

export interface Ficha {
  animal: {
    id: number
    diio: string | null
    chip: string | null
    categoria: string
    sexo: string | null
    estado_productivo: string | null
    fecha_nacimiento: string | null
    fecha_baja: string | null
    motivo_baja: string | null
    origen_ingreso: string | null
    observaciones: string | null
    padre_externo: string | null
    madre_id: number | null
    padre_id: number | null
    propietario_id: number | null
    propietario: string | null
  }
  resguardo_hasta: string | null
  madre: AnimalCorto | null
  padre: AnimalCorto | null
  abuelos: {
    materna: AnimalCorto | null
    materno: AnimalCorto | null
    materno_externo: string | null
    paterna: AnimalCorto | null
    paterno: AnimalCorto | null
    paterno_externo: string | null
  }
  crias: AnimalCorto[]
  tratamientos: { id: number; fecha: string; motivo: string | null; indicado_por: string | null; anulado: boolean; pendientes: number; medicamentos: string | null }[]
  dosis: { fecha: string; medicamento: string; cantidad: number; unidad: string; lote: string | null; resguardo_hasta: string | null; por: string | null }[]
  pendientes: { dosis_id: number; fecha_programada: string; medicamento: string; cantidad: number; unidad: string; atrasada: boolean }[]
  lecturas: { fecha: string; origen: string; dispositivo: string | null; por: string | null }[]
}

export type ResultadoBusqueda =
  | { estado: 'encontrado'; chip: string | null; diio: string | null; ficha: Ficha }
  | { estado: 'sugerido'; chip: string | null; diio: string | null; sugerido: AnimalCorto }
  | { estado: 'nuevo'; chip: string | null; diio: string | null; diio_sugerido: string | null }

export const buscarLectura = (l: Lectura) =>
  ejecutar<ResultadoBusqueda>('fn_buscar_lectura', { p_chip: l.chip, p_diio: l.diio })

export const fichaAnimal = (id: number) => ejecutar<Ficha>('fn_ficha_animal', { p_id: id })

export const vincularChip = (animalId: number, chip: string) =>
  ejecutar('fn_vincular_chip', { p_animal_id: animalId, p_chip: chip })

/** Guarda la lectura en el historial. Con el mismo uuid no se duplica (importar el mismo CSV dos veces). */
export const registrarLectura = (uuid: string, l: Lectura, fecha: Date, dispositivo: string | null) =>
  ejecutar<{ estado: string; animal_id: number | null }>('fn_registrar_lectura', {
    p_uuid: uuid, p_codigo: l.texto, p_chip: l.chip, p_diio: l.diio, p_fecha: fecha.toISOString(),
    p_origen: 'WEBAPP', p_dispositivo: dispositivo,
  })

/** uuid estable a partir de un texto (archivo + fila): reimportar el mismo CSV no duplica lecturas. */
export async function uuidDeTexto(texto: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto))).slice(0, 16)
  h[6] = (h[6] & 0x0f) | 0x50 // versión 5 (basado en nombre)
  h[8] = (h[8] & 0x3f) | 0x80
  const x = Array.from(h, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`
}

// ---------------------------------------------------------------------------------------------
// Conexiones directas desde el navegador (Chrome o Edge en computador o Android; el iPhone no las permite:
// ahí se usa el modo teclado del bastón o el CSV).
// ---------------------------------------------------------------------------------------------

/** Servicios "puerto serie por Bluetooth de bajo consumo" que usan los módulos de los bastones. */
export const SERVICIOS_BLE: (string | number)[] = [
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART (muy común)
  0xffe0, // HM-10 / CC254x
  0xfff0, // módulos genéricos
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // Microchip / ISSC
  '0000fefb-0000-1000-8000-00805f9b34fb', // Telit / Stollmann
  '0003cdd0-0000-1000-8000-00805f9b0131', // u-blox serial
]

/**
 * Junta los trozos que llegan por Bluetooth o cable y entrega líneas completas. Si el bastón no manda salto de
 * línea, entrega lo acumulado tras 300 ms sin datos.
 */
export class Lineas {
  private buffer = ''
  private reloj: ReturnType<typeof setTimeout> | undefined
  constructor(private readonly alLinea: (linea: string) => void, private readonly esperaMs = 300) {}

  agregar(trozo: string): void {
    this.buffer += trozo
    // Fin de lectura: CR, LF o ETX (0x03), según la marca
    // eslint-disable-next-line no-control-regex
    const partes = this.buffer.split(/[\r\n\u0003]+/)
    this.buffer = partes.pop() ?? ''
    for (const p of partes) if (p.trim()) this.alLinea(p)
    clearTimeout(this.reloj)
    if (this.buffer.trim()) {
      this.reloj = setTimeout(() => {
        const resto = this.buffer
        this.buffer = ''
        if (resto.trim()) this.alLinea(resto)
      }, this.esperaMs)
    }
    if (this.buffer.length > 500) this.buffer = this.buffer.slice(-200)
  }

  cerrar(): void {
    clearTimeout(this.reloj)
  }
}

/** Evita registrar dos veces la misma lectura si el bastón la repite en pocos segundos. */
export class FiltroRepetidas {
  private ultima = ''
  private cuando = 0
  constructor(private readonly ventanaMs = 3000) {}
  nueva(clave: string, ahora = Date.now()): boolean {
    if (clave === this.ultima && ahora - this.cuando < this.ventanaMs) return false
    this.ultima = clave
    this.cuando = ahora
    return true
  }
}

// Tipos mínimos de Web Bluetooth y Web Serial (no vienen en la librería estándar de TypeScript)
interface CaracteristicaBle extends EventTarget {
  properties: { notify: boolean; indicate: boolean }
  value?: DataView
  startNotifications(): Promise<CaracteristicaBle>
}
interface ServicioBle { getCharacteristics(): Promise<CaracteristicaBle[]> }
interface DispositivoBle extends EventTarget {
  name?: string
  gatt?: { connect(): Promise<{ getPrimaryServices(): Promise<ServicioBle[]> }>; disconnect(): void; connected: boolean }
}
interface PuertoSerie {
  open(o: { baudRate: number }): Promise<void>
  close(): Promise<void>
  readable: ReadableStream<Uint8Array> | null
  getInfo?(): { usbVendorId?: number }
}
interface NavegadorConPuertos {
  bluetooth?: { requestDevice(o: { acceptAllDevices: boolean; optionalServices: (string | number)[] }): Promise<DispositivoBle> }
  serial?: { requestPort(): Promise<PuertoSerie> }
}

const nav = () => navigator as unknown as NavegadorConPuertos
export const hayBluetoothWeb = () => typeof navigator !== 'undefined' && !!nav().bluetooth
export const hayPuertoSerieWeb = () => typeof navigator !== 'undefined' && !!nav().serial

export interface Conexion {
  nombre: string
  cerrar(): void
}

/** Bluetooth de bajo consumo: se suscribe a todas las características que notifican en los servicios conocidos. */
export async function conectarBle(alTexto: (t: string) => void, alCortar: () => void): Promise<Conexion> {
  const disp = await nav().bluetooth!.requestDevice({ acceptAllDevices: true, optionalServices: SERVICIOS_BLE })
  if (!disp.gatt) throw new Error('Ese equipo no permite conexión Bluetooth de datos.')
  const servidor = await disp.gatt.connect()
  const decodificador = new TextDecoder()
  let suscritas = 0
  for (const s of await servidor.getPrimaryServices()) {
    for (const c of await s.getCharacteristics().catch(() => [] as CaracteristicaBle[])) {
      if (!c.properties.notify && !c.properties.indicate) continue
      await c.startNotifications()
      c.addEventListener('characteristicvaluechanged', () => {
        if (c.value) alTexto(decodificador.decode(c.value))
      })
      suscritas++
    }
  }
  if (!suscritas) {
    disp.gatt.disconnect()
    throw new Error('Ese bastón no envía lecturas por Bluetooth de bajo consumo. Usa el modo teclado o el CSV.')
  }
  disp.addEventListener('gattserverdisconnected', alCortar)
  return { nombre: disp.name || 'Bastón Bluetooth', cerrar: () => disp.gatt?.disconnect() }
}

/** Puerto serie: cable USB o Bluetooth clásico emparejado en el computador (aparece como puerto COM). */
export async function conectarSerie(baudios: number, alTexto: (t: string) => void, alCortar: () => void): Promise<Conexion> {
  const puerto = await nav().serial!.requestPort()
  await puerto.open({ baudRate: baudios })
  if (!puerto.readable) throw new Error('No se pudo leer el puerto.')
  const lector = puerto.readable.getReader()
  const decodificador = new TextDecoder()
  let abierto = true
  void (async () => {
    try {
      while (abierto) {
        const { value, done } = await lector.read()
        if (done) break
        if (value) alTexto(decodificador.decode(value, { stream: true }))
      }
    } catch {
      // desconectado
    } finally {
      lector.releaseLock()
      if (abierto) alCortar()
    }
  })()
  return {
    nombre: 'Bastón por puerto',
    cerrar: () => {
      abierto = false
      void lector.cancel().catch(() => undefined).then(() => puerto.close().catch(() => undefined))
    },
  }
}
