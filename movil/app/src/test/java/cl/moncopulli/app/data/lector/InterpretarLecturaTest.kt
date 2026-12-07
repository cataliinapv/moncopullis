package cl.moncopulli.app.data.lector

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Mismos casos que panel/src/lib/lectura.test.ts. */
class InterpretarLecturaTest {
    private val chip = "982000123456789"

    @Test
    fun leeElChipEnLosFormatosDeLasDistintasMarcas() {
        listOf(
            "982000123456789", "982 000123456789", "982.000123456789", "982-000123456789", "982_000123456789",
            "LA 982 000123456789", "EID:982000123456789\r\n", "TAG=982000123456789;", "R982000123456789",
            "07/12/2026 10:15:00 982 000123456789 450kg", "\u0002982000123456789\u0003",
        ).forEach { assertEquals(it, chip, interpretarLectura(it)?.chip) }
    }

    @Test
    fun convierteHexadecimal() {
        assertEquals(chip, interpretarLectura("3D6.00075BCD15")?.chip)
        assertEquals(chip, interpretarLectura("3d6 00075bcd15")?.chip)
    }

    @Test
    fun reconoceDiio() {
        assertEquals(Lectura(null, "123456789", "123456789"), interpretarLectura("123456789"))
        assertEquals("123456789", interpretarLectura(" DIIO 123456789 ")?.diio)
    }

    @Test
    fun rechazaLoQueNoEsChipNiDiio() {
        listOf("", "hola", "12345", "98200012345678", "9820001234567890", "1234567890", "982 999999999999")
            .forEach { assertNull(it, interpretarLectura(it)) }
    }

    @Test
    fun formatoChipSeparaPaisYNumero() = assertEquals("982 000123456789", formatoChip(chip))

    @Test
    fun leeCsvDeDistintasMarcas() {
        val a = leerCsvBaston("Date,Time,EID,VID,Weight\n07/12/2026,10:15,982 000123456789,V1,450\n07/12/2026,10:16,982 000123456790,,\n")
        assertEquals(listOf(chip, "982000123456790"), a.map { it.lectura.chip })
        assertEquals(7, a[0].fecha?.dayOfMonth)
        assertEquals(12, a[0].fecha?.monthValue)
        val b = leerCsvBaston("EID;Fecha\r\n982000123456789;2026-12-07 10:15\r\n\r\nsin chip;2026-12-07\r\n")
        assertEquals(1, b.size)
        assertEquals(10, b[0].fecha?.hour)
        assertEquals("152000999002403", leerCsvBaston("\"Tag Number\"\t\"Session\"\n\"152000999002403\"\t\"S1\"\n")[0].lectura.chip)
        assertEquals("123456789", leerCsvBaston("20261207,123456789")[0].lectura.diio)
    }

    @Test
    fun fechas() {
        assertEquals(7, leerFecha("2026-12-07")?.dayOfMonth)
        assertEquals(8, leerFecha("07/12/2026 08:05")?.hour)
        assertNull(leerFecha("31/02/2026"))
        assertNull(leerFecha("hola"))
    }
}
