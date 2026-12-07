package cl.moncopulli.app.ui.navegacion

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import cl.moncopulli.app.data.auth.SesionRepository
import cl.moncopulli.app.data.cache.PrecargaCache
import cl.moncopulli.app.data.envio.EnviosRepository
import cl.moncopulli.app.data.lector.BastonBluetooth
import cl.moncopulli.app.data.lector.LecturaBaston
import cl.moncopulli.app.data.lector.LectorRepository
import cl.moncopulli.app.data.red.MonitorConexion
import dagger.hilt.android.lifecycle.HiltViewModel
import io.github.jan.supabase.auth.status.SessionStatus
import javax.inject.Inject
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/** Estado global de la barra superior (chip) y de la inferior (insignia de Actividad). */
@HiltViewModel
class PrincipalViewModel @Inject constructor(
    monitor: MonitorConexion,
    envios: EnviosRepository,
    sesion: SesionRepository,
    precarga: PrecargaCache,
    baston: BastonBluetooth,
    lector: LectorRepository,
) : ViewModel() {
    /** Lecturas del bastón (para abrir el lector desde cualquier pestaña). */
    val lecturas: SharedFlow<LecturaBaston> = baston.lecturas

    val enLinea: StateFlow<Boolean> = monitor.enLinea
    val pendientes: StateFlow<Int> =
        envios.cantidadPendientes.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), 0)
    val rechazados: StateFlow<Int> =
        envios.cantidadRechazados.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), 0)

    init {
        // Toda lectura del bastón queda en el historial del servidor (un solo lugar la guarda: no se duplica).
        // Sin internet queda en el teléfono y se envía al volver la señal.
        viewModelScope.launch { baston.lecturas.collect { lb -> launch { runCatching { lector.registrar(lb) } } } }
        viewModelScope.launch {
            combine(monitor.enLinea, sesion.estadoAuth) { red, s -> red && s is SessionStatus.Authenticated }
                .distinctUntilChanged()
                .collect { listo -> if (listo) lector.enviarPendientes() }
        }
        // Al entrar: reconectar el último bastón usado (si hay permiso y Bluetooth encendido)
        baston.reconectarUltimo()
        // Precarga cada vez que pasa a haber red Y sesión válida: al entrar, al volver la señal y al
        // renovarse una sesión vencida. collectLatest cancela una precarga en curso si se pierde la red
        // o se cierra sesión. La cancelación llega un poco después de borrar la caché: lo que cierra ese
        // hueco es que CacheLectura no guarda nada si ya no hay sesión.
        viewModelScope.launch {
            combine(monitor.enLinea, sesion.estadoAuth) { red, s -> red && s is SessionStatus.Authenticated }
                .distinctUntilChanged()
                .collectLatest { listo -> if (listo) precarga.precargar() }
        }
    }
}
