import { useEffect, useRef, useState } from 'react'
import { useSesion } from '../auth/SesionProvider'
import { ejecutar } from '../data/ejecutar'
import { puedeOperar } from '../lib/permisos'
import { useAviso } from './Avisos'
import { Dialogo } from './Dialogo'

const BOT = 'moncopulli_registro_bot'

export function iniciales(nombres?: string, apellidos?: string): string {
  return ((nombres?.trim()[0] ?? '') + (apellidos?.trim()[0] ?? '')).toUpperCase() || '·'
}

/**
 * Menú de la cuenta (arriba a la derecha): datos de la persona, Telegram y cerrar sesión.
 * Cada usuario genera su propio código: nadie puede vincular su Telegram a la cuenta de otro.
 */
export function MenuCuenta() {
  const { usuario, perfil, errorPerfil, salir, recargarPerfil } = useSesion()
  const avisar = useAviso()
  const [abierto, setAbierto] = useState(false)
  const [codigo, setCodigo] = useState<string | null>(null)
  const [confirmar, setConfirmar] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const raiz = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!abierto) return
    const fuera = (e: PointerEvent) => {
      if (raiz.current && !raiz.current.contains(e.target as Node)) setAbierto(false)
    }
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && setAbierto(false)
    document.addEventListener('pointerdown', fuera)
    document.addEventListener('keydown', tecla)
    return () => {
      document.removeEventListener('pointerdown', fuera)
      document.removeEventListener('keydown', tecla)
    }
  }, [abierto])

  const rol = perfil ? perfil.rol : errorPerfil ? 'no disponible' : 'cargando…'
  const vinculado = perfil?.telegram_user_id != null
  const conTelegram = puedeOperar(perfil?.rol)

  async function generar() {
    setOcupado(true)
    try {
      setCodigo(await ejecutar<string>('fn_generar_codigo_telegram'))
      setAbierto(false)
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo generar el código.')
      recargarPerfil()
    } finally {
      setOcupado(false)
    }
  }

  async function desvincular() {
    setOcupado(true)
    try {
      await ejecutar('fn_desvincular_telegram')
      setConfirmar(false)
      recargarPerfil()
      avisar('Telegram desvinculado. Ya puedes vincular otra cuenta.')
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo desvincular.')
      recargarPerfil()
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="cuenta" ref={raiz}>
      <button
        type="button"
        className="cuenta-boton"
        aria-expanded={abierto}
        aria-controls="menu-cuenta"
        onClick={() => setAbierto((v) => !v)}
      >
        <span className="avatar" aria-hidden="true">{iniciales(perfil?.nombres, perfil?.apellidos)}</span>
        <span className="cuenta-texto">
          <span className="cuenta-nombre">{perfil ? `${perfil.nombres} ${perfil.apellidos}` : 'Mi cuenta'}</span>
          <span className="cuenta-rol">{rol}</span>
        </span>
        {conTelegram && (
          <span className={`punto-tg${vinculado ? ' punto-tg-ok' : ''}`} title={vinculado ? 'Telegram vinculado' : 'Telegram sin vincular'} />
        )}
        <span className="sr-only">Abrir menú de la cuenta</span>
      </button>

      {abierto && (
        <div id="menu-cuenta" className="menu-cuenta vidrio" role="group" aria-label="Mi cuenta">
          <div className="menu-cuenta-cabeza">
            <span className="avatar avatar-grande" aria-hidden="true">{iniciales(perfil?.nombres, perfil?.apellidos)}</span>
            <div>
              <p className="menu-cuenta-nombre">{perfil ? `${perfil.nombres} ${perfil.apellidos}` : 'Mi cuenta'}</p>
              <p className="muted menu-cuenta-correo">{usuario?.email}</p>
              <span className="chip-rol">{rol}</span>
            </div>
          </div>

          {conTelegram && (
            <section className="menu-cuenta-seccion" aria-label="Telegram">
              <p className="menu-cuenta-titulo">Bot de Telegram</p>
              {vinculado ? (
                <>
                  <p className="estado-tg estado-tg-ok">Vinculado a tu cuenta</p>
                  <button type="button" className="btn btn-chico btn-bloque" disabled={ocupado} onClick={() => { setConfirmar(true); setAbierto(false) }}>
                    Desvincular Telegram
                  </button>
                </>
              ) : (
                <>
                  <p className="estado-tg">Sin vincular</p>
                  <button type="button" className="btn btn-primario btn-chico btn-bloque" disabled={ocupado} onClick={() => void generar()}>
                    {ocupado ? 'Generando…' : 'Vincular Telegram'}
                  </button>
                </>
              )}
            </section>
          )}

          <button type="button" className="btn btn-chico btn-bloque" onClick={() => void salir()}>
            Cerrar sesión
          </button>
        </div>
      )}

      {codigo && (
        <Dialogo titulo="Vincular tu Telegram" onCerrar={() => setCodigo(null)}>
          <p className="codigo-telegram" aria-label={`Código ${codigo.split('').join(' ')}`}>{codigo}</p>
          <p>En Telegram abre @{BOT} y envía:</p>
          <p><code>/vincular {usuario?.email} {codigo}</code></p>
          <p className="muted">Vale 10 minutos y admite 3 intentos. Si vence, genera otro.</p>
          <div className="form-acciones">
            <button type="button" className="btn" onClick={() => setCodigo(null)}>Cerrar</button>
            <button type="button" className="btn btn-primario" onClick={() => { recargarPerfil(); setCodigo(null) }}>
              Ya lo envié
            </button>
          </div>
        </Dialogo>
      )}

      {confirmar && (
        <Dialogo titulo="¿Desvincular Telegram?" onCerrar={() => setConfirmar(false)}>
          <p>El bot dejará de reconocer tu Telegram y se cancelarán los registros que aún no confirmaste.</p>
          <p className="muted">Después puedes vincular esta misma cuenta u otra con un código nuevo.</p>
          <div className="form-acciones">
            <button type="button" className="btn" onClick={() => setConfirmar(false)}>Cancelar</button>
            <button type="button" className="btn btn-peligro" disabled={ocupado} onClick={() => void desvincular()}>
              {ocupado ? 'Desvinculando…' : 'Desvincular'}
            </button>
          </div>
        </Dialogo>
      )}
    </div>
  )
}
