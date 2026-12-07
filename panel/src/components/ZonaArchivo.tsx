import { useId, useState, type DragEvent } from 'react'

interface Props {
  titulo: string
  ayuda: string
  /** Tipos aceptados, como en <input accept>. */
  aceptar: string
  /** Nombre del archivo ya elegido, para mostrarlo. */
  elegido?: string
  deshabilitado?: boolean
  alElegir: (archivo: File) => void
}

/**
 * Recuadro para soltar un archivo arrastrándolo (computador) o tocarlo para elegirlo (teléfono).
 * Apenas se suelta o se elige, se procesa: no hay que apretar otro botón.
 */
export function ZonaArchivo({ titulo, ayuda, aceptar, elegido, deshabilitado, alElegir }: Props) {
  const id = useId()
  const [encima, setEncima] = useState(false)

  function soltar(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault()
    setEncima(false)
    const archivo = e.dataTransfer.files?.[0]
    if (archivo && !deshabilitado) alElegir(archivo)
  }

  return (
    <label
      htmlFor={id}
      className={`zona-archivo${encima ? ' zona-archivo-encima' : ''}${deshabilitado ? ' zona-archivo-off' : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        if (!deshabilitado) setEncima(true)
      }}
      onDragLeave={() => setEncima(false)}
      onDrop={soltar}
    >
      <svg viewBox="0 0 24 24" width="36" height="36" aria-hidden="true" focusable="false">
        <path d="M12 16V4M7 9l5-5 5 5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" fill="none" stroke="currentColor"
          strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="zona-archivo-titulo">{elegido ? `Archivo: ${elegido}` : titulo}</span>
      <span className="zona-archivo-ayuda">{elegido ? 'Para cambiarlo, suelta otro aquí o toca para elegir.' : ayuda}</span>
      <input
        id={id}
        type="file"
        className="sr-only"
        accept={aceptar}
        disabled={deshabilitado}
        onChange={(e) => {
          const archivo = e.target.files?.[0]
          e.target.value = '' // permite volver a elegir el mismo archivo
          if (archivo) alElegir(archivo)
        }}
      />
    </label>
  )
}
