import { useId, useState } from 'react'
import { CampoArea } from '../components/Campos'
import { FormularioDialogo } from '../components/FormularioDialogo'
import { ejecutar } from '../data/ejecutar'
import type { PropsForm } from './base'

interface Props extends PropsForm {
  tratamientoId: number
  /** Cantidad de dosis ya aplicadas: si hay, se pregunta si el remedio se puso de verdad. */
  aplicadas: number
}

type SeAplico = 'no' | 'si' | ''

/**
 * Anular tratamiento (0023). Con dosis aplicadas hay dos casos:
 * - «No se aplicó»: registro equivocado; las dosis vuelven al stock y se quita el resguardo de leche.
 * - «Sí se aplicó»: el registro tiene un error, pero el remedio se puso; no vuelve stock y el resguardo sigue.
 */
export function FormAnular({ tratamientoId, aplicadas, onCerrar, alExito }: Props) {
  const [motivo, setMotivo] = useState('')
  const [seAplico, setSeAplico] = useState<SeAplico>(aplicadas > 0 ? '' : 'no')
  const nombre = useId()

  function validar(): string | null {
    if (aplicadas > 0 && !seAplico) return 'Indica si el medicamento se le puso al animal.'
    return motivo.trim() ? null : 'Escribe el motivo de la anulación.'
  }

  return (
    <FormularioDialogo
      titulo="Anular tratamiento"
      textoEnviar="Anular tratamiento"
      exito="Tratamiento anulado."
      peligro
      validar={validar}
      enviar={() => ejecutar('fn_anular_tratamiento', { p_id: tratamientoId, p_motivo: motivo.trim(), p_se_aplico: seAplico === 'si' })}
      alExito={alExito}
      onCerrar={onCerrar}
    >
      {aplicadas > 0 ? (
        <fieldset className="opciones-anular">
          <legend>
            Este tratamiento tiene {aplicadas === 1 ? '1 dosis aplicada' : `${aplicadas} dosis aplicadas`}. ¿Se le puso el medicamento al animal?
          </legend>
          <div className="casilla">
            <input id={`${nombre}-no`} type="radio" name={nombre} checked={seAplico === 'no'} onChange={() => setSeAplico('no')} />
            <label htmlFor={`${nombre}-no`}>
              <strong>No, fue un registro equivocado.</strong> Las dosis vuelven al stock y se quita el resguardo de leche.
            </label>
          </div>
          <div className="casilla">
            <input id={`${nombre}-si`} type="radio" name={nombre} checked={seAplico === 'si'} onChange={() => setSeAplico('si')} />
            <label htmlFor={`${nombre}-si`}>
              <strong>Sí, se aplicó, pero el registro tiene un error.</strong> El stock no vuelve y el resguardo de leche sigue vigente.
            </label>
          </div>
        </fieldset>
      ) : (
        <p className="advertencia">Las dosis pendientes quedan anuladas. No se puede deshacer.</p>
      )}
      <CampoArea etiqueta="Motivo de la anulación" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} />
    </FormularioDialogo>
  )
}
