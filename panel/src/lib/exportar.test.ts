import { describe, expect, it } from 'vitest'
import {
  accionLegible, cambioLegible, cambiosLegibles, cosaLegible, diaSiguiente, etiquetaCampo, fechaLegible, humanizarTexto,
  idsReferenciados, inicioDiaChile, nombreArchivo, origenLegible, referenciasVacias, sha256Hex, siNo, valorLegible,
} from './exportar'

function refs() {
  const r = referenciasVacias()
  r.lotes.set(20, 'L-2311')
  r.animales.set(7, '900000077')
  r.propietarios.set(3, 'Juan Soto')
  r.usuarios.set(1, 'Ana Pérez')
  return r
}

describe('palabras en vez de códigos', () => {
  it('Sí/No', () => {
    expect(siNo(true)).toBe('Sí')
    expect(siNo(false)).toBe('No')
    expect(siNo(null)).toBe('No')
  })

  it('acción, cosa y origen', () => {
    expect(accionLegible('MODIFICAR')).toBe('Modificó')
    expect(accionLegible('DAR_DE_BAJA')).toBe('Dio de baja')
    expect(cosaLegible('movimiento_inventario')).toBe('Movimiento de stock')
    expect(cosaLegible('tabla_nueva')).toBe('Tabla nueva')
    expect(origenLegible('APPMOVIL')).toBe('App')
    expect(origenLegible('SISTEMA')).toBe('Automático')
    expect(origenLegible(null)).toBe('')
  })

  it('traduce códigos dentro de un texto', () => {
    expect(humanizarTexto('Baja de 900000006: SACRIFICIO_SANITARIO')).toBe('Baja de 900000006: Sacrificio sanitario')
    expect(humanizarTexto('Ajuste de salida de 1 en lote X (CONTEO)')).toBe('Ajuste de salida de 1 en lote X (Conteo físico)')
    expect(humanizarTexto('Tratamiento para DIIO 9')).toBe('Tratamiento para DIIO 9')
    expect(humanizarTexto('Exportación de auditoria_detalle (6 filas, CSV)')).toBe('Exportación de Detalle del historial (6 filas, CSV)')
  })

  it('nombre de campo', () => {
    expect(etiquetaCampo('lote_id')).toBe('Lote')
    expect(etiquetaCampo('motivo_baja')).toBe('Motivo de baja')
    expect(etiquetaCampo('otro_campo_id')).toBe('Otro campo')
  })
})

describe('cambios de auditoría sin ids', () => {
  it('estado y lote como en el pedido del cliente', () => {
    const r = refs()
    expect(cambioLegible({ campo: 'estado', valor_anterior: 'PROGRAMADA', valor_nuevo: 'APLICADA' }, r))
      .toBe('Estado: Programada → Aplicada')
    expect(cambioLegible({ campo: 'lote_id', valor_anterior: null, valor_nuevo: '20' }, r)).toBe('Lote: L-2311')
  })

  it('true/false, fechas, enumeraciones y referencias', () => {
    const r = refs()
    expect(cambiosLegibles([
      { campo: 'activo', valor_anterior: 'false', valor_nuevo: 'true' },
      { campo: 'fecha_baja', valor_anterior: null, valor_nuevo: '2026-11-15' },
      { campo: 'motivo_baja', valor_anterior: null, valor_nuevo: 'SACRIFICIO_SANITARIO' },
      { campo: 'madre_id', valor_anterior: null, valor_nuevo: '7' },
      { campo: 'propietario_id', valor_anterior: '3', valor_nuevo: null },
      { campo: 'rol', valor_anterior: 'OPERARIO', valor_nuevo: 'ADMIN' },
      { campo: 'estado', valor_anterior: 'ABIERTA', valor_nuevo: 'RESUELTA' },
    ], r)).toEqual([
      'Activo: No → Sí',
      'Fecha de baja: 15-11-2026',
      'Motivo de baja: Sacrificio sanitario',
      'Madre: 900000077',
      'Propietario: Juan Soto → sin dato',
      'Rol: Operario → Administrador',
      'Estado: Abierta → Resuelta',
    ])
  })

  it('nunca muestra un id: ni de Telegram, ni de referencias desconocidas', () => {
    const r = refs()
    expect(cambioLegible({ campo: 'telegram_user_id', valor_anterior: null, valor_nuevo: '9249734193' }, r))
      .toBe('Telegram: Sin vincular → Vinculado')
    const desconocido = cambioLegible({ campo: 'lote_id', valor_anterior: '5', valor_nuevo: '999' }, r)
    expect(desconocido).toBe('Lote: cambió')
    expect(cambioLegible({ campo: 'proveedor_id', valor_anterior: null, valor_nuevo: '4' }, r)).toBe('Proveedor: cambió')
    expect(valorLegible('uuid', 'a3f0c2e4-1111-2222-3333-444455556666', r)).toBeNull()
  })

  it('reúne los ids a traducir por tabla', () => {
    expect(idsReferenciados([
      { campo: 'lote_id', valor_anterior: '1', valor_nuevo: '2' },
      { campo: 'madre_id', valor_anterior: null, valor_nuevo: '7' },
      { campo: 'estado', valor_anterior: 'A', valor_nuevo: 'B' },
    ])).toMatchObject({ lotes: [1, 2], animales: [7], propietarios: [] })
  })
})

describe('fechas en hora de Chile', () => {
  it('dd-mm-aaaa hh:mm', () => {
    // 15:30 UTC en diciembre = 12:30 en Chile (horario de verano, UTC-3)
    expect(fechaLegible('2026-12-07T15:30:00Z')).toBe('07-12-2026 12:30')
    // 15:30 UTC en julio = 11:30 en Chile (UTC-4)
    expect(fechaLegible('2026-07-07T15:30:00+00:00')).toBe('07-07-2026 11:30')
    expect(fechaLegible('2026-11-15')).toBe('15-11-2026')
    expect(fechaLegible(null)).toBe('')
  })

  it('inicio del día en Chile para filtrar', () => {
    expect(inicioDiaChile('2026-12-07')).toBe('2026-12-07T03:00:00.000Z')
    expect(inicioDiaChile('2026-07-07')).toBe('2026-07-07T04:00:00.000Z')
    expect(diaSiguiente('2026-12-31')).toBe('2027-01-01')
  })
})

describe('archivo', () => {
  it('arma el nombre con el módulo y sello de fecha de Chile', () => {
    expect(nombreArchivo('Tratamientos y dosis', new Date('2026-10-05T11:07:00Z'))).toBe('moncopulli-tratamientos-y-dosis-20261005-0807.xlsx')
    expect(nombreArchivo('Movimientos de stock', new Date('2026-10-05T11:07:00Z'))).toMatch(/^moncopulli-movimientos-de-stock-/)
  })

  it('calcula SHA-256 conocido de texto y de bytes', async () => {
    const abc = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    expect(await sha256Hex('abc')).toBe(abc)
    expect(await sha256Hex(new Uint8Array([97, 98, 99]))).toBe(abc)
  })
})
