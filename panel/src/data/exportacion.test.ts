import { describe, expect, it } from 'vitest'
import { referenciasVacias } from '../lib/exportar'
import type { Celda } from '../lib/xlsx'
import {
  COLUMNAS_ALERTAS, COLUMNAS_ANIMALES, COLUMNAS_HISTORIAL, COLUMNAS_INVENTARIO, COLUMNAS_MOVIMIENTOS,
  COLUMNAS_TRATAMIENTOS, COLUMNAS_USUARIOS, filasAlertas, filasAnimales, filasHistorial, filasInventario,
  filasMovimientos, filasTratamientos, filasUsuarios, modulosPara, textoFiltros, textoMovimiento,
} from './exportacion'

function refs() {
  const r = referenciasVacias()
  r.usuarios.set(1, 'Ana Pérez')
  r.usuarios.set(2, 'Omar Soto')
  r.lotes.set(20, 'L-2311')
  r.animales.set(7, '900000077')
  r.propietarios.set(3, 'Agrícola Moncopulli')
  r.medicamentos.set(4, 'Penicilina')
  return r
}

/** Ninguna celda puede mostrar true/false, códigos de enumeración ni ids técnicos. */
function revisarLimpio(filas: Celda[][]) {
  for (const f of filas) {
    for (const c of f) {
      if (typeof c !== 'string') continue
      expect(c).not.toMatch(/^(true|false)$/)
      expect(c).not.toMatch(/\b(PROGRAMADA|APLICADA|WEBAPP|APPMOVIL|SALIDA_DOSIS|SACRIFICIO_SANITARIO|ADMIN|ABIERTA)\b/)
      expect(c).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/)
    }
  }
}

function sinColumnasTecnicas(titulos: string[]) {
  for (const t of titulos) expect(t).not.toMatch(/\bid\b|_id|uuid|hash|sha|^[a-z_]+$/)
}

describe('columnas', () => {
  it('ningún módulo tiene columnas id/uuid/hash ni nombres de base de datos', () => {
    for (const cols of [COLUMNAS_TRATAMIENTOS, COLUMNAS_INVENTARIO, COLUMNAS_MOVIMIENTOS, COLUMNAS_ANIMALES,
      COLUMNAS_HISTORIAL, COLUMNAS_ALERTAS, COLUMNAS_USUARIOS]) {
      sinColumnasTecnicas(cols.map((c) => c.titulo))
    }
  })

  it('el auditor no exporta alertas ni usuarios; el operario no exporta', () => {
    expect(modulosPara('AUDITOR').map((m) => m.clave)).toEqual(['tratamientos', 'inventario', 'movimientos', 'animales', 'historial'])
    expect(modulosPara('ADMIN').map((m) => m.clave)).toContain('usuarios')
    expect(modulosPara('OPERARIO')).toEqual([])
  })
})

describe('tratamientos y dosis', () => {
  it('humaniza estado, origen, lote y personas', () => {
    const filas = filasTratamientos([{
      id: 9, cantidad: 10, estado: 'APLICADA', fecha_programada: '2026-12-01T12:00:00Z', fecha_aplicada: '2026-12-01T13:00:00Z',
      aplicado_por: 2, origen: 'APPMOVIL', fin_resguardo_leche: '2026-12-04T13:00:00Z', motivo_estado: null, lote_id: 20,
      medicamento: { nombre_comercial: 'Penicilina', unidad_base: 'ML' },
      tratamiento: { fecha_creacion: '2026-12-01T11:00:00Z', motivo: 'Mastitis', creado_por: 1, fecha_anulacion: null, animal: { diio: '900000077' } },
    }], refs())
    expect(filas).toEqual([[
      '2026-12-01T11:00:00Z', '900000077', 'Mastitis', 'Penicilina', 10, 'ML', '2026-12-01T12:00:00Z', 'Aplicada',
      '2026-12-01T13:00:00Z', 'L-2311', 'Ana Pérez', 'Omar Soto', 'App', '', '2026-12-04T13:00:00Z',
    ]])
    expect(filas[0]).toHaveLength(COLUMNAS_TRATAMIENTOS.length)
    revisarLimpio(filas)
  })

  it('dosis programada sin lote ni aplicador y animal sin DIIO', () => {
    const [f] = filasTratamientos([{
      id: 1, cantidad: 2, estado: 'PROGRAMADA', fecha_programada: null, fecha_aplicada: null, aplicado_por: null, origen: null,
      fin_resguardo_leche: null, motivo_estado: null, lote_id: null, medicamento: null,
      tratamiento: { fecha_creacion: '2026-12-01T11:00:00Z', motivo: null, creado_por: null, fecha_anulacion: null, animal: { diio: null } },
    }], refs())
    expect(f[1]).toBe('Sin DIIO')
    expect(f[7]).toBe('Programada')
    expect(f[9]).toBe('')
    expect(f[11]).toBe('')
  })
})

describe('inventario', () => {
  it('una fila por lote activo, Bajo mínimo/OK', () => {
    const filas = filasInventario([
      {
        nombre_comercial: 'Penicilina', principio_activo: 'Bencilpenicilina', unidad_base: 'ML', stock_actual: 5, stock_minimo: 10,
        lote: [
          { numero_lote: 'L-2', fecha_vencimiento: '2027-03-01', stock_lote: 3, activo: true },
          { numero_lote: 'L-1', fecha_vencimiento: '2027-01-01', stock_lote: 2, activo: true },
          { numero_lote: 'L-0', fecha_vencimiento: '2026-01-01', stock_lote: 0, activo: false },
        ],
      },
      { nombre_comercial: 'Vitamina', principio_activo: null, unidad_base: 'G', stock_actual: 50, stock_minimo: 10, lote: [] },
    ])
    expect(filas).toEqual([
      ['Penicilina', 'Bencilpenicilina', 'ML', 5, 10, 'Bajo mínimo', 'L-1', '2027-01-01', 2],
      ['Penicilina', 'Bencilpenicilina', 'ML', 5, 10, 'Bajo mínimo', 'L-2', '2027-03-01', 3],
      ['Vitamina', '', 'G', 50, 10, 'OK', 'Sin lotes', null, null],
    ])
  })
})

describe('movimientos', () => {
  it('tipo y motivo en palabras, cantidad con signo, usuario por nombre', () => {
    expect(textoMovimiento('SALIDA_AJUSTE', 'VENCIDO')).toBe('Ajuste de salida (vencido)')
    const filas = filasMovimientos([
      { fecha_evento: '2026-12-02T10:00:00Z', tipo: 'SALIDA_DOSIS', cantidad: 4, motivo: null, observaciones: null, usuario_id: 2, origen: 'TELEGRAM', lote_id: 20, medicamento_id: 4 },
      { fecha_evento: '2026-12-01T10:00:00Z', tipo: 'ENTRADA', cantidad: 50, motivo: null, observaciones: '=1+1', usuario_id: 1, origen: 'WEBAPP', lote_id: 20, medicamento_id: 4 },
    ], refs())
    expect(filas).toEqual([
      ['2026-12-01T10:00:00Z', 'Penicilina', 'L-2311', 'Entrada', 50, 'Ana Pérez', 'Panel', '=1+1'],
      ['2026-12-02T10:00:00Z', 'Penicilina', 'L-2311', 'Dosis aplicada', -4, 'Omar Soto', 'Telegram', ''],
    ])
    revisarLimpio(filas)
  })
})

describe('animales', () => {
  it('chip, sexo y padre (0024)', () => {
    const r = refs()
    const filas = filasAnimales([
      { id: 9, diio: '900000099', categoria: 'TERNERO', estado_productivo: null, propietario_id: null, fecha_nacimiento: null, madre_id: 7,
        fecha_baja: null, motivo_baja: null, origen_ingreso: null, observaciones: null, chip: '982000123456789', sexo: 'MACHO',
        padre_id: null, padre_externo: 'Pajuela Holstein 123' },
    ], r)
    expect(filas[0].slice(0, 4)).toEqual(['900000099', '982 000123456789', 'Ternero', 'Macho'])
    expect(filas[0][8]).toBe('Pajuela Holstein 123')
  })

  it('activo Sí/No, madre por DIIO, propietario por nombre, baja legible', () => {
    const r = refs()
    const filas = filasAnimales([
      { id: 7, diio: '900000077', categoria: 'VACA', estado_productivo: 'LACTANCIA', propietario_id: 3, fecha_nacimiento: '2020-05-01', madre_id: null, fecha_baja: null, motivo_baja: null, origen_ingreso: 'COMPRA', observaciones: null },
      { id: 8, diio: null, categoria: 'TERNERO', estado_productivo: null, propietario_id: 3, fecha_nacimiento: null, madre_id: 7, fecha_baja: '2026-11-15', motivo_baja: 'SACRIFICIO_SANITARIO', origen_ingreso: null, observaciones: null },
    ], r)
    expect(filas).toEqual([
      ['900000077', '', 'Vaca', '', 'Lactancia', 'Agrícola Moncopulli', '2020-05-01', '', '', 'Compra', 'Sí', null, '', ''],
      ['Sin DIIO', '', 'Ternero', '', '', 'Agrícola Moncopulli', null, '900000077', '', '', 'No', '2026-11-15', 'Sacrificio sanitario', ''],
    ])
    revisarLimpio(filas)
  })
})

describe('historial', () => {
  it('quién, acción, qué, desde dónde y cambios sin ids', () => {
    const filas = filasHistorial([
      {
        id: 50, fecha: '2026-12-07T15:30:00Z', usuario_id: 2, accion: 'MODIFICAR', entidad: 'dosis', origen: 'APPMOVIL',
        descripcion: 'Dosis aplicada con lote L-2311',
        auditoria_detalle: [
          { campo: 'estado', valor_anterior: 'PROGRAMADA', valor_nuevo: 'APLICADA' },
          { campo: 'lote_id', valor_anterior: null, valor_nuevo: '20' },
        ],
      },
      {
        id: 49, fecha: '2026-12-06T10:00:00Z', usuario_id: null, accion: 'DAR_DE_BAJA', entidad: 'animal', origen: 'SISTEMA',
        descripcion: 'Baja de 900000006: SACRIFICIO_SANITARIO', auditoria_detalle: [],
      },
    ], refs())
    expect(filas).toEqual([
      ['2026-12-06T10:00:00Z', '2026-12-06T10:00:00Z', 'El sistema', 'Dio de baja', 'Animal', 'Automático', 'Baja de 900000006: Sacrificio sanitario', ''],
      ['2026-12-07T15:30:00Z', '2026-12-07T15:30:00Z', 'Omar Soto', 'Modificó', 'Dosis', 'App', 'Dosis aplicada con lote L-2311',
        'Estado: Programada → Aplicada\nLote: L-2311'],
    ])
    revisarLimpio(filas)
  })
})

describe('alertas y usuarios', () => {
  it('alertas legibles', () => {
    const filas = filasAlertas([{
      id: 1, tipo: 'STOCK_BAJO', estado: 'RESUELTA', fecha_creacion: '2026-12-01T10:00:00Z', fecha_resolucion: '2026-12-02T10:00:00Z',
      comentario: 'Repuesto', resuelta_por: 1, medicamento: { nombre_comercial: 'Penicilina' }, lote: null, dosis: null,
    }], refs())
    expect(filas).toEqual([['2026-12-01T10:00:00Z', 'Stock bajo', 'Penicilina', 'Resuelta', '2026-12-02T10:00:00Z', 'Ana Pérez', 'Repuesto']])
  })

  it('usuarios: rol legible, Sí/No y Telegram sin número', () => {
    const filas = filasUsuarios([
      { nombres: 'Ana', apellidos: 'Pérez', email: 'ana@x.cl', rol: 'ADMIN', activo: true, telegram_user_id: 9249734193, ultimo_acceso: null },
      { nombres: 'Omar', apellidos: 'Soto', email: 'omar@x.cl', rol: 'OPERARIO', activo: false, telegram_user_id: null, ultimo_acceso: null },
    ])
    expect(filas).toEqual([
      ['Ana Pérez', 'ana@x.cl', 'Administrador', 'Sí', 'Vinculado', null],
      ['Omar Soto', 'omar@x.cl', 'Operario', 'No', 'No vinculado', null],
    ])
    expect(JSON.stringify(filas)).not.toContain('9249734193')
  })

  it('texto de filtros para el registro', () => {
    expect(textoFiltros({ usuarioId: 1, desde: '2026-11-01', hasta: '2026-11-30' }, 'Ana Pérez'))
      .toBe('Persona: Ana Pérez; desde 01-11-2026; hasta 30-11-2026')
    expect(textoFiltros({ usuarioId: null, desde: null, hasta: null }, null)).toBe('')
  })
})
