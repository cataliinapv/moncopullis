package cl.moncopulli.app.ui.comun

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import cl.moncopulli.app.BuildConfig
import cl.moncopulli.app.data.actualizacion.VersionPublicada
import cl.moncopulli.app.data.actualizacion.buscarActualizacion

/**
 * Al abrir la app revisa una vez si hay una versión nueva en GitHub. Si la hay, ofrece "Actualizar": abre la
 * descarga del APK en el navegador y luego Android pide confirmar la instalación. Los datos y los registros
 * por enviar se conservan (misma firma, se instala encima).
 */
@Composable
fun AvisoActualizacion() {
    val contexto = LocalContext.current
    var nueva by remember { mutableStateOf<VersionPublicada?>(null) }
    var cerrado by rememberSaveable { mutableStateOf(false) }

    LaunchedEffect(Unit) { nueva = buscarActualizacion(BuildConfig.VERSION_CODE) }

    val v = nueva
    if (v == null || cerrado) return
    AlertDialog(
        onDismissRequest = { cerrado = true },
        title = { Text("Hay una versión nueva") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Versión ${v.versionName}. Tienes la ${BuildConfig.VERSION_NAME}.")
                Text("Toca Actualizar: se descarga la app. Cuando termine, ábrela y toca Instalar. No pierdes tus datos ni los registros por enviar.")
            }
        },
        confirmButton = {
            Button(onClick = {
                abrirDescarga(contexto, v.apkUrl)
                cerrado = true
            }) { Text("Actualizar") }
        },
        dismissButton = { TextButton(onClick = { cerrado = true }) { Text("Más tarde") } },
    )
}

private fun abrirDescarga(contexto: Context, url: String) {
    try {
        contexto.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: ActivityNotFoundException) {
        // Sin navegador: no hay cómo descargar; se vuelve a ofrecer la próxima vez que se abra la app
    }
}
