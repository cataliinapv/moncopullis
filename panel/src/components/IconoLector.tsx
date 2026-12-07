/** Bastón lector con ondas de lectura (línea, currentColor). */
export const TRAZO_LECTOR =
  'M3.5 20.5l6.8-6.8M9 12.8l3.3-3.3 2.2 2.2-3.3 3.3zM15.4 6.4a3.2 3.2 0 0 1 2.2 2.2M15.2 2.8a7 7 0 0 1 6 6'

export function IconoLector({ tam = 24 }: { tam?: number }) {
  return (
    <svg className="icono" viewBox="0 0 24 24" width={tam} height={tam} aria-hidden="true" focusable="false">
      <path d={TRAZO_LECTOR} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
