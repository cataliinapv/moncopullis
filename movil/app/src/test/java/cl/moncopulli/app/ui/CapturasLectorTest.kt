package cl.moncopulli.app.ui

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import cl.moncopulli.app.data.lector.Abuelos
import cl.moncopulli.app.data.lector.AnimalCorto
import cl.moncopulli.app.data.lector.DatosAnimal
import cl.moncopulli.app.data.lector.DosisFicha
import cl.moncopulli.app.data.lector.EquipoBaston
import cl.moncopulli.app.data.lector.EstadoBaston
import cl.moncopulli.app.data.lector.Ficha
import cl.moncopulli.app.data.lector.Lectura
import cl.moncopulli.app.data.lector.LecturaFicha
import cl.moncopulli.app.data.lector.PendienteFicha
import cl.moncopulli.app.data.lector.TipoEquipo
import cl.moncopulli.app.data.lector.TratamientoFicha
import cl.moncopulli.app.ui.inicio.ResumenDia
import cl.moncopulli.app.ui.lector.AccionesLector
import cl.moncopulli.app.ui.lector.ContenidoLector
import cl.moncopulli.app.ui.lector.FilaSesion
import cl.moncopulli.app.ui.lector.LectorUi
import cl.moncopulli.app.ui.lector.Resultado
import cl.moncopulli.app.ui.lector.ResumenCsv
import cl.moncopulli.app.ui.navegacion.BarraInferior
import cl.moncopulli.app.ui.navegacion.BotonLectorFlotante
import cl.moncopulli.app.ui.navegacion.ChipConexion
import cl.moncopulli.app.ui.navegacion.Pestana
import cl.moncopulli.app.ui.navegacion.TituloBarra
import cl.moncopulli.app.ui.theme.MoncopulliTheme
import java.io.File
import java.time.Instant
import java.time.OffsetDateTime
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Capturas del lector de bastón (beta) en distintos teléfonos Android, modo claro y oscuro y letra grande.
 * Salida: app/build/capturas/lector_*.png. Ejecutar: ./gradlew testDebugUnitTest --tests "*CapturasLectorTest*"
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35])
class CapturasLectorTest {

    @get:Rule val regla = createAndroidComposeRule<ComponentActivity>()

    private fun guardar(nombre: String, contenido: @Composable () -> Unit) {
        regla.setContent { MoncopulliTheme { contenido() } }
        regla.waitForIdle()
        val v = regla.activity.window.decorView
        val bmp = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888)
        v.draw(android.graphics.Canvas(bmp))
        val dir = File("build/capturas").apply { mkdirs() }
        File(dir, "lector_$nombre.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @OptIn(ExperimentalMaterial3Api::class)
    @Composable
    private fun Marco(titulo: String, beta: Boolean, pestana: Pestana?, boton: Boolean, contenido: @Composable () -> Unit) {
        Scaffold(
            topBar = {
                TopAppBar(
                    title = { TituloBarra(titulo, beta) },
                    colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
                    actions = { ChipConexion(enLinea = true, pendientes = 0, onClick = {}) },
                )
            },
            bottomBar = { BarraInferior(pestana, 0, 0) {} },
            floatingActionButton = { if (boton) BotonLectorFlotante {} },
            containerColor = MaterialTheme.colorScheme.background,
        ) { p -> Box(Modifier.padding(p).fillMaxSize()) { contenido() } }
    }

    private fun corto(id: Long, diio: String, categoria: String, sexo: String) =
        AnimalCorto(id, diio, null, categoria, sexo, "2022-03-10")

    private val ficha = Ficha(
        animal = DatosAnimal(5, "123456789", "982000123456789", "VACA", "HEMBRA", "LACTANCIA", "2021-08-15"),
        resguardoHasta = OffsetDateTime.now().plusDays(3).toString(),
        madre = corto(2, "111222333", "VACA", "HEMBRA"),
        padre = corto(3, "444555666", "TORO", "MACHO"),
        abuelos = Abuelos(materna = corto(1, "777888999", "VACA", "HEMBRA"), maternoExterno = "Pajuela Holstein 123"),
        crias = listOf(AnimalCorto(8, "987654321", null, "TERNERO", "HEMBRA", "2026-09-01")),
        tratamientos = listOf(TratamientoFicha(1, "2026-12-05T13:00:00Z", "Mastitis", pendientes = 1, medicamentos = "Oxitetraciclina")),
        dosis = listOf(DosisFicha("2026-12-05T13:00:00Z", "Oxitetraciclina", 10.0, "ML", "A-22", "Omar Operario")),
        pendientes = listOf(PendienteFicha(9, "2026-12-08T13:00:00Z", "Oxitetraciclina", 10.0, "ML")),
        lecturas = listOf(LecturaFicha(Instant.now().toString(), "APPMOVIL", "Bastón Allflex", "Ana Admin")),
    )

    private val sesion = listOf(
        FilaSesion(2, Instant.now(), "Chip 982 000123456789", "DIIO 123456789 · Vaca", 5),
        FilaSesion(1, Instant.now().minusSeconds(40), "Chip 982 000987654321", "No registrado", null),
    )

    private val conectado = LectorUi(
        estado = EstadoBaston.Conectado("Allflex RS420"), encendido = true, permisos = true,
        resultado = Resultado.Encontrado(ficha), sesion = sesion,
    )

    // Como la captura que mandaste: falta dar permiso de Bluetooth
    @Config(qualifiers = "w320dp-h640dp-xhdpi")
    @Test fun a_chico_permiso() = guardar("a_320_permiso") {
        Marco("Lector", beta = true, pestana = null, boton = false) { ContenidoLector(LectorUi(), AccionesLector()) }
    }

    @Config(qualifiers = "w412dp-h915dp-xxhdpi")
    @Test fun b_pixel_ficha() = guardar("b_412_ficha") {
        Marco("Lector", beta = true, pestana = null, boton = false) { ContenidoLector(conectado, AccionesLector()) }
    }

    @Config(qualifiers = "w360dp-h800dp-night-xxhdpi")
    @Test fun c_galaxy_noche() = guardar("c_360_noche") {
        Marco("Lector", beta = true, pestana = null, boton = false) {
            ContenidoLector(
                LectorUi(
                    encendido = true, permisos = true,
                    emparejados = listOf(EquipoBaston("00:11", "Allflex RS420", TipoEquipo.CLASICO), EquipoBaston("00:22", "Tru-Test XRS2i", TipoEquipo.DUAL)),
                    resultado = Resultado.Nuevo("982000123456789", null), pendientes = 3,
                ),
                AccionesLector(),
            )
        }
    }

    @Config(qualifiers = "w360dp-h800dp-xxhdpi", fontScale = 1.3f)
    @Test fun d_letra_grande_csv() = guardar("d_360_letra_grande") {
        Marco("Lector", beta = true, pestana = null, boton = false) {
            ContenidoLector(
                LectorUi(
                    estado = EstadoBaston.Reconectando("Allflex RS420"), encendido = true, permisos = true,
                    csv = ResumenCsv(
                        "sesion_lunes.csv", 120, 98,
                        listOf(Lectura("982000111111111", null, "982000111111111")), false,
                        listOf("982000123456700" to corto(4, "123456700", "VAQUILLA", "HEMBRA")),
                    ),
                ),
                AccionesLector(),
            )
        }
    }

    // El botón flotante con su etiqueta Beta sobre otra pestaña
    @Config(qualifiers = "w320dp-h640dp-xhdpi")
    @Test fun e_boton_en_inicio() = guardar("e_320_boton") {
        Marco(Pestana.INICIO.etiqueta, beta = false, pestana = Pestana.INICIO, boton = true) {
            ResumenDia("lunes, 7 de diciembre", 4, 1, false)
        }
    }
}
