package cl.moncopulli.app.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.unit.dp

private fun esquema(c: ColoresMonco, oscuro: Boolean): ColorScheme {
    val base = if (oscuro) darkColorScheme() else lightColorScheme()
    return base.copy(
        primary = c.principal,
        onPrimary = c.sobrePrincipal,
        primaryContainer = c.principalSuave,
        onPrimaryContainer = c.sobrePrincipalSuave,
        secondary = c.principal,
        onSecondary = c.sobrePrincipal,
        secondaryContainer = c.principalSuave,   // indicador de la pestaña activa y chips seleccionados
        onSecondaryContainer = c.sobrePrincipalSuave,
        tertiary = c.info,
        onTertiary = c.superficie,
        tertiaryContainer = c.infoFondo,
        onTertiaryContainer = c.info,
        background = c.fondo,
        onBackground = c.texto,
        surface = c.superficie,
        onSurface = c.texto,
        surfaceVariant = c.superficieSuave,
        onSurfaceVariant = c.textoSecundario,
        surfaceTint = c.superficie,              // sin tinte verde en superficies elevadas
        surfaceBright = c.superficie,
        surfaceDim = c.fondo,
        surfaceContainerLowest = c.superficie,
        surfaceContainerLow = c.superficie,
        surfaceContainer = c.superficie,
        surfaceContainerHigh = c.superficie,     // diálogos y menús
        surfaceContainerHighest = c.superficieSuave,
        outline = c.borde,                       // bordes de tarjetas y campos: visibles al sol (≥ 3:1)
        outlineVariant = c.borde,
        error = c.urgente,
        onError = c.superficie,
        errorContainer = c.urgenteFondo,
        onErrorContainer = c.urgente,
    )
}

private val EsquemaClaro = esquema(ColoresClaros, oscuro = false)
private val EsquemaOscuro = esquema(ColoresOscuros, oscuro = true)

// Esquinas más redondeadas que la v1 (6 dp): aspecto actual y más amable para uso en terreno.
private val Formas = Shapes(
    extraSmall = RoundedCornerShape(8.dp),
    small = RoundedCornerShape(10.dp),     // campos de texto, insignias
    medium = RoundedCornerShape(16.dp),    // tarjetas
    large = RoundedCornerShape(20.dp),
    extraLarge = RoundedCornerShape(28.dp), // diálogos
)

/** Modo claro (día, al sol) u oscuro (noche), según el teléfono. Sin dynamicColor (colores del fondo de pantalla). */
@Composable
fun MoncopulliTheme(oscuro: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    CompositionLocalProvider(LocalColoresMonco provides if (oscuro) ColoresOscuros else ColoresClaros) {
        MaterialTheme(
            colorScheme = if (oscuro) EsquemaOscuro else EsquemaClaro,
            typography = Typography,
            shapes = Formas,
            content = content,
        )
    }
}
