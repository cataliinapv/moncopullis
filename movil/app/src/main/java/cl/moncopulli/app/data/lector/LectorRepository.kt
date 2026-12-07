package cl.moncopulli.app.data.lector

import android.content.Context
import cl.moncopulli.app.data.animal.AnimalRepository
import cl.moncopulli.app.data.animal.AnimalResumen
import cl.moncopulli.app.data.cache.JSON_CACHE
import cl.moncopulli.app.data.envio.FalloEnvio
import cl.moncopulli.app.data.envio.clasificarFallo
import dagger.hilt.android.qualifiers.ApplicationContext
import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.postgrest.postgrest
import io.github.jan.supabase.postgrest.rpc
import java.time.Instant
import java.time.OffsetDateTime
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put

// ---------------------------------------------------------------------------------------------
// Datos que devuelven las funciones de la migración 0024 (mismos nombres que el panel)
// ---------------------------------------------------------------------------------------------
@Serializable
data class AnimalCorto(
    val id: Long,
    val diio: String? = null,
    val chip: String? = null,
    val categoria: String,
    val sexo: String? = null,
    @SerialName("fecha_nacimiento") val fechaNacimiento: String? = null,
    @SerialName("de_baja") val deBaja: Boolean = false,
    @SerialName("padre_externo") val padreExterno: String? = null,
)

@Serializable
data class DatosAnimal(
    val id: Long,
    val diio: String? = null,
    val chip: String? = null,
    val categoria: String,
    val sexo: String? = null,
    @SerialName("estado_productivo") val estadoProductivo: String? = null,
    @SerialName("fecha_nacimiento") val fechaNacimiento: String? = null,
    @SerialName("fecha_baja") val fechaBaja: String? = null,
    @SerialName("motivo_baja") val motivoBaja: String? = null,
    val observaciones: String? = null,
    @SerialName("padre_externo") val padreExterno: String? = null,
    val propietario: String? = null,
)

@Serializable
data class Abuelos(
    val materna: AnimalCorto? = null,
    val materno: AnimalCorto? = null,
    @SerialName("materno_externo") val maternoExterno: String? = null,
    val paterna: AnimalCorto? = null,
    val paterno: AnimalCorto? = null,
    @SerialName("paterno_externo") val paternoExterno: String? = null,
)

@Serializable
data class TratamientoFicha(
    val id: Long,
    val fecha: String,
    val motivo: String? = null,
    val anulado: Boolean = false,
    val pendientes: Int = 0,
    val medicamentos: String? = null,
)

@Serializable
data class DosisFicha(
    val fecha: String,
    val medicamento: String,
    val cantidad: Double,
    val unidad: String,
    val lote: String? = null,
    val por: String? = null,
)

@Serializable
data class PendienteFicha(
    @SerialName("dosis_id") val dosisId: Long,
    @SerialName("fecha_programada") val fechaProgramada: String,
    val medicamento: String,
    val cantidad: Double,
    val unidad: String,
    val atrasada: Boolean = false,
)

@Serializable
data class LecturaFicha(val fecha: String, val origen: String, val dispositivo: String? = null, val por: String? = null)

@Serializable
data class Ficha(
    val animal: DatosAnimal,
    @SerialName("resguardo_hasta") val resguardoHasta: String? = null,
    val madre: AnimalCorto? = null,
    val padre: AnimalCorto? = null,
    val abuelos: Abuelos = Abuelos(),
    val crias: List<AnimalCorto> = emptyList(),
    val tratamientos: List<TratamientoFicha> = emptyList(),
    val dosis: List<DosisFicha> = emptyList(),
    val pendientes: List<PendienteFicha> = emptyList(),
    val lecturas: List<LecturaFicha> = emptyList(),
)

sealed interface ResultadoBusqueda {
    data class Encontrado(val ficha: Ficha) : ResultadoBusqueda
    /** Chip nuevo cuyo final calza con el DIIO de un animal sin chip: se pregunta antes de unirlos. */
    data class Sugerido(val chip: String, val animal: AnimalCorto) : ResultadoBusqueda
    data class Nuevo(val chip: String?, val diio: String?) : ResultadoBusqueda
    /** Sin internet: lo que se sabe por los datos guardados en el teléfono. */
    data class SinConexion(val animal: AnimalResumen?) : ResultadoBusqueda
}

/** Estado "nuevo": el DIIO a proponer es el leído o, si fue un chip, sus últimos 9 dígitos. */
internal fun diioPropuesto(chip: String?, diio: String?): String? = diio ?: chip?.takeLast(9)

/** Interpreta la respuesta de fn_buscar_lectura. */
internal fun leerBusqueda(r: JsonObject): ResultadoBusqueda {
    val chip = (r["chip"] as? JsonPrimitive)?.contentOrNull
    val diio = (r["diio"] as? JsonPrimitive)?.contentOrNull
    return when ((r["estado"] as? JsonPrimitive)?.contentOrNull) {
        "encontrado" -> ResultadoBusqueda.Encontrado(JSON_CACHE.decodeFromJsonElement(r["ficha"]!!))
        "sugerido" -> ResultadoBusqueda.Sugerido(chip!!, JSON_CACHE.decodeFromJsonElement(r["sugerido"]!!))
        else -> ResultadoBusqueda.Nuevo(chip, diio)
    }
}

/** Lectura guardada en el teléfono hasta que haya internet (mismo uuid = no se duplica en el servidor). */
@Serializable
data class LecturaPendiente(
    val uuid: String,
    val texto: String,
    val chip: String? = null,
    val diio: String? = null,
    val fecha: String,
    val dispositivo: String? = null,
)

/**
 * Lecturas por enviar, en el almacenamiento privado de la app. Se borran al cerrar sesión (no deben
 * enviarse a nombre de otra persona). Máximo [MAX] (las más antiguas se descartan).
 */
@Singleton
class ColaLecturas @Inject constructor(@ApplicationContext context: Context) {
    private val prefs = context.getSharedPreferences("lecturas_pendientes", Context.MODE_PRIVATE)
    private val serializador = ListSerializer(LecturaPendiente.serializer())
    private val _cantidad = MutableStateFlow(leer().size)
    val cantidad: StateFlow<Int> = _cantidad.asStateFlow()

    @Synchronized
    fun leer(): List<LecturaPendiente> = prefs.getString("lista", null)
        ?.let { runCatching { JSON_CACHE.decodeFromString(serializador, it) }.getOrNull() }
        .orEmpty()

    @Synchronized
    fun agregar(p: LecturaPendiente) = guardar((leer().filterNot { it.uuid == p.uuid } + p).takeLast(MAX))

    /** Varias de una vez (archivo CSV): un solo guardado. */
    @Synchronized
    fun agregarVarias(ps: List<LecturaPendiente>) {
        val nuevas = ps.map { it.uuid }.toSet()
        guardar((leer().filterNot { it.uuid in nuevas } + ps).takeLast(MAX))
    }

    @Synchronized
    fun quitar(uuids: Set<String>) = guardar(leer().filterNot { it.uuid in uuids })

    @Synchronized
    fun borrarTodo() = guardar(emptyList())

    private fun guardar(lista: List<LecturaPendiente>) {
        prefs.edit().putString("lista", JSON_CACHE.encodeToString(serializador, lista)).commit()
        _cantidad.value = lista.size
    }

    private companion object {
        const val MAX = 10_000 // más que el máximo de filas de un CSV (5.000)
    }
}

@Singleton
class LectorRepository @Inject constructor(
    private val supabase: SupabaseClient,
    private val animales: AnimalRepository,
    private val cola: ColaLecturas,
) {
    private val envio = Mutex()
    val pendientes: StateFlow<Int> = cola.cantidad

    /** Busca el animal del chip o DIIO. Sin internet responde con los datos guardados en el teléfono. */
    suspend fun buscar(l: Lectura): ResultadoBusqueda {
        val r = try {
            supabase.postgrest.rpc("fn_buscar_lectura", buildJsonObject {
                put("p_chip", l.chip)
                put("p_diio", l.diio)
            }).decodeAs<JsonObject>()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (clasificarFallo(e) !is FalloEnvio.SinRespuesta) throw e
            return ResultadoBusqueda.SinConexion(buscarGuardado(l))
        }
        return leerBusqueda(r)
    }

    // Animales guardados en el teléfono, indexados por chip y DIIO. Se reusan 1 minuto: sin señal, un CSV
    // con cientos de números no vuelve a leer y decodificar la lista completa por cada uno.
    private class Guardados(val cuando: Long, val porChip: Map<String, AnimalResumen>, val porDiio: Map<String, AnimalResumen>)
    @Volatile private var guardados: Guardados? = null
    private val cargaGuardados = Mutex()

    private suspend fun buscarGuardado(l: Lectura): AnimalResumen? {
        val g = cargaGuardados.withLock {
            guardados?.takeIf { System.currentTimeMillis() - it.cuando < 60_000 } ?: run {
                val lista = runCatching { animales.listarVivos().datos }.getOrNull() ?: return null
                withContext(Dispatchers.Default) {
                    Guardados(
                        System.currentTimeMillis(),
                        lista.mapNotNull { a -> a.chip?.let { it to a } }.toMap(),
                        lista.mapNotNull { a -> a.diio?.let { it to a } }.toMap(),
                    )
                }.also { guardados = it }
            }
        }
        return l.chip?.let(g.porChip::get) ?: l.diio?.let(g.porDiio::get)
    }

    suspend fun ficha(id: Long): Ficha =
        supabase.postgrest.rpc("fn_ficha_animal", buildJsonObject { put("p_id", id) }).decodeAs<Ficha>()

    suspend fun vincularChip(animalId: Long, chip: String) {
        supabase.postgrest.rpc("fn_vincular_chip", buildJsonObject {
            put("p_animal_id", animalId)
            put("p_chip", chip)
        })
    }

    /** Crea el animal y devuelve su id. [sexo] solo hace falta para terneros (el resto se deduce). */
    suspend fun agregarAnimal(diio: String?, chip: String?, categoria: String, sexo: String?): Long =
        supabase.postgrest.rpc("fn_guardar_animal", buildJsonObject {
            put("p_id", null as Long?)
            put("p", buildJsonObject {
                put("diio", diio)
                put("chip", chip)
                put("categoria", categoria)
                if (sexo != null) put("sexo", sexo)
            })
        }).decodeAs<Long>()

    /** Guarda la lectura en el historial del servidor; sin internet queda en el teléfono y se envía después. */
    suspend fun registrar(lb: LecturaBaston, uuid: String = UUID.randomUUID().toString()) {
        withContext(Dispatchers.IO) { cola.agregar(lb.aPendiente(uuid)) }
        enviarPendientes()
    }

    /** Muchas lecturas de una vez (archivo del bastón): un solo guardado en el teléfono y un envío. */
    suspend fun registrarVarias(lecturas: List<Pair<LecturaBaston, String>>) {
        withContext(Dispatchers.IO) { cola.agregarVarias(lecturas.map { (lb, uuid) -> lb.aPendiente(uuid) }) }
        enviarPendientes()
    }

    private fun LecturaBaston.aPendiente(uuid: String) =
        LecturaPendiente(uuid, lectura.texto, lectura.chip, lectura.diio, fecha.toString(), dispositivo)

    /** Envía lo pendiente. Lo que el servidor rechaza (p. ej. lectura de hace más de 60 días) se descarta. */
    suspend fun enviarPendientes() = envio.withLock {
        // Con espera (no se salta): si otro envío estaba en curso, al terminar este revisa la cola de nuevo
        // y manda lo que llegó mientras tanto. Los enviados se quitan por tandas (no se reescribe todo cada vez).
        val listos = mutableSetOf<String>()
        suspend fun quitarListos() {
            if (listos.isEmpty()) return
            val copia = listos.toSet()
            withContext(Dispatchers.IO) { cola.quitar(copia) }
            listos.clear()
        }
        try {
            for (p in withContext(Dispatchers.IO) { cola.leer() }) {
                try {
                    supabase.postgrest.rpc("fn_registrar_lectura", buildJsonObject {
                        put("p_uuid", p.uuid)
                        put("p_codigo", p.texto.take(200))
                        put("p_chip", p.chip)
                        put("p_diio", p.diio)
                        put("p_fecha", p.fecha)
                        put("p_origen", "APPMOVIL")
                        put("p_dispositivo", p.dispositivo?.take(120))
                    })
                    listos += p.uuid
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    when (clasificarFallo(e)) {
                        is FalloEnvio.Rechazo -> listos += p.uuid
                        else -> return@withLock // sin red o sesión vencida: se intenta más tarde
                    }
                }
                if (listos.size >= 50) quitarListos()
            }
        } finally {
            withContext(NonCancellable) { quitarListos() }
        }
    }
}

/** "2026-12-07T14:30:00Z" → hora local; null si no se entiende. */
internal fun leerInstante(texto: String?): OffsetDateTime? =
    texto?.let { runCatching { OffsetDateTime.parse(it) }.getOrNull() ?: runCatching { Instant.parse(it).atOffset(java.time.ZoneOffset.UTC) }.getOrNull() }
