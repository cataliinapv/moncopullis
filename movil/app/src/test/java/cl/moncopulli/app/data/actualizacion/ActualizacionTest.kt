package cl.moncopulli.app.data.actualizacion

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ActualizacionTest {
    private val apk = "https://github.com/cataliinapv/moncopullis/releases/download/v1.2/moncopulli.apk"

    @Test
    fun leeElVersionJsonDelFlujoDePublicacion() {
        val v = leerVersionPublicada("""{"version_code":105,"version_name":"1.2","apk_url":"$apk","extra":1}""")
        assertEquals(105, v?.versionCode)
        assertEquals("1.2", v?.versionName)
    }

    @Test
    fun rechazaEnlacesDeOtroSitioOJsonMalo() {
        assertNull(leerVersionPublicada("""{"version_code":105,"version_name":"1.2","apk_url":"https://otro.sitio/app.apk"}"""))
        assertNull(leerVersionPublicada("""{"version_code":0,"version_name":"1.2","apk_url":"$apk"}"""))
        assertNull(leerVersionPublicada("no es json"))
    }

    @Test
    fun soloAvisaSiLaPublicadaEsMasNueva() {
        val v = VersionPublicada(105, "1.2", apk)
        assertTrue(hayActualizacion(104, v))
        assertFalse(hayActualizacion(105, v))
        assertFalse(hayActualizacion(200, v))
        assertFalse(hayActualizacion(1, null))
    }
}
