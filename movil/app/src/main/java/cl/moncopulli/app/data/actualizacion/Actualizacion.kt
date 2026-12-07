package cl.moncopulli.app.data.actualizacion

import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * Versión publicada en GitHub Releases (la escribe .github/workflows/apk.yml como version.json).
 * Sin Play Store: la app la consulta al abrir y, si hay una más nueva, ofrece descargarla.
 */
@Serializable
data class VersionPublicada(
    @SerialName("version_code") val versionCode: Int,
    @SerialName("version_name") val versionName: String,
    @SerialName("apk_url") val apkUrl: String,
)

/** Siempre apunta al version.json de la última versión publicada. */
const val URL_VERSION = "https://github.com/cataliinapv/moncopullis/releases/latest/download/version.json"

/** Solo se aceptan APK publicados en este repositorio (nunca un enlace a otro sitio). */
private const val PREFIJO_APK = "https://github.com/cataliinapv/moncopullis/releases/download/"

private val JSON_VERSION = Json { ignoreUnknownKeys = true }

/** Lee version.json; null si no es válido o el enlace no es de este repositorio. */
internal fun leerVersionPublicada(texto: String): VersionPublicada? =
    runCatching { JSON_VERSION.decodeFromString(VersionPublicada.serializer(), texto) }.getOrNull()
        ?.takeIf { it.versionCode > 0 && it.versionName.isNotBlank() && it.apkUrl.startsWith(PREFIJO_APK) && it.apkUrl.endsWith(".apk") }

/** true si la versión publicada es más nueva que la instalada. */
internal fun hayActualizacion(instalada: Int, publicada: VersionPublicada?): Boolean =
    publicada != null && publicada.versionCode > instalada

/**
 * Consulta GitHub (máximo 5 s por paso). Devuelve la versión nueva o null si no hay, si no hay red o si algo
 * falla: nunca bloquea ni muestra errores, la app sigue normal.
 */
suspend fun buscarActualizacion(instalada: Int): VersionPublicada? = withContext(Dispatchers.IO) {
    runCatching {
        val c = URL(URL_VERSION).openConnection() as HttpURLConnection
        c.connectTimeout = 5_000
        c.readTimeout = 5_000
        c.instanceFollowRedirects = true // GitHub redirige el archivo a su almacenamiento (https → https)
        try {
            if (c.responseCode != HttpURLConnection.HTTP_OK) null
            else c.inputStream.bufferedReader().use { it.readText() }.take(10_000)
        } finally {
            c.disconnect()
        }
    }.getOrNull()?.let(::leerVersionPublicada)?.takeIf { hayActualizacion(instalada, it) }
}
