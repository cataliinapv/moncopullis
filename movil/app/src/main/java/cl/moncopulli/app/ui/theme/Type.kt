package cl.moncopulli.app.ui.theme

import androidx.compose.material3.Typography
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import cl.moncopulli.app.R

/**
 * Inter (licencia OFL: movil/licencias/Inter-OFL.txt), la misma tipografía del panel web, incluida en la app
 * (res/font, solo caracteres latinos): funciona sin internet y no depende de la fuente del teléfono.
 * Antes solo los títulos tenían fuente propia y el resto usaba la del sistema; en algunos Samsung esa es una
 * letra manuscrita. Ahora TODOS los estilos del tema usan Inter.
 */
private val Inter = FontFamily(
    Font(R.font.inter_regular, FontWeight.Normal),
    Font(R.font.inter_medium, FontWeight.Medium),
    Font(R.font.inter_semibold, FontWeight.SemiBold),
    Font(R.font.inter_bold, FontWeight.Bold),
)

private val Base = Typography()

private fun TextStyle.inter(peso: FontWeight) = copy(fontFamily = Inter, fontWeight = peso)

/** Títulos y etiquetas (botones, pestañas, insignias) en negrita; el cuerpo de texto en Inter normal. */
val Typography = Typography(
    displayLarge = Base.displayLarge.inter(FontWeight.Bold),
    displayMedium = Base.displayMedium.inter(FontWeight.Bold),
    displaySmall = Base.displaySmall.inter(FontWeight.Bold),
    headlineLarge = Base.headlineLarge.inter(FontWeight.Bold),
    headlineMedium = Base.headlineMedium.inter(FontWeight.Bold),
    headlineSmall = Base.headlineSmall.inter(FontWeight.Bold),
    titleLarge = Base.titleLarge.inter(FontWeight.Bold),
    titleMedium = Base.titleMedium.inter(FontWeight.Bold),
    titleSmall = Base.titleSmall.inter(FontWeight.Bold),
    bodyLarge = Base.bodyLarge.inter(FontWeight.Normal),
    bodyMedium = Base.bodyMedium.inter(FontWeight.Normal),
    bodySmall = Base.bodySmall.inter(FontWeight.Normal),
    labelLarge = Base.labelLarge.inter(FontWeight.Bold),
    labelMedium = Base.labelMedium.inter(FontWeight.Bold),
    labelSmall = Base.labelSmall.inter(FontWeight.SemiBold),
)
