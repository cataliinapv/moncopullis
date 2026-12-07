import { describe, expect, it } from 'vitest'
import {
  agruparDosis, conAutores, momentoDosis, nombreCompleto, textoAplicadaPor, textoContadores, textoFechaCorta,
} from './dosis'
import { esperaReintento, tablasParaRol } from './tiempoReal'

// 7 de diciembre de 2026, 10:00 hora local
const AHORA = new Date(2026, 11, 7, 10, 0)
const en = (dias: number, h: number, m = 0) => new Date(2026, 11, 7 + dias, h, m).toISOString()

describe('momentoDosis', () => {
  it('atrasada si la hora ya pasó, aunque sea de hoy', () => {
    expect(momentoDosis(en(0, 9, 59), AHORA)).toBe('atrasada')
    expect(momentoDosis(en(-2, 18), AHORA)).toBe('atrasada')
  })
  it('hoy hasta la medianoche', () => {
    expect(momentoDosis(en(0, 10, 0), AHORA)).toBe('hoy')
    expect(momentoDosis(en(0, 23, 59), AHORA)).toBe('hoy')
  })
  it('próxima desde mañana', () => {
    expect(momentoDosis(en(1, 0, 0), AHORA)).toBe('proxima')
  })
})

describe('agruparDosis', () => {
  const lista = [
    { id: 1, fecha_programada: en(0, 15) },
    { id: 2, fecha_programada: en(1, 8) },
    { id: 3, fecha_programada: en(-1, 8) },
    { id: 4, fecha_programada: en(0, 8) },
    { id: 5, fecha_programada: en(0, 15) },
  ]
  it('atrasadas primero (la más antigua arriba), luego las de hoy; las próximas aparte', () => {
    const g = agruparDosis(lista, AHORA)
    expect(g.porAplicar.map((d) => d.id)).toEqual([3, 4, 1, 5])
    expect(g.proximas.map((d) => d.id)).toEqual([2])
    expect(g.atrasadas).toBe(2)
  })
  it('lista vacía', () => {
    expect(agruparDosis([], AHORA)).toEqual({ porAplicar: [], proximas: [], atrasadas: 0 })
  })
})

describe('textos', () => {
  it('contadores en singular y plural', () => {
    expect(textoContadores(3, 1)).toBe('3 por aplicar · 1 atrasada')
    expect(textoContadores(5, 2)).toBe('5 por aplicar · 2 atrasadas')
    expect(textoContadores(4, 0)).toBe('4 por aplicar')
  })
  it('fecha corta relativa a hoy', () => {
    expect(textoFechaCorta(en(0, 12), AHORA)).toBe('Hoy')
    expect(textoFechaCorta(en(-1, 12), AHORA)).toBe('Ayer')
    expect(textoFechaCorta(en(1, 12), AHORA)).toBe('Mañana')
    expect(textoFechaCorta(en(2, 12), AHORA)).toBe('mié 09-12')
  })
  it('nombre completo sin espacios de más', () => {
    expect(nombreCompleto({ nombres: ' Liliana ', apellidos: 'Bravo  Soto' })).toBe('Liliana Bravo Soto')
    expect(nombreCompleto({ nombres: '', apellidos: '' })).toBeNull()
    expect(nombreCompleto(null)).toBeNull()
  })
  it('aplicada por: con nombre, sin nombre y sin aplicar', () => {
    const base = { fecha_aplicada: en(0, 9, 5), origen: 'APPMOVIL', aplicado_por: 7 }
    expect(textoAplicadaPor({ ...base, autor: 'Liliana Bravo' }, AHORA)).toBe('Aplicada por Liliana Bravo · Hoy 09:05 · desde App')
    expect(textoAplicadaPor({ ...base, origen: 'TELEGRAM', autor: null }, AHORA)).toBe('Aplicada por Operario · Hoy 09:05 · desde Telegram')
    expect(textoAplicadaPor({ ...base, origen: null, autor: 'Ana' }, AHORA)).toBe('Aplicada por Ana · Hoy 09:05')
    expect(textoAplicadaPor({ ...base, fecha_aplicada: null, autor: null }, AHORA)).toBeNull()
  })
  it('une los nombres por id', () => {
    const r = conAutores([{ aplicado_por: 1 }, { aplicado_por: 2 }, { aplicado_por: null }], new Map([[1, 'Ana Pérez']]))
    expect(r.map((d) => d.autor)).toEqual(['Ana Pérez', null, null])
  })
})

describe('tiempo real', () => {
  it('cada rol se suscribe solo a lo que puede leer', () => {
    expect(tablasParaRol('OPERARIO')).toContain('alerta')
    expect(tablasParaRol('OPERARIO')).not.toContain('auditoria')
    expect(tablasParaRol('AUDITOR')).toContain('auditoria')
    expect(tablasParaRol('AUDITOR')).not.toContain('alerta')
    expect(tablasParaRol('ADMIN')).toHaveLength(7)
    expect(tablasParaRol(null)).toEqual([])
  })
  it('reintentos con espera creciente y tope de 30 s', () => {
    expect([0, 1, 2, 3, 4, 10].map(esperaReintento)).toEqual([2000, 4000, 8000, 16000, 30000, 30000])
  })
})
