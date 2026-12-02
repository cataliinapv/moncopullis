import { useEffect, useId, useRef, type ReactNode } from 'react'

interface DialogoProps {
  titulo: string
  onCerrar: () => void
  children: ReactNode
}

const PRIMER_CAMPO = 'input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled)'

/**
 * Modal con el elemento nativo <dialog>. Se monta solo cuando está abierto:
 * al desmontarse devuelve el foco al elemento que lo abrió.
 */
export function Dialogo({ titulo, onCerrar, children }: DialogoProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const idTitulo = useId()

  useEffect(() => {
    const dlg = ref.current
    if (!dlg) return
    const previo = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!dlg.open) dlg.showModal()
    // Fondo bloqueado mientras la ventana está abierta (cuenta las ventanas abiertas una sobre otra)
    const raiz = document.documentElement
    raiz.dataset.modales = String(Number(raiz.dataset.modales ?? 0) + 1)
    dlg.querySelector<HTMLElement>(PRIMER_CAMPO)?.focus()
    return () => {
      const quedan = Number(raiz.dataset.modales ?? 1) - 1
      if (quedan > 0) raiz.dataset.modales = String(quedan)
      else delete raiz.dataset.modales
      if (dlg.open) dlg.close()
      previo?.focus()
    }
  }, [])

  return (
    // El evento close llega después de cerrar; si el diálogo ya se volvió a abrir
    // (React monta el efecto dos veces en desarrollo) no se debe cerrar.
    <dialog ref={ref} className="dialogo" aria-labelledby={idTitulo} onClose={() => !ref.current?.open && onCerrar()}>
      <div className="dialogo-cabeza">
        <h2 id={idTitulo} className="dialogo-titulo">{titulo}</h2>
        <button type="button" className="dialogo-cerrar" aria-label="Cerrar" onClick={onCerrar}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
            <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      {children}
    </dialog>
  )
}
