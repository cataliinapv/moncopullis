/**
 * Interpreta lo que entrega un bastón lector (o lo que se escribe a mano) y devuelve el chip y/o el DIIO.
 * La misma lógica está en la app Android (movil/.../data/lector/InterpretarLectura.kt) con las mismas pruebas.
 *
 * Chip electrónico (ISO 11784/11785, FDX-B y HDX): 3 dígitos de país o fabricante + 12 de número = 15 dígitos.
 * Cada marca lo escribe distinto; se aceptan:
 *   982000123456789 · 982 000123456789 · 982.000123456789 · 982-000123456789 · 982_000123456789
 *   con prefijos o sufijos de la marca ("LA ", "EID:", "TAG=", "R", fecha, peso, etc.)
 *   hexadecimal 3+10 ("3D6.00075BCD15", "3D6 00075BCD15"), que se convierte a decimal
 * DIIO visual (arete): 9 dígitos, por ejemplo escrito a mano o leído con código de barras.
 */
export interface Lectura {
  /** Chip de 15 dígitos, si se encontró. */
  chip: string | null
  /** DIIO de 9 dígitos, si lo leído era un DIIO. */
  diio: string | null
  /** Texto tal como llegó (recortado), para el historial. */
  texto: string
}

const MAX_NACIONAL = 274_877_906_943 // 2^38 - 1: máximo número del chip según ISO 11784
const MAX_TEXTO = 200

function decimal(texto: string): string | null {
  // 3 dígitos + separador opcional + 12 dígitos, sin más dígitos pegados a los lados
  const m = /(?<!\d)(\d{3})[\s._-]?(\d{12})(?!\d)/.exec(texto)
  if (!m) return null
  return Number(m[2]) <= MAX_NACIONAL ? m[1] + m[2] : null
}

function hexadecimal(texto: string): string | null {
  const m = /(?<![0-9A-F])([0-9A-F]{3})[\s._-]?([0-9A-F]{10})(?![0-9A-F])/.exec(texto.toUpperCase())
  if (!m || !/[A-F]/.test(m[1] + m[2])) return null // sin letras es decimal (se revisa antes)
  const pais = parseInt(m[1], 16)
  const nacional = parseInt(m[2], 16)
  if (pais > 999 || nacional > MAX_NACIONAL) return null
  return String(pais).padStart(3, '0') + String(nacional).padStart(12, '0')
}

function diioSolo(texto: string): string | null {
  const m = /(?<!\d)(\d{9})(?!\d)/.exec(texto)
  return m ? m[1] : null
}

/** null si en el texto no hay un chip ni un DIIO reconocible. */
export function interpretarLectura(entrada: string): Lectura | null {
  // Los bastones mandan caracteres de control (STX/ETX, CR, LF) alrededor del número: se cambian por espacios
  // eslint-disable-next-line no-control-regex
  const texto = entrada.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, MAX_TEXTO)
  if (!texto) return null
  const chip = decimal(texto) ?? hexadecimal(texto)
  if (chip) return { chip, diio: null, texto }
  const diio = diioSolo(texto)
  return diio ? { chip: null, diio, texto } : null
}

/** "982 000123456789": más fácil de leer y comparar con lo que muestra el bastón. */
export function formatoChip(chip: string): string {
  return `${chip.slice(0, 3)} ${chip.slice(3)}`
}

// ---------------------------------------------------------------------------------------------
// CSV exportado por el bastón (cada marca usa columnas distintas)
// ---------------------------------------------------------------------------------------------
export interface FilaCsv {
  lectura: Lectura
  /** Fecha de la lectura si el archivo la trae; null si no. */
  fecha: Date | null
  linea: number
}

function separador(linea: string): string {
  const cuenta = (c: string) => linea.split(c).length - 1
  const opciones = [';', ',', '\t', '|'].map((c) => [c, cuenta(c)] as const).sort((a, b) => b[1] - a[1])
  return opciones[0][1] > 0 ? opciones[0][0] : ','
}

/** Fecha en formatos comunes: 2026-12-07 14:30, 07/12/2026 14:30(:15), 07-12-2026. Día antes que mes. */
export function leerFecha(texto: string): Date | null {
  const t = texto.trim()
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(t)
  if (m) return armar(+m[1], +m[2], +m[3], m[4], m[5], m[6])
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(t)
  if (m) return armar(+m[3], +m[2], +m[1], m[4], m[5], m[6])
  return null
}

function armar(a: number, mes: number, d: number, h?: string, mi?: string, s?: string): Date | null {
  if (mes < 1 || mes > 12 || d < 1 || d > 31) return null
  const f = new Date(a, mes - 1, d, Number(h ?? 0), Number(mi ?? 0), Number(s ?? 0))
  return Number.isNaN(f.getTime()) || f.getMonth() !== mes - 1 ? null : f
}

/**
 * Lee un CSV de cualquier bastón: en cada fila busca la celda con un chip (o DIIO) y, si hay, una celda con fecha.
 * Ignora encabezados, filas vacías y columnas que no sirven (peso, notas, etc.). Hasta 5.000 filas.
 */
export function leerCsvBaston(contenido: string, maxFilas = 5000): FilaCsv[] {
  const lineas = contenido.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/)
  const primera = lineas.find((l) => l.trim()) ?? ''
  const sep = separador(primera)
  const filas: FilaCsv[] = []
  for (let i = 0; i < lineas.length && filas.length < maxFilas; i++) {
    const celdas = lineas[i].split(sep).map((c) => c.replace(/^"|"$/g, '').trim())
    let lectura: Lectura | null = null
    for (const c of celdas) {
      // Una celda con solo una fecha u hora no es un chip
      if (leerFecha(c)) continue
      lectura = interpretarLectura(c)
      if (lectura) break
    }
    if (!lectura) continue
    const fecha = celdas.map(leerFecha).find((f) => f !== null) ?? null
    filas.push({ lectura, fecha, linea: i + 1 })
  }
  return filas
}
