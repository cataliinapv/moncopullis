/**
 * Emblema de Agrícola Moncopulli: vaca de frente dentro del círculo con cordillera y potrero.
 * Es un archivo vectorial (public/logo-moncopulli.svg), nítido en cualquier tamaño; el mismo de la app Android.
 * Decorativo (alt vacío): siempre va junto al nombre "Moncopulli", así el lector de pantalla no lo repite.
 */
export function Logo({ tam = 40, className }: { tam?: number; className?: string }) {
  return (
    <img
      src="/logo-moncopulli.svg"
      width={tam}
      height={tam}
      alt=""
      draggable={false}
      className={className ? `logo-emblema ${className}` : 'logo-emblema'}
    />
  )
}
