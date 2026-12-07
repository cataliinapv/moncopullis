package cl.moncopulli.app.data.dosis

import cl.moncopulli.app.data.inventario.LoteStock
import cl.moncopulli.app.data.inventario.MedicamentoStock
import java.time.LocalDate
import java.time.OffsetDateTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ReglasAplicacionTest {
    // 7 de diciembre de 2026, 10:00 en Chile (UTC-3 en verano)
    private val ahora = OffsetDateTime.parse("2026-12-07T10:00:00-03:00")
    private val hoy = LocalDate.of(2026, 12, 7)

    @Test
    fun revisarFechaDistingueHoyOtroDiaAntiguaYFutura() {
        assertEquals(RevisionFecha.HOY, revisarFecha(null, ahora))
        assertEquals(RevisionFecha.HOY, revisarFecha(OffsetDateTime.parse("2026-12-07T00:10:00-03:00"), ahora))
        assertEquals(RevisionFecha.FUTURA, revisarFecha(ahora.plusMinutes(30), ahora))
        assertEquals(RevisionFecha.HOY, revisarFecha(ahora.plusMinutes(3), ahora))
        assertEquals(RevisionFecha.OTRO_DIA, revisarFecha(OffsetDateTime.parse("2026-12-06T23:50:00-03:00"), ahora))
        assertEquals(RevisionFecha.OTRO_DIA, revisarFecha(ahora.minusDays(7).plusMinutes(1), ahora))
        assertEquals(RevisionFecha.ANTIGUA, revisarFecha(ahora.minusDays(7).minusMinutes(1), ahora))
        // El error típico: el año anterior
        assertEquals(RevisionFecha.ANTIGUA, revisarFecha(ahora.minusYears(1), ahora))
    }

    @Test
    fun revisarFechaUsaElDiaDeChileAunqueVengaEnUtc() {
        // 02:00 UTC del 7 = 23:00 del 6 en Chile: no es hoy
        assertEquals(RevisionFecha.OTRO_DIA, revisarFecha(OffsetDateTime.parse("2026-12-07T02:00:00Z"), ahora))
    }

    private fun lote(id: Long, vence: String, stock: Double) = LoteStock(id, "L$id", LocalDate.parse(vence), stock)
    private val med = MedicamentoStock(
        id = 1, nombre = "OXI", principioActivo = null, unidad = "ML", stockActual = 0.0, stockMinimo = 0.0,
        lotes = listOf(lote(3, "2028-06-30", 50.0), lote(1, "2027-01-31", 20.0), lote(2, "2026-12-01", 99.0), lote(4, "2027-03-01", 1.0)),
    )

    @Test
    fun lotesQueAlcanzanSacaVencidosYSinStockYOrdenaPorVencimiento() {
        assertEquals(listOf(1L, 3L), lotesQueAlcanzan(med, 5.0, hoy, hoy).map { it.id })
        assertEquals(listOf(3L), lotesQueAlcanzan(med, 30.0, hoy, hoy).map { it.id })
        assertTrue(lotesQueAlcanzan(med, null, hoy, hoy).isEmpty())
        assertTrue(lotesQueAlcanzan(null, 5.0, hoy, hoy).isEmpty())
        // Una fecha pasada no hace vigente un lote ya vencido hoy (misma regla que el servidor)
        assertEquals(listOf(1L, 3L), lotesQueAlcanzan(med, 5.0, LocalDate.of(2026, 11, 30), hoy).map { it.id })
    }

    @Test
    fun loteParaEnviarSoloCuandoHayParaElegir() {
        val dos = lotesQueAlcanzan(med, 5.0, hoy, hoy)
        assertNull(loteParaEnviar(emptyList(), null))
        assertNull(loteParaEnviar(dos.take(1), 1L))
        assertEquals(1L, loteParaEnviar(dos, null))   // por defecto, el que vence primero
        assertEquals(3L, loteParaEnviar(dos, 3L))
        assertEquals(1L, loteParaEnviar(dos, 99L))    // el elegido ya no alcanza: vuelve al primero
    }
}
