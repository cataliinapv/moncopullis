package cl.moncopulli.app.ui.comun

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import cl.moncopulli.app.data.ZONA_CHILE
import cl.moncopulli.app.data.dosis.MSG_FECHA_ANTIGUA
import cl.moncopulli.app.data.dosis.RevisionFecha
import cl.moncopulli.app.data.dosis.loteParaEnviar
import cl.moncopulli.app.data.dosis.revisarFecha
import cl.moncopulli.app.data.inventario.LoteStock
import cl.moncopulli.app.ui.theme.Advertencia
import cl.moncopulli.app.ui.theme.Urgente
import java.time.OffsetDateTime

/**
 * Lote del frasco usado (0023). Solo aparece si hay más de un lote que alcanza; el que vence primero
 * viene marcado. Cada fila entera es tocable (área grande) y TalkBack la lee como botón de opción.
 */
@Composable
fun SelectorLote(
    lotes: List<LoteStock>,
    elegido: Long?,
    unidad: String,
    enabled: Boolean,
    onElegir: (Long) -> Unit,
) {
    if (lotes.size <= 1) return
    val marcado = loteParaEnviar(lotes, elegido)
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text("¿De qué lote es el frasco que usaste?", style = MaterialTheme.typography.titleSmall)
        lotes.forEachIndexed { i, l ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 56.dp)
                    .selectable(selected = l.id == marcado, enabled = enabled, role = Role.RadioButton, onClick = { onElegir(l.id) })
                    .padding(vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                RadioButton(selected = l.id == marcado, onClick = null, enabled = enabled)
                Column(Modifier.padding(start = 8.dp)) {
                    Text("Lote ${l.numero}", style = MaterialTheme.typography.bodyLarge)
                    Text(
                        "Vence ${fechaCorta(l.vencimiento)} · quedan ${cantidadConUnidad(l.stock, unidad)}" +
                            if (i == 0) " · vence primero" else "",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

/**
 * Debajo de la fecha de aplicación: si no es de hoy, avisa que el resguardo de leche se cuenta desde esa
 * fecha y pide marcar una casilla; si tiene más de 7 días, explica que el servidor no la aceptará.
 */
@Composable
fun AvisoFechaAplicacion(
    fecha: OffsetDateTime?,
    confirmada: Boolean,
    enabled: Boolean,
    onConfirmar: (Boolean) -> Unit,
) {
    when (revisarFecha(fecha, OffsetDateTime.now(ZONA_CHILE))) {
        RevisionFecha.ANTIGUA -> Text(MSG_FECHA_ANTIGUA, color = Urgente, style = MaterialTheme.typography.bodyMedium)
        RevisionFecha.OTRO_DIA -> if (fecha != null) {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    "Ojo: la fecha no es de hoy. El resguardo de leche se contará desde el ${fechaHoraConAnoChile(fecha)}.",
                    color = Advertencia,
                    style = MaterialTheme.typography.bodyMedium,
                )
                Row(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = 56.dp)
                        .toggleable(value = confirmada, enabled = enabled, role = Role.Checkbox, onValueChange = onConfirmar),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Checkbox(checked = confirmada, onCheckedChange = null, enabled = enabled)
                    Box(Modifier.padding(start = 8.dp)) {
                        Text("Sí, se aplicó el ${fechaHoraConAnoChile(fecha)}", style = MaterialTheme.typography.bodyLarge)
                    }
                }
            }
        }
        RevisionFecha.HOY, RevisionFecha.FUTURA -> Unit
    }
}
