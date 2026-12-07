package cl.moncopulli.app.data.lector

import java.time.LocalDateTime

/**
 * Interpreta lo que entrega un bastón lector (o lo que se escribe a mano): chip electrónico y/o DIIO.
 * Misma lógica y mismas pruebas que el panel (panel/src/lib/lectura.ts).
 *
 * Chip (ISO 11784/11785, FDX-B y HDX): 3 dígitos de país o fabricante + 12 de número = 15 dígitos. Se aceptan:
 *   982000123456789 · 982 000123456789 · 982.000123456789 · 982-000123456789 · 982_000123456789,
 *   con prefijos o sufijos de la marca ("LA ", "EID:", "TAG=", fecha, peso…), y hexadecimal 3+10 ("3D6.00075BCD15").
 * DIIO visual (arete): 9 dígitos.
 */
data class Lectura(
    val chip: String?,   // 15 dígitos
    val diio: String?,   // 9 dígitos
    val texto: String,   // tal como llegó (recortado), para el historial
) {
    /** Lo que identifica la lectura (para no repetirla). */
    val clave: String get() = chip ?: diio ?: texto
}

private const val MAX_NACIONAL = 274_877_906_943L // 2^38 - 1: máximo de la norma
private const val MAX_TEXTO = 200

private val DECIMAL = Regex("(?<!\\d)(\\d{3})[\\s._-]?(\\d{12})(?!\\d)")
private val HEXADECIMAL = Regex("(?<![0-9A-F])([0-9A-F]{3})[\\s._-]?([0-9A-F]{10})(?![0-9A-F])")
private val DIIO = Regex("(?<!\\d)(\\d{9})(?!\\d)")
private val CONTROL = Regex("[\\u0000-\\u001f\\u007f]+")

private fun decimal(t: String): String? {
    val m = DECIMAL.find(t) ?: return null
    val nacional = m.groupValues[2].toLong()
    return if (nacional <= MAX_NACIONAL) m.groupValues[1] + m.groupValues[2] else null
}

private fun hexadecimal(t: String): String? {
    val m = HEXADECIMAL.find(t.uppercase()) ?: return null
    val a = m.groupValues[1]
    val b = m.groupValues[2]
    if ((a + b).none { it in 'A'..'F' }) return null // sin letras es decimal
    val pais = a.toInt(16)
    val nacional = b.toLong(16)
    if (pais > 999 || nacional > MAX_NACIONAL) return null
    return pais.toString().padStart(3, '0') + nacional.toString().padStart(12, '0')
}

/** null si en el texto no hay un chip ni un DIIO reconocible. */
fun interpretarLectura(entrada: String): Lectura? {
    // Los bastones mandan caracteres de control (STX/ETX, CR, LF) alrededor del número
    val texto = entrada.replace(CONTROL, " ").trim().take(MAX_TEXTO)
    if (texto.isEmpty()) return null
    (decimal(texto) ?: hexadecimal(texto))?.let { return Lectura(it, null, texto) }
    return DIIO.find(texto)?.let { Lectura(null, it.groupValues[1], texto) }
}

/** "982 000123456789". */
fun formatoChip(chip: String): String = if (chip.length == 15) "${chip.take(3)} ${chip.drop(3)}" else chip

// ---------------------------------------------------------------------------------------------
// CSV exportado por el bastón
// ---------------------------------------------------------------------------------------------
data class FilaCsv(val lectura: Lectura, val fecha: LocalDateTime?, val linea: Int)

private val FECHA_ISO = Regex("^(\\d{4})-(\\d{2})-(\\d{2})(?:[ T](\\d{1,2}):(\\d{2})(?::(\\d{2}))?)?")
private val FECHA_CL = Regex("^(\\d{1,2})[/.-](\\d{1,2})[/.-](\\d{4})(?:[ T,]+(\\d{1,2}):(\\d{2})(?::(\\d{2}))?)?")

/** Fecha en formatos comunes: 2026-12-07 14:30, 07/12/2026 14:30(:15). Día antes que mes. */
fun leerFecha(texto: String): LocalDateTime? {
    val t = texto.trim()
    FECHA_ISO.find(t)?.let { m ->
        val g = m.groupValues
        return armar(g[1].toInt(), g[2].toInt(), g[3].toInt(), g[4], g[5], g[6])
    }
    FECHA_CL.find(t)?.let { m ->
        val g = m.groupValues
        return armar(g[3].toInt(), g[2].toInt(), g[1].toInt(), g[4], g[5], g[6])
    }
    return null
}

private fun armar(a: Int, mes: Int, d: Int, h: String, mi: String, s: String): LocalDateTime? = runCatching {
    LocalDateTime.of(a, mes, d, h.toIntOrNull() ?: 0, mi.toIntOrNull() ?: 0, s.toIntOrNull() ?: 0)
}.getOrNull()

private fun separador(linea: String): Char =
    listOf(';', ',', '\t', '|').maxByOrNull { c -> linea.count { it == c } }?.takeIf { c -> linea.contains(c) } ?: ','

/** En cada fila busca la celda con un chip (o DIIO) y, si hay, una con fecha. Hasta [maxFilas]. */
fun leerCsvBaston(contenido: String, maxFilas: Int = 5000): List<FilaCsv> {
    val lineas = contenido.removePrefix("﻿").split(Regex("\\r\\n|\\n|\\r"))
    val sep = separador(lineas.firstOrNull { it.isNotBlank() } ?: "")
    val filas = mutableListOf<FilaCsv>()
    for ((i, linea) in lineas.withIndex()) {
        if (filas.size >= maxFilas) break
        val celdas = linea.split(sep).map { it.trim().removeSurrounding("\"").trim() }
        val lectura = celdas.firstNotNullOfOrNull { c -> if (leerFecha(c) != null) null else interpretarLectura(c) } ?: continue
        filas += FilaCsv(lectura, celdas.firstNotNullOfOrNull { leerFecha(it) }, i + 1)
    }
    return filas
}
