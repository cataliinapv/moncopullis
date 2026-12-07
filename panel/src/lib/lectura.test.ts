import { describe, expect, it, vi } from 'vitest'
import { FiltroRepetidas, Lineas, uuidDeTexto } from '../data/lector'
import { formatoChip, interpretarLectura, leerCsvBaston, leerFecha } from './lectura'

// Mismos casos que movil/app/src/test/.../InterpretarLecturaTest.kt
const CHIP = '982000123456789'
describe('interpretarLectura', () => {
  it.each([
    ['982000123456789'],
    ['982 000123456789'],
    ['982.000123456789'],
    ['982-000123456789'],
    ['982_000123456789'],
    ['LA 982 000123456789'],
    ['EID:982000123456789\r\n'],
    ['TAG=982000123456789;'],
    ['R982000123456789'],
    ['07/12/2026 10:15:00 982 000123456789 450kg'],
    ['\u0002982000123456789\u0003'],
  ])('lee el chip en %j', (texto) => {
    expect(interpretarLectura(texto)?.chip).toBe(CHIP)
  })

  it('convierte el formato hexadecimal 3+10 a decimal', () => {
    // 3D6 = 982; 00075BCD15 = 123456789
    expect(interpretarLectura('3D6.00075BCD15')?.chip).toBe(CHIP)
    expect(interpretarLectura('3d6 00075bcd15')?.chip).toBe(CHIP)
  })

  it('reconoce un DIIO de 9 dígitos', () => {
    expect(interpretarLectura('123456789')).toEqual({ chip: null, diio: '123456789', texto: '123456789' })
    expect(interpretarLectura(' DIIO 123456789 ')?.diio).toBe('123456789')
  })

  it('rechaza lo que no es un chip ni un DIIO', () => {
    for (const t of ['', 'hola', '12345', '98200012345678', '9820001234567890', '1234567890']) {
      expect(interpretarLectura(t)).toBeNull()
    }
    // Número nacional sobre el máximo de la norma (2^38 - 1)
    expect(interpretarLectura('982 999999999999')).toBeNull()
  })

  it('formatoChip separa país y número', () => {
    expect(formatoChip(CHIP)).toBe('982 000123456789')
  })
})

describe('leerCsvBaston', () => {
  it('lee CSV de distintas marcas (separadores, encabezados, columnas extra)', () => {
    const a = 'Date,Time,EID,VID,Weight\n07/12/2026,10:15,982 000123456789,V1,450\n07/12/2026,10:16,982 000123456790,,\n'
    const b = 'EID;Fecha\r\n982000123456789;2026-12-07 10:15\r\n\r\nsin chip;2026-12-07\r\n'
    const c = '"Tag Number"\t"Session"\n"152000999002403"\t"S1"\n'
    const fa = leerCsvBaston(a)
    expect(fa.map((f) => f.lectura.chip)).toEqual([CHIP, '982000123456790'])
    expect(fa[0].fecha?.getDate()).toBe(7)
    expect(fa[0].fecha?.getMonth()).toBe(11)
    const fb = leerCsvBaston(b)
    expect(fb).toHaveLength(1)
    expect(fb[0].fecha?.getHours()).toBe(10)
    expect(leerCsvBaston(c)[0].lectura.chip).toBe('152000999002403')
  })

  it('una fecha sola no se confunde con un chip', () => {
    expect(leerCsvBaston('20261207,123456789')[0].lectura.diio).toBe('123456789')
  })
})

describe('leerFecha', () => {
  it('formatos comunes, día antes que mes', () => {
    expect(leerFecha('2026-12-07')?.getDate()).toBe(7)
    expect(leerFecha('07/12/2026 08:05')?.getHours()).toBe(8)
    expect(leerFecha('31/02/2026')).toBeNull()
    expect(leerFecha('hola')).toBeNull()
  })
})


describe('Lineas (Bluetooth o cable)', () => {
  it('arma líneas con trozos sueltos y separa por CR, LF o ETX', () => {
    const r: string[] = []
    const l = new Lineas((x) => r.push(x))
    l.agregar('982 0001234')
    l.agregar('56789\r\n982 000')
    l.agregar('123456790\u0003')
    expect(r).toEqual(['982 000123456789', '982 000123456790'])
    l.cerrar()
  })
  it('sin salto de línea entrega lo acumulado tras la pausa', () => {
    vi.useFakeTimers()
    const r: string[] = []
    const l = new Lineas((x) => r.push(x), 300)
    l.agregar('982000123456789')
    expect(r).toEqual([])
    vi.advanceTimersByTime(310)
    expect(r).toEqual(['982000123456789'])
    vi.useRealTimers()
  })
})

describe('FiltroRepetidas', () => {
  it('ignora la misma lectura dentro de 3 s', () => {
    const f = new FiltroRepetidas(3000)
    expect(f.nueva('a', 0)).toBe(true)
    expect(f.nueva('a', 1000)).toBe(false)
    expect(f.nueva('b', 1500)).toBe(true)
    expect(f.nueva('a', 1600)).toBe(true)
    expect(f.nueva('a', 5000)).toBe(true)
  })
})

describe('uuidDeTexto', () => {
  it('es estable y con formato de uuid', async () => {
    const a = await uuidDeTexto('archivo.csv|3|982000123456789')
    expect(a).toBe(await uuidDeTexto('archivo.csv|3|982000123456789'))
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(a).not.toBe(await uuidDeTexto('archivo.csv|4|982000123456789'))
  })
})
