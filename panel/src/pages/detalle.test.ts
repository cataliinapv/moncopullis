import { describe, expect, it } from 'vitest'
import type { Dosis } from '../data/tipos'
import { resguardoVigente } from './DetalleTratamiento'

const ahora = new Date('2026-12-07T13:00:00Z')
const dosis = (estado: string, fin: string | null) => ({ estado, fin_resguardo_leche: fin }) as unknown as Dosis

describe('resguardoVigente', () => {
  it('cuenta solo las dosis aplicadas', () => {
    expect(resguardoVigente([dosis('ANULADA', '2026-12-10T13:00:00Z')], ahora)).toBeNull()
    expect(resguardoVigente([dosis('APLICADA', '2026-12-10T13:00:00Z'), dosis('ANULADA', '2026-12-20T13:00:00Z')], ahora))
      .toMatch(/No entregar leche hasta 10/)
  })
})
