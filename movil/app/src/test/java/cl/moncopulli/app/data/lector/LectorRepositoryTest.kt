package cl.moncopulli.app.data.lector

import cl.moncopulli.app.ui.lector.Resultado
import cl.moncopulli.app.ui.lector.diioInicial
import cl.moncopulli.app.ui.lector.edad
import java.time.LocalDate
import java.util.UUID
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LectorRepositoryTest {
    private fun json(t: String) = Json.parseToJsonElement(t) as JsonObject

    @Test
    fun encontradoTraeLaFichaCompleta() {
        val r = leerBusqueda(json("""
            {"estado":"encontrado","chip":"982000123456789","diio":null,"ficha":{
              "animal":{"id":7,"diio":"123456789","chip":"982000123456789","categoria":"VACA","sexo":"HEMBRA",
                        "propietario":null,"columna_nueva":1},
              "resguardo_hasta":"2026-12-08T10:00:00-03:00",
              "madre":{"id":3,"diio":"111111111","categoria":"VACA","de_baja":false},"padre":null,
              "abuelos":{"materna":null,"materno":null,"materno_externo":"Pajuela X","paterna":null,"paterno":null,"paterno_externo":null},
              "crias":[],"tratamientos":[],"pendientes":[],
              "dosis":[{"fecha":"2026-12-01T08:00:00-03:00","medicamento":"Oxitetraciclina","cantidad":12.5,"unidad":"ML","lote":null,"por":"Ana"}],
              "lecturas":[]}}
        """))
        r as ResultadoBusqueda.Encontrado
        assertEquals(7L, r.ficha.animal.id)
        assertEquals("111111111", r.ficha.madre?.diio)
        assertEquals("Pajuela X", r.ficha.abuelos.maternoExterno)
        assertEquals(12.5, r.ficha.dosis.single().cantidad, 0.0)
    }

    @Test
    fun sugeridoYNuevo() {
        val s = leerBusqueda(json("""{"estado":"sugerido","chip":"982000123456789","diio":null,
            "sugerido":{"id":5,"diio":"123456789","chip":null,"categoria":"TORO","sexo":"MACHO","de_baja":false}}"""))
        s as ResultadoBusqueda.Sugerido
        assertEquals("982000123456789", s.chip)
        assertEquals(5L, s.animal.id)
        val n = leerBusqueda(json("""{"estado":"nuevo","chip":null,"diio":"123456789","diio_sugerido":null}"""))
        n as ResultadoBusqueda.Nuevo
        assertNull(n.chip)
        assertEquals("123456789", n.diio)
    }

    @Test
    fun diioPropuestoUsaElLeidoOElFinalDelChip() {
        assertEquals("123456789", diioPropuesto("982000123456789", null))
        assertEquals("555555555", diioPropuesto(null, "555555555"))
        assertNull(diioPropuesto(null, null))
    }

    @Test
    fun serviciosEstandarSeIgnoran() {
        assertTrue(esServicioEstandar(UUID.fromString("0000180f-0000-1000-8000-00805f9b34fb"))) // batería
        assertTrue(esServicioEstandar(UUID.fromString("00001800-0000-1000-8000-00805f9b34fb")))
        assertFalse(esServicioEstandar(UUID.fromString("0000ffe0-0000-1000-8000-00805f9b34fb"))) // HM-10
        assertFalse(esServicioEstandar(UUID.fromString("6e400001-b5a3-f393-e0a9-e50e24dcca9e"))) // Nordic UART
    }

    @Test
    fun edadEnPalabras() {
        val hoy = LocalDate.of(2026, 12, 7)
        assertEquals("3 años y 2 meses", edad(LocalDate.of(2023, 10, 1), hoy))
        assertEquals("5 meses", edad(LocalDate.of(2026, 7, 1), hoy))
        assertEquals("1 año", edad(LocalDate.of(2025, 12, 7), hoy))
        assertEquals("6 días", edad(LocalDate.of(2026, 12, 1), hoy))
        assertNull(edad(LocalDate.of(2027, 1, 1), hoy))
    }

    @Test
    fun noEsEsteNoProponeElDiioDescartado() {
        assertEquals("123456789", diioInicial(Resultado.Nuevo("982000123456789", null)))
        assertEquals("", diioInicial(Resultado.Nuevo("982000123456789", null, proponerDiio = false)))
    }
}
