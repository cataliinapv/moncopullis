import { describe, expect, it } from 'vitest'
import { mensajeErrorLogin } from './Login'

describe('mensajeErrorLogin', () => {
  it('distingue contraseña, conexión y exceso de intentos', () => {
    expect(mensajeErrorLogin(400)).toMatch(/incorrectos/)
    expect(mensajeErrorLogin(0)).toMatch(/conectar/)
    expect(mensajeErrorLogin(undefined)).toMatch(/conectar/)
    expect(mensajeErrorLogin(429)).toMatch(/Demasiados/)
    expect(mensajeErrorLogin(500)).toMatch(/unos minutos/)
  })
})
