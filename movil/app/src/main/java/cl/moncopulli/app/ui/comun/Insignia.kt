package cl.moncopulli.app.ui.comun

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import cl.moncopulli.app.ui.theme.Advertencia
import cl.moncopulli.app.ui.theme.AdvertenciaFondo

/** Pastilla de estado (Atrasada, Bajo mínimo, Vence en N días…), totalmente redondeada. */
@Composable
fun Insignia(texto: String, color: Color, fondo: Color, modifier: Modifier = Modifier) {
    Text(
        texto,
        style = MaterialTheme.typography.labelMedium,
        color = color,
        modifier = modifier
            .background(fondo, CircleShape)
            .padding(horizontal = 10.dp, vertical = 3.dp),
    )
}

/** Marca de función en prueba (todavía se está ajustando). */
@Composable
fun EtiquetaBeta(modifier: Modifier = Modifier) {
    Text(
        "BETA",
        style = MaterialTheme.typography.labelSmall,
        fontWeight = FontWeight.ExtraBold,
        color = Advertencia,
        maxLines = 1,
        modifier = modifier
            .semantics { contentDescription = "Función en prueba" }
            .background(AdvertenciaFondo, CircleShape)
            .padding(horizontal = 7.dp, vertical = 2.dp),
    )
}
