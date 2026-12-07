package cl.moncopulli.app.ui.theme

import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

// Paleta v3 (2026-12): pensada para leerse al sol. Texto y avisos con contraste de 7:1 o más; bordes de 3:1 o
// más para que tarjetas y campos se vean. El verde queda solo en botones, lo seleccionado y la marca.
// Hay versión clara (día) y oscura (noche); la app sigue el modo del teléfono.

@Immutable
data class ColoresMonco(
    val fondo: Color,            // fondo de pantalla
    val superficie: Color,       // tarjetas y diálogos
    val superficieSuave: Color,  // campos de búsqueda, filas secundarias
    val borde: Color,            // bordes de tarjetas y campos (≥ 3:1)
    val texto: Color,
    val textoSecundario: Color,  // ≥ 7:1 sobre superficie y fondo
    val principal: Color,        // botones y acentos
    val sobrePrincipal: Color,   // texto sobre principal
    val principalSuave: Color,   // pestaña activa, chips seleccionados
    val sobrePrincipalSuave: Color,
    val urgente: Color,          // SOLO lo atrasado o urgente
    val urgenteFondo: Color,
    val advertencia: Color,      // stock bajo y resguardo de leche
    val advertenciaFondo: Color,
    val info: Color,             // por enviar, programada
    val infoFondo: Color,
)

val ColoresClaros = ColoresMonco(
    fondo = Color(0xFFECEFEA),
    superficie = Color(0xFFFFFFFF),
    superficieSuave = Color(0xFFE3E8E1),
    borde = Color(0xFF7A857C),
    texto = Color(0xFF0E1611),
    textoSecundario = Color(0xFF3B463E),
    principal = Color(0xFF1B5534),
    sobrePrincipal = Color(0xFFFFFFFF),
    principalSuave = Color(0xFFD5E8DB),
    sobrePrincipalSuave = Color(0xFF0F3520),
    urgente = Color(0xFF93120B),
    urgenteFondo = Color(0xFFFDE7E4),
    advertencia = Color(0xFF6B4500),
    advertenciaFondo = Color(0xFFFFEFC2),
    info = Color(0xFF1D4F80),
    infoFondo = Color(0xFFE1ECF8),
)

val ColoresOscuros = ColoresMonco(
    fondo = Color(0xFF0F1210),
    superficie = Color(0xFF1A1E1B),
    superficieSuave = Color(0xFF252A26),
    borde = Color(0xFF7F8A81),
    texto = Color(0xFFEEF2EC),
    textoSecundario = Color(0xFFC4CCC5),
    principal = Color(0xFF8FD4A9),
    sobrePrincipal = Color(0xFF08301A),
    principalSuave = Color(0xFF1F4A33),
    sobrePrincipalSuave = Color(0xFFCDEBD8),
    urgente = Color(0xFFFFB4AB),
    urgenteFondo = Color(0xFF4A1410),
    advertencia = Color(0xFFF2C14E),
    advertenciaFondo = Color(0xFF3D2E00),
    info = Color(0xFFA9CBF2),
    infoFondo = Color(0xFF12304F),
)

/** Colores del modo actual (lo fija MoncopulliTheme). */
val LocalColoresMonco = staticCompositionLocalOf { ColoresClaros }

// Accesos cortos para las pantallas: cambian solos entre modo claro y oscuro.
val Urgente: Color @Composable @ReadOnlyComposable get() = LocalColoresMonco.current.urgente
val UrgenteFondo: Color @Composable @ReadOnlyComposable get() = LocalColoresMonco.current.urgenteFondo
val Advertencia: Color @Composable @ReadOnlyComposable get() = LocalColoresMonco.current.advertencia
val AdvertenciaFondo: Color @Composable @ReadOnlyComposable get() = LocalColoresMonco.current.advertenciaFondo
val Info: Color @Composable @ReadOnlyComposable get() = LocalColoresMonco.current.info
val InfoFondo: Color @Composable @ReadOnlyComposable get() = LocalColoresMonco.current.infoFondo
val Principal: Color @Composable @ReadOnlyComposable get() = LocalColoresMonco.current.principal
val SobrePrincipal: Color @Composable @ReadOnlyComposable get() = LocalColoresMonco.current.sobrePrincipal

// Marca: encabezado de la pantalla de inicio de sesión. Fijo en ambos modos (verde oscuro con texto blanco, 8,8:1).
val MarcaVerde = Color(0xFF1B5534)
val MarcaVerdeOscuro = Color(0xFF103B23)
val SobreMarca = Color(0xFFFFFFFF)
