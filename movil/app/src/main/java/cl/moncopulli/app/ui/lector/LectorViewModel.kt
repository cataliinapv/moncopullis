package cl.moncopulli.app.ui.lector

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.navigation.toRoute
import cl.moncopulli.app.data.CambiosDatos
import cl.moncopulli.app.data.animal.AnimalResumen
import cl.moncopulli.app.data.lector.AnimalCorto
import cl.moncopulli.app.data.lector.BastonBluetooth
import cl.moncopulli.app.data.lector.EquipoBaston
import cl.moncopulli.app.data.lector.EstadoBaston
import cl.moncopulli.app.data.lector.Ficha
import cl.moncopulli.app.data.lector.Lectura
import cl.moncopulli.app.data.lector.LecturaBaston
import cl.moncopulli.app.data.lector.LectorRepository
import cl.moncopulli.app.data.lector.ResultadoBusqueda
import cl.moncopulli.app.data.lector.diioPropuesto
import cl.moncopulli.app.data.lector.formatoChip
import cl.moncopulli.app.data.lector.interpretarLectura
import cl.moncopulli.app.data.lector.leerCsvBaston
import cl.moncopulli.app.ui.comun.etiquetaCategoria
import cl.moncopulli.app.ui.comun.mensajeDeEscritura
import cl.moncopulli.app.ui.comun.mensajeDeLectura
import cl.moncopulli.app.ui.navegacion.RutaLector
import dagger.hilt.android.lifecycle.HiltViewModel
import java.time.Instant
import java.time.ZoneId
import java.util.UUID
import javax.inject.Inject
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withTimeoutOrNull

/** Qué muestra la parte de resultados. */
sealed interface Resultado {
    data object Esperando : Resultado
    data class Buscando(val texto: String) : Resultado
    data class Encontrado(val ficha: Ficha) : Resultado
    data class Sugerido(val chip: String, val animal: AnimalCorto) : Resultado
    /** [proponerDiio] = false: no sugerir el DIIO (se descartó el animal que tenía ese DIIO). */
    data class Nuevo(val chip: String?, val diio: String?, val proponerDiio: Boolean = true) : Resultado
    data class SinConexion(val lectura: Lectura, val animal: AnimalResumen?) : Resultado
    data class Error(val mensaje: String) : Resultado
}

/** Una línea del historial de esta sesión. */
data class FilaSesion(val id: Long, val hora: Instant, val numero: String, val detalle: String, val animalId: Long?)

data class ResumenCsv(
    val archivo: String,
    val total: Int,
    val encontrados: Int,
    val nuevos: List<Lectura>,
    val sinRed: Boolean,
    /** Chips cuyo final calza con el DIIO de un animal sin chip: se ofrece asignarlo, no crear otro. */
    val sugeridos: List<Pair<String, AnimalCorto>> = emptyList(),
)

data class LectorUi(
    val estado: EstadoBaston = EstadoBaston.Desconectado(),
    val hayBluetooth: Boolean = true,
    val encendido: Boolean = false,
    val permisos: Boolean = false,
    val emparejados: List<EquipoBaston> = emptyList(),
    val cercanos: List<EquipoBaston> = emptyList(),
    val buscandoEquipos: Boolean = false,
    val resultado: Resultado = Resultado.Esperando,
    val sesion: List<FilaSesion> = emptyList(),
    val pendientes: Int = 0,
    val ocupado: Boolean = false,
    val aviso: String? = null,
    val csv: ResumenCsv? = null,
    val procesandoCsv: Boolean = false,
)

/** Aviso sonoro y de vibración al leer. */
enum class Senal { ENCONTRADO, NUEVO, ERROR }

@HiltViewModel
class LectorViewModel @Inject constructor(
    private val baston: BastonBluetooth,
    private val repo: LectorRepository,
    private val cambios: CambiosDatos,
    estado: SavedStateHandle,
) : ViewModel() {

    private val _ui = MutableStateFlow(LectorUi())
    val ui: StateFlow<LectorUi> = _ui.asStateFlow()

    private val _senales = Channel<Senal>(Channel.CONFLATED)
    val senales = _senales.receiveAsFlow()

    private var busqueda: Job? = null
    private var buscandoEquipos: Job? = null
    private var contador = 0L

    init {
        refrescarBluetooth()
        viewModelScope.launch { baston.estado.collect { e -> _ui.update { it.copy(estado = e) } } }
        viewModelScope.launch { repo.pendientes.collect { n -> _ui.update { it.copy(pendientes = n) } } }
        viewModelScope.launch { baston.lecturas.collect(::procesar) }
        val ruta = estado.toRoute<RutaLector>()
        when {
            // Llegó una lectura desde otra pantalla (el bastón leyó mientras se veía otra cosa)
            ruta.codigo != null -> interpretarLectura(ruta.codigo)?.let {
                procesar(LecturaBaston(it, ruta.dispositivo ?: "Bastón", Instant.now()))
            }
            ruta.animalId != null -> abrirAnimal(ruta.animalId)
        }
    }

    /** Vuelve a leer permisos, estado del Bluetooth y equipos emparejados (al volver de Ajustes, por ejemplo). */
    fun refrescarBluetooth() {
        val permisos = baston.tienePermisos()
        _ui.update {
            it.copy(
                hayBluetooth = baston.hayBluetooth,
                encendido = baston.encendido,
                permisos = permisos,
                emparejados = if (permisos) baston.emparejados() else emptyList(),
            )
        }
        if (permisos) baston.reconectarUltimo()
    }

    fun buscarEquipos() {
        buscandoEquipos?.cancel()
        _ui.update { it.copy(buscandoEquipos = true, cercanos = emptyList()) }
        buscandoEquipos = viewModelScope.launch {
            try {
                withTimeoutOrNull(BUSQUEDA_MS) {
                    baston.buscar().collect { e ->
                        _ui.update { u ->
                            if (u.cercanos.any { it.direccion == e.direccion } || u.emparejados.any { it.direccion == e.direccion }) u
                            else u.copy(cercanos = u.cercanos + e)
                        }
                    }
                }
            } finally {
                _ui.update { it.copy(buscandoEquipos = false) }
            }
        }
    }

    fun conectar(e: EquipoBaston) {
        buscandoEquipos?.cancel()
        baston.conectar(e)
    }

    fun desconectar() = baston.desconectar()

    /** Número escrito a mano o por un bastón en modo teclado. */
    fun escrito(texto: String): Boolean {
        if (interpretarLectura(texto) == null) {
            _ui.update { it.copy(aviso = "No se encontró un chip (15 dígitos) ni un DIIO (9 dígitos) en lo escrito.") }
            return false
        }
        // Mismo número de hace segundos: se vuelve a mostrar (sin contarlo como otra lectura en el historial)
        if (!baston.entregarTexto(texto, "Teclado")) {
            interpretarLectura(texto)?.let { procesar(LecturaBaston(it, "Teclado", Instant.now())) }
        }
        return true
    }

    fun cerrarAviso() = _ui.update { it.copy(aviso = null) }

    private fun procesar(lb: LecturaBaston) {
        val l = lb.lectura
        val numero = l.chip?.let { "Chip ${formatoChip(it)}" } ?: "DIIO ${l.diio}"
        busqueda?.cancel()
        _ui.update { it.copy(resultado = Resultado.Buscando(numero), csv = null) }
        // El historial lo guarda PrincipalViewModel (una vez por lectura, esté o no abierta esta pantalla)
        busqueda = viewModelScope.launch {
            val r = try {
                repo.buscar(l)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _ui.update { it.copy(resultado = Resultado.Error(mensajeDeLectura(e))) }
                _senales.trySend(Senal.ERROR)
                agregarASesion(lb, numero, "No se pudo buscar", null)
                return@launch
            }
            mostrar(r, l)
            val (detalle, id) = when (r) {
                is ResultadoBusqueda.Encontrado -> describir(r.ficha) to r.ficha.animal.id
                is ResultadoBusqueda.Sugerido -> "¿Es DIIO ${r.animal.diio}?" to null
                is ResultadoBusqueda.Nuevo -> "No registrado" to null
                is ResultadoBusqueda.SinConexion -> (r.animal?.let { "DIIO ${it.diio ?: "-"} (sin internet)" } ?: "Sin internet") to r.animal?.id
            }
            agregarASesion(lb, numero, detalle, id)
        }
    }

    private fun mostrar(r: ResultadoBusqueda, l: Lectura) {
        val (res, senal) = when (r) {
            is ResultadoBusqueda.Encontrado -> Resultado.Encontrado(r.ficha) to Senal.ENCONTRADO
            is ResultadoBusqueda.Sugerido -> Resultado.Sugerido(r.chip, r.animal) to Senal.NUEVO
            is ResultadoBusqueda.Nuevo -> Resultado.Nuevo(r.chip, r.diio) to Senal.NUEVO
            is ResultadoBusqueda.SinConexion -> Resultado.SinConexion(l, r.animal) to
                (if (r.animal != null) Senal.ENCONTRADO else Senal.NUEVO)
        }
        _ui.update { it.copy(resultado = res) }
        _senales.trySend(senal)
    }

    private fun describir(f: Ficha): String =
        listOfNotNull(f.animal.diio?.let { "DIIO $it" }, etiquetaCategoria(f.animal.categoria)).joinToString(" · ")

    private fun agregarASesion(lb: LecturaBaston, numero: String, detalle: String, animalId: Long?) {
        _ui.update {
            it.copy(sesion = (listOf(FilaSesion(++contador, lb.fecha, numero, detalle, animalId)) + it.sesion).take(MAX_SESION))
        }
    }

    fun abrirAnimal(id: Long) {
        busqueda?.cancel()
        _ui.update { it.copy(resultado = Resultado.Buscando("animal"), csv = null) }
        busqueda = viewModelScope.launch {
            try {
                val f = repo.ficha(id)
                _ui.update { it.copy(resultado = Resultado.Encontrado(f)) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _ui.update { it.copy(resultado = Resultado.Error(mensajeDeLectura(e))) }
            }
        }
    }

    /** El chip leído es del animal sugerido: se le asigna. */
    fun vincular(chip: String, animalId: Long) = escribir {
        repo.vincularChip(animalId, chip)
        cambios.avisar()
        abrirAnimal(animalId)
    }

    /** No era el animal sugerido: se ofrece agregarlo como nuevo. */
    fun noEsEste(chip: String) = _ui.update { it.copy(resultado = Resultado.Nuevo(chip, null, proponerDiio = false)) }

    fun agregar(diio: String?, chip: String?, categoria: String, sexo: String?) = escribir {
        val id = repo.agregarAnimal(diio?.takeIf { it.isNotBlank() }, chip, categoria, sexo)
        cambios.avisar()
        abrirAnimal(id)
    }

    private fun escribir(accion: suspend () -> Unit) {
        if (_ui.value.ocupado) return
        _ui.update { it.copy(ocupado = true, aviso = null) }
        viewModelScope.launch {
            try {
                accion()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _ui.update { it.copy(aviso = mensajeDeEscritura(e)) }
            } finally {
                _ui.update { it.copy(ocupado = false) }
            }
        }
    }

    /** Archivo exportado por el bastón: guarda cada lectura en el historial y dice cuáles animales faltan. */
    fun importarCsv(archivo: String, contenido: String) {
        if (_ui.value.procesandoCsv) return
        val filas = leerCsvBaston(contenido)
        if (filas.isEmpty()) {
            _ui.update { it.copy(aviso = "El archivo no tiene números de chip ni DIIO.") }
            return
        }
        busqueda?.cancel()
        _ui.update { it.copy(procesandoCsv = true, csv = null, resultado = Resultado.Esperando) }
        viewModelScope.launch {
            // Primero todo el historial en un solo guardado (fuera del hilo de la pantalla) y un envío
            val lecturas = filas.map { f ->
                val fecha = f.fecha?.atZone(ZoneId.systemDefault())?.toInstant() ?: Instant.now()
                // uuid estable (archivo + fila): cargar el mismo archivo dos veces no duplica
                val uuid = UUID.nameUUIDFromBytes("$archivo|${f.linea}|${f.lectura.texto}".toByteArray()).toString()
                LecturaBaston(f.lectura, "Archivo $archivo", fecha) to uuid
            }
            launch {
                try {
                    repo.registrarVarias(lecturas)
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                }
            }
            // Después se revisa cada animal distinto (4 a la vez)
            val limite = Semaphore(4)
            val resultados = filas.map { it.lectura }.distinctBy { it.clave }.map { l ->
                async {
                    limite.withPermit {
                        try {
                            l to repo.buscar(l)
                        } catch (e: CancellationException) {
                            throw e
                        } catch (_: Exception) {
                            l to null
                        }
                    }
                }
            }.awaitAll()
            val nuevos = resultados.filter { (_, r) -> r is ResultadoBusqueda.Nuevo }.map { it.first }
            val sugeridos = resultados.mapNotNull { (_, r) -> (r as? ResultadoBusqueda.Sugerido)?.let { it.chip to it.animal } }
            val sinRed = resultados.any { (_, r) -> r is ResultadoBusqueda.SinConexion || r == null }
            _ui.update {
                it.copy(
                    procesandoCsv = false,
                    csv = ResumenCsv(archivo, filas.size, resultados.count { (_, r) -> r is ResultadoBusqueda.Encontrado }, nuevos, sinRed, sugeridos),
                )
            }
        }
    }

    /** Desde el resumen del archivo: agregar uno de los que no estaban. */
    fun agregarDesdeCsv(l: Lectura) = _ui.update {
        it.copy(resultado = Resultado.Nuevo(l.chip, l.diio), csv = it.csv?.copy(nuevos = it.csv.nuevos - l))
    }

    /** Desde el resumen del archivo: el chip es de un animal que ya existe sin chip (se pide confirmar). */
    fun asignarDesdeCsv(chip: String, animal: AnimalCorto) = _ui.update {
        it.copy(
            resultado = Resultado.Sugerido(chip, animal),
            csv = it.csv?.copy(sugeridos = it.csv.sugeridos.filterNot { s -> s.first == chip }),
        )
    }

    fun avisoCsv(texto: String) = _ui.update { it.copy(aviso = texto) }

    private companion object {
        const val BUSQUEDA_MS = 12_000L
        const val MAX_SESION = 50
    }
}

/** DIIO a proponer al agregar: el leído o los últimos 9 dígitos del chip. */
fun diioInicial(r: Resultado.Nuevo): String = if (r.proponerDiio) diioPropuesto(r.chip, r.diio) ?: "" else r.diio ?: ""
