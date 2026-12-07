package cl.moncopulli.app.data.lector

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ArmadorLineasTest {
    @Test
    fun armaLineasConTrozosSueltos() {
        val a = ArmadorLineas()
        assertEquals(emptyList<String>(), a.agregar("982 0001234"))
        assertEquals(listOf("982 000123456789"), a.agregar("56789\r\n982 000"))
        assertEquals(listOf("982 000123456790"), a.agregar("123456790\u0003"))
        assertNull(a.vaciar())
    }

    @Test
    fun sinSaltoDeLineaQuedaPendiente() {
        val a = ArmadorLineas()
        assertEquals(emptyList<String>(), a.agregar("982000123456789"))
        assertTrue(a.hayPendiente)
        assertEquals("982000123456789", a.vaciar())
        assertFalse(a.hayPendiente)
    }

    @Test
    fun filtroIgnoraRepetidasEnTresSegundos() {
        val f = FiltroRepetidas(3_000)
        assertTrue(f.nueva("a", 0))
        assertFalse(f.nueva("a", 1_000))
        assertTrue(f.nueva("b", 1_500))
        assertTrue(f.nueva("a", 1_600))
        assertTrue(f.nueva("a", 5_000))
    }
}
