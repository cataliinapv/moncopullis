package cl.moncopulli.app.data.lector

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.BluetoothSocket
import android.bluetooth.BluetoothStatusCodes
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.SystemClock
import dagger.hilt.android.qualifiers.ApplicationContext
import java.io.IOException
import java.time.Instant
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/** Cómo se conecta el bastón. */
enum class TipoEquipo { CLASICO, BLE, DUAL, DESCONOCIDO }

data class EquipoBaston(val direccion: String, val nombre: String, val tipo: TipoEquipo)

sealed interface EstadoBaston {
    /** Sin conexión. [mensaje] explica el último problema, si hubo. */
    data class Desconectado(val mensaje: String? = null) : EstadoBaston
    data class Conectando(val nombre: String) : EstadoBaston
    data class Conectado(val nombre: String) : EstadoBaston
    /** Se cortó (bastón apagado, lejos o sin batería): se reintenta solo. */
    data class Reconectando(val nombre: String) : EstadoBaston
}

/** Una lectura lista para buscar o guardar. [dispositivo]: de dónde vino (nombre del bastón o "Teclado"). */
data class LecturaBaston(val lectura: Lectura, val dispositivo: String, val fecha: Instant)

/**
 * Conexión con cualquier bastón lector por Bluetooth:
 *  - Clásico (puerto serie SPP): la mayoría de los bastones de campo (Allflex, Tru-Test, Agrident, Gallagher…).
 *  - Bajo consumo (BLE): se suscribe a todo lo que el equipo notifica, sin depender de la marca.
 *  - Modo teclado (HID): el bastón escribe como un teclado; esas lecturas llegan por [entregarTexto].
 * Se reconecta sola si el bastón se apaga o se aleja, y recuerda el último equipo usado.
 */
@Singleton
class BastonBluetooth @Inject constructor(@ApplicationContext private val context: Context) {

    private val alcance = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val adaptador: BluetoothAdapter? = context.getSystemService(BluetoothManager::class.java)?.adapter
    private val prefs = context.getSharedPreferences("lector_baston", Context.MODE_PRIVATE)

    private val _estado = MutableStateFlow<EstadoBaston>(EstadoBaston.Desconectado())
    val estado: StateFlow<EstadoBaston> = _estado.asStateFlow()

    private val _lecturas = MutableSharedFlow<LecturaBaston>(extraBufferCapacity = 64)
    /** Cada lectura nueva (sin repetir la misma dentro de 3 segundos). */
    val lecturas: SharedFlow<LecturaBaston> = _lecturas.asSharedFlow()

    private val filtro = FiltroRepetidas()
    private var conexion: Job? = null
    @Volatile private var quiereConectado = false
    // Todo lo abierto (de cualquier intento, aunque esté cancelado): Desconectar lo cierra todo
    private val sockets: MutableSet<BluetoothSocket> = java.util.Collections.synchronizedSet(mutableSetOf())
    private val gatts: MutableSet<BluetoothGatt> = java.util.Collections.synchronizedSet(mutableSetOf())
    /** Cada conectar() abre una sesión nueva; lo que siga corriendo de una anterior ya no publica nada. */
    @Volatile private var sesion = 0L

    val hayBluetooth: Boolean get() = adaptador != null
    val encendido: Boolean get() = adaptador?.isEnabled == true

    fun tienePermisos(): Boolean = PERMISOS.all {
        context.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED
    }

    /** Último bastón usado (para reconectar al abrir la app). */
    val ultimoEquipo: EquipoBaston?
        get() {
            val dir = prefs.getString("direccion", null) ?: return null
            val tipo = runCatching { TipoEquipo.valueOf(prefs.getString("tipo", "")!!) }.getOrDefault(TipoEquipo.DESCONOCIDO)
            return EquipoBaston(dir, prefs.getString("nombre", null) ?: "Bastón", tipo)
        }

    /** Equipos ya emparejados en el teléfono (Ajustes > Bluetooth). */
    @SuppressLint("MissingPermission")
    fun emparejados(): List<EquipoBaston> = try {
        adaptador?.bondedDevices.orEmpty().map { it.aEquipo(null) }.sortedBy { it.nombre.lowercase() }
    } catch (_: SecurityException) {
        emptyList()
    }

    /** Busca bastones de bajo consumo cercanos (los clásicos se emparejan desde Ajustes). */
    @SuppressLint("MissingPermission")
    fun buscar(): Flow<EquipoBaston> = callbackFlow {
        val escaner = adaptador?.bluetoothLeScanner
        if (escaner == null || !tienePermisos()) {
            close()
            return@callbackFlow
        }
        val cb = object : ScanCallback() {
            override fun onScanResult(callbackType: Int, result: ScanResult) {
                val nombre = result.scanRecord?.deviceName
                trySend(result.device.aEquipo(nombre))
            }

            override fun onScanFailed(errorCode: Int) {
                close()
            }
        }
        try {
            escaner.startScan(null, ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), cb)
        } catch (_: SecurityException) {
            close()
        }
        awaitClose { runCatching { escaner.stopScan(cb) } }
    }

    /** Conecta y queda conectado (reintenta solo) hasta [desconectar]. */
    fun conectar(equipo: EquipoBaston) {
        prefs.edit().putString("direccion", equipo.direccion).putString("nombre", equipo.nombre)
            .putString("tipo", equipo.tipo.name).apply()
        quiereConectado = true
        val id = ++sesion
        conexion?.cancel()
        cerrarActual()
        conexion = alcance.launch { mantener(equipo, id) }
    }

    /** Al abrir la app: vuelve a conectar el último bastón, si hay uno y se puede. */
    fun reconectarUltimo() {
        val e = ultimoEquipo ?: return
        if (conexion?.isActive == true || !encendido || !tienePermisos()) return
        conectar(e)
    }

    /** Corta y olvida el bastón (no se reconecta solo). */
    fun desconectar() {
        quiereConectado = false
        sesion++
        prefs.edit().clear().apply()
        conexion?.cancel()
        cerrarActual()
        _estado.value = EstadoBaston.Desconectado()
    }

    /** Lecturas escritas a mano o por un bastón en modo teclado. */
    /** false si no se entendió o si es la misma lectura de hace menos de 3 segundos (no se repite). */
    fun entregarTexto(texto: String, dispositivo: String = "Teclado"): Boolean = entregar(texto, dispositivo)

    private fun entregar(texto: String, dispositivo: String): Boolean {
        val l = interpretarLectura(texto) ?: return false
        val nueva = synchronized(filtro) { filtro.nueva(l.clave, SystemClock.elapsedRealtime()) }
        if (nueva) _lecturas.tryEmit(LecturaBaston(l, dispositivo, Instant.now()))
        return nueva
    }

    private fun cerrarActual() {
        val abiertos = synchronized(sockets) { sockets.toList().also { sockets.clear() } }
        abiertos.forEach { runCatching { it.close() } }
        val conectados = synchronized(gatts) { gatts.toList().also { gatts.clear() } }
        conectados.forEach {
            try {
                it.disconnect()
                it.close()
            } catch (_: SecurityException) {
            }
        }
    }

    private fun vigente(id: Long) = quiereConectado && sesion == id

    /** Solo la sesión vigente cambia el estado que ve la pantalla. */
    private fun publicar(id: Long, e: EstadoBaston) {
        if (sesion == id) _estado.value = e
    }

    private suspend fun mantener(e: EquipoBaston, id: Long) {
        var espera = ESPERA_MIN_MS
        var primera = true
        var conectoAlgunaVez = false
        var fallidos = 0
        while (vigente(id)) {
            publicar(id, if (primera) EstadoBaston.Conectando(e.nombre) else EstadoBaston.Reconectando(e.nombre))
            val resultado = try {
                when (e.tipo) {
                    TipoEquipo.BLE -> sesionBle(e, id)
                    TipoEquipo.CLASICO -> sesionClasica(e, id)
                    // Si no se sabe, primero clásico (lo más común en bastones) y luego bajo consumo
                    else -> sesionClasica(e, id).takeIf { it != Sesion.NO_CONECTO } ?: sesionBle(e, id)
                }
            } catch (c: CancellationException) {
                throw c
            } catch (_: SecurityException) {
                if (sesion == id) quiereConectado = false
                publicar(id, EstadoBaston.Desconectado("Falta el permiso de Bluetooth. Dalo en Ajustes > Apps > Moncopulli."))
                return
            } catch (_: Exception) {
                Sesion.NO_CONECTO
            }
            if (!vigente(id)) break
            if (resultado == Sesion.SIN_DATOS) {
                // Conectó, pero ese equipo no manda lecturas por ninguna vía conocida: no insistir.
                if (sesion == id) quiereConectado = false
                publicar(id, EstadoBaston.Desconectado(
                    "${e.nombre} no envía lecturas por Bluetooth. Ponlo en modo teclado (HID) o usa su archivo CSV.",
                ))
                return
            }
            primera = false
            if (resultado == Sesion.CORTADA) {
                conectoAlgunaVez = true
                fallidos = 0
            } else if (!conectoAlgunaVez && ++fallidos >= MAX_INTENTOS_INICIALES) {
                // Nunca conectó (apagado, fuera de alcance o no es un bastón con puerto serie): no insistir
                if (sesion == id) quiereConectado = false
                publicar(id, EstadoBaston.Desconectado(
                    "No se pudo conectar con ${e.nombre}. Revisa que esté encendido y cerca. Si es un bastón en modo " +
                        "teclado, no hace falta conectarlo: solo pistolea.",
                ))
                return
            }
            espera = if (resultado == Sesion.CORTADA) ESPERA_MIN_MS else (espera * 2).coerceAtMost(ESPERA_MAX_MS)
            if (!encendido) publicar(id, EstadoBaston.Reconectando(e.nombre))
            delay(espera)
        }
    }

    private enum class Sesion { NO_CONECTO, CORTADA, SIN_DATOS }

    // ---------------------------------------------------------------------------------------------
    // Bluetooth clásico (SPP)
    // ---------------------------------------------------------------------------------------------
    @SuppressLint("MissingPermission")
    private suspend fun sesionClasica(e: EquipoBaston, id: Long): Sesion = withContext(Dispatchers.IO) {
        val ad = adaptador ?: return@withContext Sesion.NO_CONECTO
        if (!ad.isEnabled) return@withContext Sesion.NO_CONECTO
        val disp = ad.getRemoteDevice(e.direccion)
        ad.cancelDiscovery()
        val s = abrirSocket(disp, id) ?: return@withContext Sesion.NO_CONECTO
        // Si mientras conectaba se tocó Desconectar (o se eligió otro bastón), no se publica "Conectado"
        if (!isActive || !vigente(id)) {
            runCatching { s.close() }
            sockets.remove(s)
            return@withContext Sesion.NO_CONECTO
        }
        publicar(id, EstadoBaston.Conectado(e.nombre))
        val armador = ArmadorLineas()
        var vaciado: Job? = null
        val buffer = ByteArray(512)
        try {
            val entrada = s.inputStream
            while (isActive) {
                val n = entrada.read(buffer)
                if (n < 0) break
                if (n == 0) continue
                val lineas = synchronized(armador) { armador.agregar(String(buffer, 0, n, Charsets.ISO_8859_1)) }
                if (!vigente(id)) break // de una sesión anterior: no entrega nada
                lineas.forEach { entregar(it, e.nombre) }
                vaciado?.cancel()
                vaciado = alcance.launch {
                    delay(ESPERA_FIN_MS)
                    synchronized(armador) { armador.vaciar() }?.let { if (vigente(id)) entregar(it, e.nombre) }
                }
            }
        } catch (_: IOException) {
            // Se cortó o se cerró a propósito
        } finally {
            runCatching { s.close() }
            sockets.remove(s)
        }
        Sesion.CORTADA
    }

    @SuppressLint("MissingPermission")
    private fun abrirSocket(disp: BluetoothDevice, id: Long): BluetoothSocket? {
        // Seguro primero; algunos bastones solo aceptan el modo sin cifrar
        for (crear in listOf(disp::createRfcommSocketToServiceRecord, disp::createInsecureRfcommSocketToServiceRecord)) {
            val s = try {
                crear(UUID_SPP)
            } catch (_: IOException) {
                continue
            }
            // Visible antes de conectar: así Desconectar puede cortar un connect() que está esperando
            sockets.add(s)
            try {
                s.connect()
                return s
            } catch (_: IOException) {
                runCatching { s.close() }
                sockets.remove(s)
                if (!vigente(id)) return null
            }
        }
        return null
    }

    // ---------------------------------------------------------------------------------------------
    // Bluetooth de bajo consumo (BLE): se suscribe a todas las características que notifican
    // ---------------------------------------------------------------------------------------------
    @SuppressLint("MissingPermission")
    private suspend fun sesionBle(e: EquipoBaston, id: Long): Sesion {
        val ad = adaptador ?: return Sesion.NO_CONECTO
        if (!ad.isEnabled) return Sesion.NO_CONECTO
        val disp = ad.getRemoteDevice(e.direccion)
        val listo = CompletableDeferred<Sesion?>() // null = suscrito y recibiendo
        val fin = CompletableDeferred<Unit>()
        val armador = ArmadorLineas()
        var vaciado: Job? = null
        val cola = ArrayDeque<BluetoothGattDescriptor>()

        fun recibir(valor: ByteArray) {
            val lineas = synchronized(armador) { armador.agregar(String(valor, Charsets.ISO_8859_1)) }
            if (!vigente(id)) return
            lineas.forEach { entregar(it, e.nombre) }
            vaciado?.cancel()
            vaciado = alcance.launch {
                delay(ESPERA_FIN_MS)
                synchronized(armador) { armador.vaciar() }?.let { if (vigente(id)) entregar(it, e.nombre) }
            }
        }

        val cb = object : BluetoothGattCallback() {
            override fun onConnectionStateChange(g: BluetoothGatt, status: Int, nuevo: Int) {
                if (nuevo == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
                    g.discoverServices()
                } else if (nuevo == BluetoothProfile.STATE_DISCONNECTED || status != BluetoothGatt.GATT_SUCCESS) {
                    listo.complete(Sesion.NO_CONECTO)
                    fin.complete(Unit)
                }
            }

            override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
                if (status != BluetoothGatt.GATT_SUCCESS) {
                    g.disconnect()
                    return
                }
                for (s in g.services) {
                    if (esServicioEstandar(s.uuid)) continue
                    for (c in s.characteristics) {
                        val notifica = c.properties and BluetoothGattCharacteristic.PROPERTY_NOTIFY != 0
                        val indica = c.properties and BluetoothGattCharacteristic.PROPERTY_INDICATE != 0
                        if (!notifica && !indica) continue
                        if (!g.setCharacteristicNotification(c, true)) continue
                        c.getDescriptor(UUID_CCCD)?.let(cola::addLast)
                    }
                }
                if (cola.isEmpty()) {
                    listo.complete(Sesion.SIN_DATOS)
                    g.disconnect()
                    return
                }
                siguiente(g)
            }

            fun siguiente(g: BluetoothGatt) {
                val d = cola.removeFirstOrNull()
                if (d == null) {
                    listo.complete(null)
                    return
                }
                val notifica = d.characteristic.properties and BluetoothGattCharacteristic.PROPERTY_NOTIFY != 0
                val valor = if (notifica) BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE else BluetoothGattDescriptor.ENABLE_INDICATION_VALUE
                val ok = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    g.writeDescriptor(d, valor) == BluetoothStatusCodes.SUCCESS
                } else {
                    @Suppress("DEPRECATION")
                    d.value = valor
                    @Suppress("DEPRECATION")
                    g.writeDescriptor(d)
                }
                if (!ok) siguiente(g)
            }

            override fun onDescriptorWrite(g: BluetoothGatt, d: BluetoothGattDescriptor, status: Int) {
                siguiente(g)
            }

            override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic, valor: ByteArray) {
                recibir(valor)
            }

            // Android 12 o menos solo llama a esta versión (desde Android 13 llama a las dos)
            @Deprecated("Android 12 o menos")
            override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic) {
                @Suppress("DEPRECATION")
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) c.value?.let(::recibir)
            }
        }

        val g = disp.connectGatt(context, false, cb, BluetoothDevice.TRANSPORT_LE) ?: return Sesion.NO_CONECTO
        gatts.add(g)
        try {
            val problema = withTimeoutOrNull(TIEMPO_CONEXION_MS) { listo.await() } ?: Sesion.NO_CONECTO
            if (problema != null) return problema
            if (!vigente(id)) return Sesion.NO_CONECTO
            publicar(id, EstadoBaston.Conectado(e.nombre))
            fin.await()
            return Sesion.CORTADA
        } finally {
            vaciado?.cancel()
            runCatching {
                g.disconnect()
                g.close()
            }
            gatts.remove(g)
        }
    }

    @SuppressLint("MissingPermission")
    private fun BluetoothDevice.aEquipo(nombreAnuncio: String?): EquipoBaston {
        val n = try {
            name
        } catch (_: SecurityException) {
            null
        }
        val t = when (type) {
            BluetoothDevice.DEVICE_TYPE_CLASSIC -> TipoEquipo.CLASICO
            BluetoothDevice.DEVICE_TYPE_LE -> TipoEquipo.BLE
            BluetoothDevice.DEVICE_TYPE_DUAL -> TipoEquipo.DUAL
            else -> TipoEquipo.DESCONOCIDO
        }
        return EquipoBaston(address, n?.takeIf { it.isNotBlank() } ?: nombreAnuncio?.takeIf { it.isNotBlank() } ?: address, t)
    }

    companion object {
        /** Permisos que se piden al usuario (según la versión de Android). */
        val PERMISOS: Array<String> = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            arrayOf(Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN)
        } else {
            arrayOf(Manifest.permission.ACCESS_FINE_LOCATION)
        }

        private val UUID_SPP: UUID = UUID.fromString("00001101-0000-1000-8000-00805f9b34fb")
        private val UUID_CCCD: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
        private const val ESPERA_FIN_MS = 300L
        private const val ESPERA_MIN_MS = 2_000L
        private const val ESPERA_MAX_MS = 30_000L
        private const val TIEMPO_CONEXION_MS = 15_000L
        private const val MAX_INTENTOS_INICIALES = 4
    }
}

/** Servicios estándar (nombre, batería, información…): no traen lecturas. */
internal fun esServicioEstandar(uuid: UUID): Boolean {
    val texto = uuid.toString().lowercase()
    if (!texto.endsWith("-0000-1000-8000-00805f9b34fb")) return false
    val corto = texto.substring(4, 8).toInt(16)
    // 0x1800 Acceso genérico, 0x1801 Atributos, 0x180A Información, 0x180F Batería, 0x1805 Hora
    return corto in setOf(0x1800, 0x1801, 0x1805, 0x180A, 0x180F)
}
