import type { CSSProperties, ReactNode } from 'react'

export interface Columna<T> {
  titulo: string
  render: (fila: T) => ReactNode
  numerica?: boolean
}

interface TablaProps<T> {
  caption: string
  columnas: Columna<T>[]
  filas: T[]
  clave: (fila: T) => string | number
  /** Si se define, la primera columna se vuelve un botón que selecciona la fila. */
  onSeleccionar?: (fila: T) => void
  seleccionada?: string | number | null
}

/** Tabla en escritorio; en móvil cada fila se muestra como una tarjeta (ver index.css). */
export function Tabla<T>({ caption, columnas, filas, clave, onSeleccionar, seleccionada }: TablaProps<T>) {
  return (
    <table className="tabla">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          {columnas.map((c) => (
            <th key={c.titulo} scope="col" className={c.numerica ? 'num' : undefined}>
              {c.titulo}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {filas.map((fila, i) => {
          const id = clave(fila)
          const activa = seleccionada === id
          return (
            // Entrada con animación CSS (transform/opacity, en la tarjeta gráfica): más liviana que una
            // animación de JavaScript por fila en listas largas. Solo corre al aparecer la fila.
            <tr
              key={id}
              className={activa ? 'fila-entra fila-activa' : 'fila-entra'}
              style={{ '--retraso': `${Math.min(i, 10) * 25}ms` } as CSSProperties}
            >
              {columnas.map((c, j) => (
                <td key={c.titulo} data-label={c.titulo} className={c.numerica ? 'num' : undefined}>
                  {j === 0 && onSeleccionar ? (
                    <button
                      type="button"
                      className="enlace-fila"
                      aria-pressed={activa}
                      onClick={() => onSeleccionar(fila)}
                    >
                      {c.render(fila)}
                    </button>
                  ) : (
                    c.render(fila)
                  )}
                </td>
              ))}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
