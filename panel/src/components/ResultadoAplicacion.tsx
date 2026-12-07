import { useEffect, useState } from 'react'
import { Dialogo } from './Dialogo'
import { Esqueleto } from './Estado'
import { leerResguardo } from '../data/dosis'
import { textoResguardo } from '../lib/etiquetas'
import { formatoNumero, textoDiio } from '../lib/formato'

export interface DosisAplicada {
  id: number
  diio?: string | null
  medicamento: string
  cantidad: number
  unidad: string
}

/** Confirmación al aplicar una dosis: lote usado y hasta cuándo no se entrega leche. */
export function ResultadoAplicacion({ dosis, onCerrar }: { dosis: DosisAplicada; onCerrar: () => void }) {
  const [datos, setDatos] = useState<{ fin: string | null; lote: string | null } | null>(null)
  useEffect(() => {
    let vigente = true
    void leerResguardo(dosis.id).then((r) => vigente && setDatos(r))
    return () => {
      vigente = false
    }
  }, [dosis.id])
  const resguardo = datos ? textoResguardo(datos.fin) : null

  return (
    <Dialogo titulo="Dosis aplicada" onCerrar={onCerrar}>
      <div className="resultado-aplicacion">
        <p className="resultado-ok" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="34" height="34" focusable="false">
            <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </p>
        <p className="resultado-linea">
          {dosis.diio !== undefined && <strong>{textoDiio(dosis.diio)} · </strong>}
          {dosis.medicamento} · {formatoNumero(dosis.cantidad)} {dosis.unidad}
        </p>
        {datos === null ? (
          <Esqueleto filas={1} />
        ) : (
          <>
            {datos.lote && <p className="muted">Se descontó del lote {datos.lote}.</p>}
            {resguardo ? (
              <p role="note" className="advertencia advertencia-fuerte">{resguardo}.</p>
            ) : (
              <p className="muted">Sin resguardo de leche.</p>
            )}
          </>
        )}
      </div>
      <div className="form-acciones">
        <button type="button" className="btn btn-primario" onClick={onCerrar}>Listo</button>
      </div>
    </Dialogo>
  )
}
