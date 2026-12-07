import { strToU8, zipSync } from 'fflate'

/**
 * Libro de Excel (.xlsx) mínimo generado en el navegador: una hoja con encabezado en negrita
 * y fondo, primera fila fija con filtro, anchos ajustados al contenido y celdas con su tipo
 * (texto, número, fecha, fecha y hora, hora). Las fechas se escriben en hora de Chile.
 * El texto va como inlineStr: Excel nunca lo evalúa como fórmula, así que no se antepone apóstrofo.
 */

export type TipoColumna = 'texto' | 'numero' | 'fecha' | 'fechaHora' | 'hora'

export interface ColumnaXlsx {
  titulo: string
  tipo: TipoColumna
}

/**
 * Valor de una celda. En columnas de fecha: 'AAAA-MM-DD' (fecha sin hora), una marca de tiempo ISO o Date.
 * null, undefined o '' dejan la celda vacía.
 */
export type Celda = string | number | Date | null | undefined

export interface HojaXlsx {
  nombre: string
  columnas: ColumnaXlsx[]
  filas: Celda[][]
}

export const ZONA_CHILE = 'America/Santiago'

const partesFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONA_CHILE, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

export interface PartesFecha { anio: number; mes: number; dia: number; hora: number; minuto: number; segundo: number }

/** Fecha y hora "de reloj" en Chile para un instante. */
export function partesChile(d: Date): PartesFecha {
  const p: Record<string, number> = {}
  for (const x of partesFmt.formatToParts(d)) if (x.type !== 'literal') p[x.type] = Number(x.value)
  return { anio: p.year, mes: p.month, dia: p.day, hora: p.hour % 24, minuto: p.minute, segundo: p.second }
}

const FECHA_SOLA = /^(\d{4})-(\d{2})-(\d{2})$/

/** Interpreta el valor de una celda de fecha; null si no es una fecha válida. */
export function partesDeValor(valor: Celda): PartesFecha | null {
  if (valor === null || valor === undefined || valor === '') return null
  if (typeof valor === 'string') {
    const m = FECHA_SOLA.exec(valor)
    if (m) return { anio: Number(m[1]), mes: Number(m[2]), dia: Number(m[3]), hora: 0, minuto: 0, segundo: 0 }
  }
  const d = valor instanceof Date ? valor : new Date(valor)
  return Number.isNaN(d.getTime()) ? null : partesChile(d)
}

const dos = (n: number): string => String(n).padStart(2, '0')

/** Texto de una celda tal como se ve en Excel (para la vista previa y el ancho de columna). */
export function textoCelda(valor: Celda, tipo: TipoColumna): string {
  if (valor === null || valor === undefined) return ''
  if (tipo === 'fecha' || tipo === 'fechaHora' || tipo === 'hora') {
    const p = partesDeValor(valor)
    if (!p) return typeof valor === 'string' ? valor : ''
    const f = `${dos(p.dia)}-${dos(p.mes)}-${p.anio}`
    const h = `${dos(p.hora)}:${dos(p.minuto)}`
    return tipo === 'fecha' ? f : tipo === 'hora' ? h : `${f} ${h}`
  }
  if (typeof valor === 'number') return Number.isFinite(valor) ? String(valor).replace('.', ',') : ''
  return String(valor)
}

/** Número de serie de Excel (días desde 1899-12-30) para una fecha de reloj. */
function serialExcel(p: PartesFecha, tipo: TipoColumna): number {
  const dias = Date.UTC(p.anio, p.mes - 1, p.dia) / 86_400_000 + 25_569
  const fraccion = (p.hora * 3600 + p.minuto * 60 + (tipo === 'fecha' ? 0 : p.segundo)) / 86_400
  if (tipo === 'fecha') return dias
  if (tipo === 'hora') return fraccion
  return dias + fraccion
}

/** Letra de columna de Excel: 0 → A, 25 → Z, 26 → AA. */
export function letraColumna(i: number): string {
  let n = i + 1
  let s = ''
  while (n > 0) {
    const r = (n - 1) % 26
    s = String.fromCharCode(65 + r) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

/** Escapa texto para XML y quita caracteres de control que Excel no acepta. */
export function escaparXml(texto: string): string {
  return texto
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** Nombre de hoja válido: sin : \ / ? * [ ] y de 31 caracteres como máximo. */
export function nombreHoja(nombre: string): string {
  const limpio = nombre.replace(/[:\\/?*[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31).trim()
  return limpio || 'Hoja1'
}

// Índices de estilo (cellXfs de styles.xml)
const ESTILO_ENCABEZADO = 1
const ESTILO: Record<TipoColumna, number> = { texto: 0, numero: 0, fecha: 3, fechaHora: 2, hora: 4 }

const ESTILOS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="dd\\-mm\\-yyyy\\ hh:mm"/><numFmt numFmtId="165" formatCode="dd\\-mm\\-yyyy"/><numFmt numFmtId="166" formatCode="hh:mm"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><color rgb="FF1F3D2B"/><name val="Calibri"/><family val="2"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCEBDF"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FF7FA88B"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="5">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`

const TIPOS_CONTENIDO = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`

const RELS_RAIZ = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`

const RELS_LIBRO = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`

/** Excel no acepta más de 32.767 caracteres por celda (pide "reparar" el archivo): se corta con "…". */
export const MAX_TEXTO_CELDA = 32_000
const recortarTexto = (t: string): string => (t.length > MAX_TEXTO_CELDA ? `${t.slice(0, MAX_TEXTO_CELDA)}…` : t)

function celdaXml(ref: string, valor: Celda, tipo: TipoColumna): string {
  if (valor === null || valor === undefined || valor === '') return ''
  if (tipo === 'fecha' || tipo === 'fechaHora' || tipo === 'hora') {
    const p = partesDeValor(valor)
    if (p) return `<c r="${ref}" s="${ESTILO[tipo]}"><v>${serialExcel(p, tipo)}</v></c>`
  }
  if (typeof valor === 'number' && Number.isFinite(valor)) return `<c r="${ref}"><v>${valor}</v></c>`
  const texto = escaparXml(recortarTexto(valor instanceof Date ? textoCelda(valor, 'fechaHora') : String(valor)))
  return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${texto}</t></is></c>`
}

/** Ancho de columna (en caracteres) según el texto más largo, entre 8 y 60. */
export function anchoColumna(col: ColumnaXlsx, filas: Celda[][], i: number): number {
  let max = col.titulo.length
  for (const f of filas) {
    for (const linea of textoCelda(f[i], col.tipo).split('\n')) max = Math.max(max, linea.length)
    if (max >= 60) break
  }
  return Math.min(60, Math.max(8, max + 2))
}

function hojaXml(hoja: HojaXlsx): string {
  const { columnas, filas } = hoja
  const ultima = letraColumna(Math.max(columnas.length, 1) - 1)
  const cols = columnas
    .map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${anchoColumna(c, filas, i)}" customWidth="1"/>`)
    .join('')
  const encabezado = `<row r="1">${columnas
    .map((c, i) => `<c r="${letraColumna(i)}1" s="${ESTILO_ENCABEZADO}" t="inlineStr"><is><t xml:space="preserve">${escaparXml(c.titulo)}</t></is></c>`)
    .join('')}</row>`
  const cuerpo = filas
    .map((f, j) => {
      const r = j + 2
      return `<row r="${r}">${columnas.map((c, i) => celdaXml(`${letraColumna(i)}${r}`, f[i], c.tipo)).join('')}</row>`
    })
    .join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<dimension ref="A1:${ultima}${filas.length + 1}"/>
<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
${cols ? `<cols>${cols}</cols>` : ''}
<sheetData>${encabezado}${cuerpo}</sheetData>
${columnas.length > 0 ? `<autoFilter ref="A1:${ultima}${filas.length + 1}"/>` : ''}
</worksheet>`
}

function libroXml(hoja: HojaXlsx, nombre: string): string {
  const ultima = letraColumna(Math.max(hoja.columnas.length, 1) - 1)
  const ref = `'${nombre.replace(/'/g, "''")}'!$A$1:$${ultima}$${hoja.filas.length + 1}`
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<bookViews><workbookView/></bookViews>
<sheets><sheet name="${escaparXml(nombre)}" sheetId="1" r:id="rId1"/></sheets>
${hoja.columnas.length > 0 ? `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">${escaparXml(ref)}</definedName></definedNames>` : ''}
</workbook>`
}

/** Genera el archivo .xlsx (bytes) con una hoja. */
export function generarXlsx(hoja: HojaXlsx): Uint8Array {
  const nombre = nombreHoja(hoja.nombre)
  return zipSync(
    {
      '[Content_Types].xml': strToU8(TIPOS_CONTENIDO),
      '_rels/.rels': strToU8(RELS_RAIZ),
      'xl/workbook.xml': strToU8(libroXml(hoja, nombre)),
      'xl/_rels/workbook.xml.rels': strToU8(RELS_LIBRO),
      'xl/styles.xml': strToU8(ESTILOS_XML),
      'xl/worksheets/sheet1.xml': strToU8(hojaXml(hoja)),
    },
    { level: 6 },
  )
}

export const TIPO_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
