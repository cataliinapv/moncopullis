package cl.moncopulli.app

import android.graphics.Color as ColorAndroid
import android.os.Bundle
import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier
import cl.moncopulli.app.data.lector.BastonBluetooth
import cl.moncopulli.app.ui.AppRoot
import cl.moncopulli.app.ui.theme.MoncopulliTheme
import dagger.hilt.android.AndroidEntryPoint
import javax.inject.Inject

@AndroidEntryPoint
class MainActivity : ComponentActivity() {
    @Inject lateinit var baston: BastonBluetooth

    // Bastón en modo teclado (HID): escribe el número muy rápido y termina con Enter.
    private val tecleo = StringBuilder()
    private var ultimaTecla = 0L

    /**
     * Detecta lecturas de bastones que funcionan como teclado, esté donde esté el usuario (las teclas siguen su
     * camino normal). Solo teclados físicos y solo ráfagas rápidas: una persona no escribe 9+ teclas a ese ritmo.
     */
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.action == KeyEvent.ACTION_DOWN && event.device?.isVirtual == false) {
            if (event.eventTime - ultimaTecla > PAUSA_MAX_MS) tecleo.clear()
            ultimaTecla = event.eventTime
            when (event.keyCode) {
                KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER, KeyEvent.KEYCODE_TAB -> {
                    if (tecleo.length >= 9) baston.entregarTexto(tecleo.toString(), "Bastón (teclado)")
                    tecleo.clear()
                }
                else -> {
                    val c = event.unicodeChar
                    if (c > 0 && tecleo.length < 64) tecleo.append(c.toChar())
                }
            }
        }
        return super.dispatchKeyEvent(event)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Íconos de las barras del sistema según el modo del teléfono: oscuros de día, claros de noche.
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.auto(ColorAndroid.TRANSPARENT, ColorAndroid.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.auto(ColorAndroid.TRANSPARENT, ColorAndroid.TRANSPARENT),
        )
        setContent {
            MoncopulliTheme {
                // Sin Scaffold aquí: AppPrincipal trae el suyo (si se anidan, los márgenes se duplican).
                Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                    AppRoot()
                }
            }
        }
    }

    private companion object {
        const val PAUSA_MAX_MS = 80L
    }
}
