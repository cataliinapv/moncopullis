package cl.moncopulli.app.data.lector

/**
 * Junta los trozos que llegan por Bluetooth y entrega líneas completas (fin de lectura: CR, LF o ETX, según la
 * marca). Lo que queda sin fin de línea se entrega con [vaciar] tras una pausa (bastones que no mandan salto).
 */
class ArmadorLineas {
    private val buffer = StringBuilder()

    fun agregar(trozo: String): List<String> {
        buffer.append(trozo)
        val partes = buffer.split('\r', '\n', '\u0003')
        buffer.clear()
        buffer.append(partes.last())
        if (buffer.length > 500) buffer.delete(0, buffer.length - 200)
        return partes.dropLast(1).filter { it.isNotBlank() }
    }

    /** Lo acumulado sin fin de línea (o null si no hay nada). */
    fun vaciar(): String? {
        val resto = buffer.toString()
        buffer.clear()
        return resto.takeIf { it.isNotBlank() }
    }

    val hayPendiente: Boolean get() = buffer.isNotBlank()
}

/** Evita registrar dos veces la misma lectura si el bastón la repite en pocos segundos. */
class FiltroRepetidas(private val ventanaMs: Long = 3_000) {
    private var ultima = ""
    private var cuando = Long.MIN_VALUE / 2

    fun nueva(clave: String, ahoraMs: Long): Boolean {
        if (clave == ultima && ahoraMs - cuando < ventanaMs) return false
        ultima = clave
        cuando = ahoraMs
        return true
    }
}
