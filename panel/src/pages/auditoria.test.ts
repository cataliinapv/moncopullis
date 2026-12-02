import { describe, expect, it } from 'vitest'
import { fraseAuditoria, nombreDia } from './Auditoria'

describe('historial', () => {
  it('cuenta el cambio como una frase', () => {
    expect(fraseAuditoria({ accion: 'MODIFICAR', entidad: 'dosis', usuario: { nombres: 'Ana', apellidos: 'Pérez' } }))
      .toBe('Ana Pérez modificó una dosis')
    expect(fraseAuditoria({ accion: 'DAR_DE_BAJA', entidad: 'animal', usuario: null })).toBe('El sistema dio de baja un animal')
  })
  it('usa la palabra tal cual si la acción o la entidad son nuevas', () => {
    expect(fraseAuditoria({ accion: 'RESTAURAR', entidad: 'tabla_nueva', usuario: null })).toBe('El sistema restaurar tabla nueva')
  })
  it('agrupa por Hoy, Ayer y fecha', () => {
    const ahora = new Date(2026, 11, 2, 10)
    expect(nombreDia(new Date(2026, 11, 2, 1), ahora)).toBe('Hoy')
    expect(nombreDia(new Date(2026, 11, 1, 23), ahora)).toBe('Ayer')
    expect(nombreDia(new Date(2026, 10, 28, 9), ahora)).toMatch(/^[A-ZÁÉÍÓÚ].*28.*noviembre/)
  })
})
