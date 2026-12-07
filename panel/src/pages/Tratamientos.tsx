import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useSesion } from '../auth/SesionProvider'
import { Vista } from '../components/Estado'
import { Filtros } from '../components/Filtros'
import { TablaTratamientos } from '../components/TablaTratamientos'
import { listarTratamientos } from '../data/consultas'
import type { Tratamiento } from '../data/tipos'
import { useTiempoReal } from '../data/tiempoReal'
import { useConsulta } from '../data/useConsulta'
import { FormTratamiento } from '../formularios/FormTratamiento'
import { esAdmin, puedeOperar } from '../lib/permisos'
import { DetalleTratamiento } from './DetalleTratamiento'

type FiltroTrat = 'todos' | 'vigentes' | 'anulados'

export function filtrarTratamientos(filas: Tratamiento[], filtro: FiltroTrat, texto: string): Tratamiento[] {
  const t = texto.trim().toLowerCase()
  return filas.filter(
    (x) =>
      (filtro === 'todos' || (filtro === 'anulados') === (x.fecha_anulacion !== null)) &&
      (!t || (x.animal?.diio ?? '').toLowerCase().includes(t) || (x.motivo ?? '').toLowerCase().includes(t)),
  )
}

export function Tratamientos() {
  const q = useConsulta(listarTratamientos, [], 'tratamientos')
  useTiempoReal(['tratamiento'], q.refrescar)
  const [filtro, setFiltro] = useState<FiltroTrat>('todos')
  const [texto, setTexto] = useState('')
  const { perfil } = useSesion()
  const opera = puedeOperar(perfil?.rol)
  const [selId, setSelId] = useState<number | null>(null)
  // El botón Registrar de la barra abre el formulario con ?nuevo=1
  const [params, setParams] = useSearchParams()
  const nuevo = opera && params.get('nuevo') === '1'
  const setNuevo = (abrir: boolean) => setParams(abrir ? { nuevo: '1' } : {}, { replace: !abrir })
  const sel = q.datos?.find((t) => t.id === selId) ?? null
  const detalle = useRef<HTMLElement>(null)
  useEffect(() => {
    if (selId !== null) detalle.current?.focus()
  }, [selId])
  const filtrados = useMemo(() => filtrarTratamientos(q.datos ?? [], filtro, texto), [q.datos, filtro, texto])
  const total = q.datos?.length ?? 0
  const anulados = q.datos?.filter((x) => x.fecha_anulacion !== null).length ?? 0

  return (
    <>
      <div className="titulo-acciones">
        <h1>Tratamientos</h1>
        {opera && (
          <button type="button" className="btn btn-primario" onClick={() => setNuevo(true)}>
            Nuevo tratamiento
          </button>
        )}
      </div>
      <Vista q={q} mensajeVacio="Aún no hay tratamientos registrados.">
        {() => (
          <>
            <div className="barra-herramientas">
              <Filtros
                etiqueta="Filtrar por estado"
                valor={filtro}
                onCambiar={setFiltro}
                opciones={[
                  { clave: 'todos', texto: 'Todos', cantidad: total },
                  { clave: 'vigentes', texto: 'Vigentes', cantidad: total - anulados },
                  { clave: 'anulados', texto: 'Anulados', cantidad: anulados },
                ]}
              />
              <div className="buscador">
                <label htmlFor="buscar-trat">Buscar</label>
                <input
                  id="buscar-trat"
                  type="search"
                  autoComplete="off"
                  placeholder="DIIO o motivo"
                  value={texto}
                  onChange={(e) => setTexto(e.target.value)}
                />
              </div>
            </div>
            <p className="sr-only" aria-live="polite">
              {filtrados.length} de {total} tratamientos
            </p>
            {filtrados.length === 0 ? (
              <p className="vacio">No hay tratamientos que coincidan.</p>
            ) : (
              <TablaTratamientos filas={filtrados} conAnimal onSeleccionar={(t) => setSelId(t.id)} seleccionada={selId} />
            )}
          </>
        )}
      </Vista>
      {sel && (
        <DetalleTratamiento
          ref={detalle}
          trat={sel}
          esAdmin={esAdmin(perfil?.rol)}
          puedeOperar={opera}
          onCerrar={() => setSelId(null)}
          recargarLista={q.recargar}
        />
      )}
      {nuevo && <FormTratamiento animalInicial={null} onCerrar={() => setNuevo(false)} alExito={q.recargar} />}
    </>
  )
}
