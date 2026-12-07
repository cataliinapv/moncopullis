package cl.moncopulli.app

import android.graphics.Color as ColorAndroid
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier
import cl.moncopulli.app.ui.AppRoot
import cl.moncopulli.app.ui.theme.MoncopulliTheme
import dagger.hilt.android.AndroidEntryPoint

@AndroidEntryPoint
class MainActivity : ComponentActivity() {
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
}