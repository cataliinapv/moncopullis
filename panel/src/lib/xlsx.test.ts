import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { anchoColumna, escaparXml, generarXlsx, letraColumna, MAX_TEXTO_CELDA, nombreHoja, textoCelda } from './xlsx'

const hoja = {
  nombre: 'Tratamientos y dosis',
  columnas: [
    { titulo: 'Fecha', tipo: 'fechaHora' as const },
    { titulo: 'Animal', tipo: 'texto' as const },
    { titulo: 'Cantidad', tipo: 'numero' as const },
    { titulo: 'Vencimiento', tipo: 'fecha' as const },
    { titulo: 'Hora', tipo: 'hora' as const },
  ],
  filas: [
    ['2026-12-07T15:30:00Z', '900000077', 5.5, '2027-01-31', '2026-12-07T15:30:00Z'],
    [null, '=HYPERLINK("http://malo")', -2, '', null],
    [null, 'A & B <c>', 0, null, null],
  ],
}

function abrir(bytes: Uint8Array): Record<string, string> {
  const archivos = unzipSync(bytes)
  return Object.fromEntries(Object.entries(archivos).map(([k, v]) => [k, strFromU8(v)]))
}

describe('generarXlsx', () => {
  const xml = abrir(generarXlsx(hoja))
  const hojaXml = xml['xl/worksheets/sheet1.xml']

  it('es un zip con la estructura mínima de Excel', () => {
    expect(Object.keys(xml).sort()).toEqual([
      '[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml',
    ])
    expect(xml['[Content_Types].xml']).toContain('spreadsheetml.sheet.main+xml')
    expect(xml['_rels/.rels']).toContain('Target="xl/workbook.xml"')
  })

  it('la hoja se llama como el módulo', () => {
    expect(xml['xl/workbook.xml']).toContain('<sheet name="Tratamientos y dosis" sheetId="1" r:id="rId1"/>')
  })

  it('encabezado en negrita con fondo, fijo y con filtro', () => {
    expect(hojaXml).toContain('<c r="A1" s="1" t="inlineStr"><is><t xml:space="preserve">Fecha</t></is></c>')
    expect(xml['xl/styles.xml']).toMatch(/<font><b\/>/)
    expect(xml['xl/styles.xml']).toContain('patternType="solid"')
    expect(hojaXml).toContain('state="frozen"')
    expect(hojaXml).toContain('<autoFilter ref="A1:E4"/>')
    expect(hojaXml).toContain('<dimension ref="A1:E4"/>')
  })

  it('fechas como fecha de Excel en hora de Chile, números como número', () => {
    // 07-12-2026 12:30 en Chile = serie 46363 + 12.5/24
    const serie = 46363 + 12.5 / 24
    expect(hojaXml).toContain(`<c r="A2" s="2"><v>${serie}</v></c>`)
    expect(hojaXml).toContain('<c r="C2"><v>5.5</v></c>')
    expect(hojaXml).toContain('<c r="C3"><v>-2</v></c>')
    expect(hojaXml).toContain('<c r="D2" s="3"><v>46418</v></c>')
    expect(hojaXml).toContain(`<c r="E2" s="4"><v>${12.5 / 24}</v></c>`)
    expect(hojaXml).toContain('<c r="B2" t="inlineStr"><is><t xml:space="preserve">900000077</t></is></c>')
  })

  it('el texto que parece fórmula queda como texto (inlineStr, sin apóstrofo); escapa XML; las celdas vacías no se escriben', () => {
    expect(hojaXml).toContain('t="inlineStr"><is><t xml:space="preserve">=HYPERLINK(&quot;http://malo&quot;)</t>')
    expect(hojaXml).not.toContain('<f>')
    expect(hojaXml).toContain('A &amp; B &lt;c&gt;')
    expect(hojaXml).not.toContain('r="A3"')
    expect(hojaXml).not.toContain('r="D3"')
  })

  it('ancho de columna ajustado al contenido', () => {
    expect(hojaXml).toMatch(/<col min="1" max="1" width="18" customWidth="1"\/>/)
    expect(anchoColumna({ titulo: 'x', tipo: 'texto' }, [['a'.repeat(200)]], 0)).toBe(60)
    expect(anchoColumna({ titulo: 'x', tipo: 'texto' }, [['a']], 0)).toBe(8)
  })

  it('genera una hoja vacía válida', () => {
    const vacio = abrir(generarXlsx({ nombre: 'Historial', columnas: [{ titulo: 'Fecha', tipo: 'fecha' }], filas: [] }))
    expect(vacio['xl/worksheets/sheet1.xml']).toContain('<autoFilter ref="A1:A1"/>')
  })
})

describe('utilidades', () => {
  it('letras de columna', () => {
    expect(letraColumna(0)).toBe('A')
    expect(letraColumna(25)).toBe('Z')
    expect(letraColumna(26)).toBe('AA')
    expect(letraColumna(27)).toBe('AB')
  })

  it('nombre de hoja válido', () => {
    expect(nombreHoja('Inventario [medicamentos/lotes]')).toBe('Inventario medicamentos lotes')
    expect(nombreHoja('a'.repeat(40))).toHaveLength(31)
    expect(nombreHoja('')).toBe('Hoja1')
  })

  it('quita caracteres de control', () => {
    expect(escaparXml('a\u0001b')).toBe('ab')
  })

  it('texto de celda para la vista previa', () => {
    expect(textoCelda('2026-12-07T15:30:00Z', 'fechaHora')).toBe('07-12-2026 12:30')
    expect(textoCelda('2027-01-31', 'fecha')).toBe('31-01-2027')
    expect(textoCelda(5.5, 'numero')).toBe('5,5')
    expect(textoCelda(null, 'texto')).toBe('')
  })
})

describe('textos muy largos', () => {
  it('corta las celdas sobre el máximo de Excel (32.767) con "…"', () => {
    const largo = 'a'.repeat(40_000)
    const hoja = abrir(generarXlsx({ nombre: 'H', columnas: [{ titulo: 'Cambios', tipo: 'texto' }], filas: [[largo]] }))['xl/worksheets/sheet1.xml']
    const texto = /<c r="A2" t="inlineStr"><is><t xml:space="preserve">([^<]*)<\/t>/.exec(hoja)?.[1] ?? ''
    expect(texto.length).toBe(MAX_TEXTO_CELDA + 1)
    expect(texto.endsWith('…')).toBe(true)
    expect(texto.length).toBeLessThanOrEqual(32_767)
  })
})
