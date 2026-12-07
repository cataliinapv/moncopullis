package cl.moncopulli.app.ui.lector

import android.bluetooth.BluetoothAdapter
import android.content.Intent
import android.media.AudioManager
import android.media.ToneGenerator
import android.net.Uri
import android.provider.OpenableColumns
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import cl.moncopulli.app.R
import cl.moncopulli.app.data.ZONA_CHILE
import cl.moncopulli.app.data.lector.AnimalCorto
import cl.moncopulli.app.data.lector.BastonBluetooth
import cl.moncopulli.app.data.lector.EquipoBaston
import cl.moncopulli.app.data.lector.EstadoBaston
import cl.moncopulli.app.data.lector.Ficha
import cl.moncopulli.app.data.lector.formatoChip
import cl.moncopulli.app.data.lector.leerInstante
import cl.moncopulli.app.ui.comun.AvisoLista
import cl.moncopulli.app.ui.comun.EncabezadoSeccion
import cl.moncopulli.app.ui.comun.IconoCirculo
import cl.moncopulli.app.ui.comun.TarjetaMonco
import cl.moncopulli.app.ui.comun.cantidadConUnidad
import cl.moncopulli.app.ui.comun.coloresCampo
import cl.moncopulli.app.ui.comun.etiquetaCategoria
import cl.moncopulli.app.ui.comun.etiquetaEstadoProductivo
import cl.moncopulli.app.ui.comun.fechaCorta
import cl.moncopulli.app.ui.comun.fechaHoraCortaChile
import cl.moncopulli.app.ui.comun.formaCampo
import cl.moncopulli.app.ui.comun.horaChile
import cl.moncopulli.app.ui.theme.Advertencia
import cl.moncopulli.app.ui.theme.AdvertenciaFondo
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.Period
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import androidx.compose.runtime.rememberCoroutineScope

private const val MAX_CSV_BYTES = 2_000_000

@Composable
fun LectorScreen(
    modifier: Modifier = Modifier,
    viewModel: LectorViewModel = hiltViewModel(),
) {
    val ui by viewModel.ui.collectAsStateWithLifecycle()
    val contexto = LocalContext.current
    val vibracion = LocalHapticFeedback.current
    val alcance = rememberCoroutineScope()

    // Pitido y vibración al leer: distinto si el animal está registrado o no
    val tono = remember { runCatching { ToneGenerator(AudioManager.STREAM_NOTIFICATION, 80) }.getOrNull() }
    DisposableEffect(Unit) { onDispose { tono?.release() } }
    LaunchedEffect(Unit) {
        viewModel.senales.collect { s ->
            when (s) {
                Senal.ENCONTRADO -> tono?.startTone(ToneGenerator.TONE_PROP_ACK, 150)
                Senal.NUEVO -> tono?.startTone(ToneGenerator.TONE_PROP_BEEP2, 250)
                Senal.ERROR -> tono?.startTone(ToneGenerator.TONE_PROP_NACK, 300)
            }
            vibracion.performHapticFeedback(if (s == Senal.ENCONTRADO) HapticFeedbackType.Confirm else HapticFeedbackType.Reject)
        }
    }

    // Al volver de Ajustes (permisos, emparejar, encender Bluetooth) se vuelve a revisar todo
    val ciclo = LocalLifecycleOwner.current
    DisposableEffect(ciclo) {
        val obs = LifecycleEventObserver { _, e -> if (e == Lifecycle.Event.ON_RESUME) viewModel.refrescarBluetooth() }
        ciclo.lifecycle.addObserver(obs)
        onDispose { ciclo.lifecycle.removeObserver(obs) }
    }

    val pedirPermisos = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        viewModel.refrescarBluetooth()
    }
    val encender = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        viewModel.refrescarBluetooth()
    }
    val elegirArchivo = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        alcance.launch {
            val leido = withContext(Dispatchers.IO) {
                runCatching {
                    val nombre = contexto.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                        ?.use { c -> if (c.moveToFirst()) c.getString(0) else null } ?: "archivo"
                    val bytes = contexto.contentResolver.openInputStream(uri)?.use { it.readNBytesCompat(MAX_CSV_BYTES + 1) }
                    nombre to bytes
                }.getOrNull()
            }
            val bytes = leido?.second
            when {
                bytes == null -> viewModel.avisoCsv("No se pudo abrir el archivo.")
                bytes.size > MAX_CSV_BYTES -> viewModel.avisoCsv("El archivo es muy grande (máximo 2 MB).")
                else -> viewModel.importarCsv(leido.first.take(80), bytes.toString(Charsets.UTF_8))
            }
        }
    }

    ContenidoLector(
        ui = ui,
        modifier = modifier,
        acciones = AccionesLector(
            onPermisos = { pedirPermisos.launch(BastonBluetooth.PERMISOS) },
            onEncender = { runCatching { encender.launch(Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE)) } },
            onAjustes = { runCatching { contexto.startActivity(Intent(Settings.ACTION_BLUETOOTH_SETTINGS)) } },
            onConectar = viewModel::conectar,
            onDesconectar = viewModel::desconectar,
            onBuscarEquipos = viewModel::buscarEquipos,
            onLeer = viewModel::escrito,
            onArchivo = { elegirArchivo.launch(arrayOf("text/*", "application/vnd.ms-excel", "application/octet-stream")) },
            onAgregarCsv = viewModel::agregarDesdeCsv,
            onAsignarCsv = viewModel::asignarDesdeCsv,
            onAbrir = viewModel::abrirAnimal,
            onVincular = viewModel::vincular,
            onNoEsEste = viewModel::noEsEste,
            onAgregar = viewModel::agregar,
        ),
    )
}

/** Lo que la pantalla puede pedir (separado del ViewModel para poder dibujarla con datos de prueba). */
internal class AccionesLector(
    val onPermisos: () -> Unit = {},
    val onEncender: () -> Unit = {},
    val onAjustes: () -> Unit = {},
    val onConectar: (EquipoBaston) -> Unit = {},
    val onDesconectar: () -> Unit = {},
    val onBuscarEquipos: () -> Unit = {},
    val onLeer: (String) -> Boolean = { false },
    val onArchivo: () -> Unit = {},
    val onAgregarCsv: (cl.moncopulli.app.data.lector.Lectura) -> Unit = {},
    val onAsignarCsv: (String, AnimalCorto) -> Unit = { _, _ -> },
    val onAbrir: (Long) -> Unit = {},
    val onVincular: (String, Long) -> Unit = { _, _ -> },
    val onNoEsEste: (String) -> Unit = {},
    val onAgregar: (String?, String?, String, String?) -> Unit = { _, _, _, _ -> },
)

@Composable
internal fun ContenidoLector(ui: LectorUi, acciones: AccionesLector, modifier: Modifier = Modifier) {
    val a = acciones
    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item(key = "beta") {
            Text(
                "Función en prueba. La estamos probando con bastones reales y puede cambiar. Si algo no funciona con " +
                    "tu bastón, avísanos indicando la marca y el modelo.",
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier
                    .fillMaxWidth()
                    .background(AdvertenciaFondo, MaterialTheme.shapes.medium)
                    .padding(horizontal = 14.dp, vertical = 10.dp),
            )
        }
        item(key = "conexion") {
            TarjetaConexion(
                ui = ui,
                onPermisos = a.onPermisos,
                onEncender = a.onEncender,
                onAjustes = a.onAjustes,
                onConectar = a.onConectar,
                onDesconectar = a.onDesconectar,
                onBuscar = a.onBuscarEquipos,
            )
        }
        item(key = "manual") {
            CampoManual(onLeer = a.onLeer, onArchivo = a.onArchivo)
        }
        ui.aviso?.let { a -> item(key = "aviso") { AvisoLista(a) } }
        if (ui.pendientes > 0) {
            item(key = "pendientes") {
                Text(
                    if (ui.pendientes == 1) "1 lectura guardada en el teléfono; se enviará al volver internet."
                    else "${ui.pendientes} lecturas guardadas en el teléfono; se enviarán al volver internet.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        if (ui.procesandoCsv) item(key = "csv-cargando") { Cargando("Revisando el archivo…") }
        ui.csv?.let { c -> item(key = "csv") { ResumenArchivo(c, onAgregar = a.onAgregarCsv, onAsignar = a.onAsignarCsv) } }
        item(key = "resultado") {
            ResultadoLectura(
                r = ui.resultado,
                ocupado = ui.ocupado,
                onAbrir = a.onAbrir,
                onVincular = a.onVincular,
                onNoEsEste = a.onNoEsEste,
                onAgregar = a.onAgregar,
            )
        }
        if (ui.sesion.isNotEmpty()) {
            item(key = "sesion-titulo") { EncabezadoSeccion("Leídos ahora", cantidad = ui.sesion.size) }
            items(ui.sesion, key = { it.id }) { f ->
                TarjetaMonco(onClick = f.animalId?.let { id -> { a.onAbrir(id) } }) {
                    Text(f.numero, style = MaterialTheme.typography.titleSmall)
                    Text(
                        "${horaChile(f.hora.atZone(java.time.ZoneId.systemDefault()).toOffsetDateTime())} · ${f.detalle}",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

/** InputStream.readNBytes existe desde Android 13; esto sirve en todas las versiones. */
private fun java.io.InputStream.readNBytesCompat(max: Int): ByteArray {
    val salida = java.io.ByteArrayOutputStream()
    val buffer = ByteArray(8192)
    while (salida.size() < max) {
        val n = read(buffer, 0, minOf(buffer.size, max - salida.size()))
        if (n < 0) break
        salida.write(buffer, 0, n)
    }
    return salida.toByteArray()
}

@Composable
private fun Cargando(texto: String) {
    Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
        CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp)
        Text(texto, Modifier.padding(start = 12.dp))
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TarjetaConexion(
    ui: LectorUi,
    onPermisos: () -> Unit,
    onEncender: () -> Unit,
    onAjustes: () -> Unit,
    onConectar: (EquipoBaston) -> Unit,
    onDesconectar: () -> Unit,
    onBuscar: () -> Unit,
) {
    TarjetaMonco {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconoCirculo(R.drawable.ic_lector, MaterialTheme.colorScheme.primary, MaterialTheme.colorScheme.secondaryContainer)
            Column(Modifier.weight(1f).padding(start = 12.dp)) {
                Text("Bastón lector", style = MaterialTheme.typography.titleMedium)
                Text(textoEstado(ui), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        val e = ui.estado
        when {
            !ui.hayBluetooth -> Unit
            !ui.permisos -> Button(onClick = onPermisos, modifier = Modifier.padding(top = 8.dp)) { Text("Permitir Bluetooth") }
            !ui.encendido -> Button(onClick = onEncender, modifier = Modifier.padding(top = 8.dp)) { Text("Encender Bluetooth") }
            e is EstadoBaston.Conectado || e is EstadoBaston.Reconectando || e is EstadoBaston.Conectando ->
                OutlinedButton(onClick = onDesconectar, modifier = Modifier.padding(top = 8.dp)) { Text("Desconectar") }
            else -> {
                (e as? EstadoBaston.Desconectado)?.mensaje?.let {
                    Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                }
                if (ui.emparejados.isNotEmpty()) {
                    Text("Toca tu bastón para conectarlo:", style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(top = 8.dp))
                    ui.emparejados.forEach { eq -> FilaEquipo(eq, onConectar) }
                }
                ui.cercanos.forEach { eq -> FilaEquipo(eq, onConectar) }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
                    OutlinedButton(onClick = onBuscar, enabled = !ui.buscandoEquipos) {
                        Text(if (ui.buscandoEquipos) "Buscando…" else "Buscar bastones")
                    }
                    TextButton(onClick = onAjustes) { Text("Emparejar en Ajustes") }
                }
                Text(
                    "Si tu bastón escribe como teclado, no hace falta conectarlo aquí: solo pistolea.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

private fun textoEstado(ui: LectorUi): String = when {
    !ui.hayBluetooth -> "Este teléfono no tiene Bluetooth. Puedes escribir el número o cargar el archivo del bastón."
    !ui.permisos -> "Para conectar el bastón, la app necesita permiso de Bluetooth."
    !ui.encendido -> "El Bluetooth está apagado."
    else -> when (val e = ui.estado) {
        is EstadoBaston.Conectado -> "Conectado a ${e.nombre}. Pistolea un animal."
        is EstadoBaston.Conectando -> "Conectando con ${e.nombre}…"
        is EstadoBaston.Reconectando -> "Se perdió ${e.nombre}. Reintentando… (enciéndelo o acércalo)"
        is EstadoBaston.Desconectado -> "Sin bastón conectado."
    }
}

@Composable
private fun FilaEquipo(e: EquipoBaston, onConectar: (EquipoBaston) -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(onClickLabel = "Conectar") { onConectar(e) }
            .padding(vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(painterResource(R.drawable.ic_lector), contentDescription = null, tint = MaterialTheme.colorScheme.primary)
        Text(e.nombre, Modifier.weight(1f).padding(start = 12.dp), style = MaterialTheme.typography.bodyLarge)
        Text("Conectar", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelLarge)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CampoManual(onLeer: (String) -> Boolean, onArchivo: () -> Unit) {
    var texto by rememberSaveable { mutableStateOf("") }
    fun leer() {
        if (onLeer(texto)) texto = ""
    }
    TarjetaMonco {
        Text("Escribe o pistolea el número", style = MaterialTheme.typography.titleSmall)
        OutlinedTextField(
            value = texto,
            onValueChange = { nuevo ->
                // Un bastón en modo teclado termina con Enter: se procesa solo
                if (nuevo.contains('\n') || nuevo.contains('\r')) {
                    texto = nuevo.replace("\n", "").replace("\r", "")
                    leer()
                } else {
                    texto = nuevo.take(60)
                }
            },
            placeholder = { Text("Chip (15 dígitos) o DIIO (9 dígitos)") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { leer() }),
            shape = formaCampo,
            colors = coloresCampo(),
            modifier = Modifier.fillMaxWidth(),
        )
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
            modifier = Modifier.padding(top = 4.dp),
        ) {
            Button(onClick = ::leer, enabled = texto.isNotBlank()) { Text("Buscar") }
            OutlinedButton(onClick = onArchivo) { Text("Cargar archivo del bastón") }
        }
    }
}

@Composable
private fun ResumenArchivo(
    c: ResumenCsv,
    onAgregar: (cl.moncopulli.app.data.lector.Lectura) -> Unit,
    onAsignar: (String, AnimalCorto) -> Unit,
) {
    TarjetaMonco {
        Text("Archivo: ${c.archivo}", style = MaterialTheme.typography.titleSmall)
        Text(
            "${c.total} lecturas · ${c.encontrados} animales registrados · ${c.nuevos.size} sin registrar" +
                if (c.sugeridos.isNotEmpty()) " · ${c.sugeridos.size} sin chip asignado" else "",
        )
        if (c.sinRed) {
            Text(
                "Sin internet: algunas no se pudieron revisar. Las lecturas quedaron guardadas y se enviarán solas.",
                style = MaterialTheme.typography.bodySmall,
                color = Advertencia,
            )
        }
        c.nuevos.take(30).forEach { l ->
            Row(Modifier.fillMaxWidth().padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(l.chip?.let { "Chip ${formatoChip(it)}" } ?: "DIIO ${l.diio}", Modifier.weight(1f))
                TextButton(onClick = { onAgregar(l) }) { Text("Agregar") }
            }
        }
        c.sugeridos.take(30).forEach { (chip, animal) ->
            Row(Modifier.fillMaxWidth().padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Chip ${formatoChip(chip)} → ¿DIIO ${animal.diio}?", Modifier.weight(1f))
                TextButton(onClick = { onAsignar(chip, animal) }) { Text("Asignar") }
            }
        }
        if (c.nuevos.size > 30) Text("…y ${c.nuevos.size - 30} más. Agrégalos de a poco o desde el panel web.", style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
private fun ResultadoLectura(
    r: Resultado,
    ocupado: Boolean,
    onAbrir: (Long) -> Unit,
    onVincular: (String, Long) -> Unit,
    onNoEsEste: (String) -> Unit,
    onAgregar: (String?, String?, String, String?) -> Unit,
) {
    when (r) {
        Resultado.Esperando -> Text(
            "Cuando leas un animal, aquí aparece todo: datos, resguardo de leche, árbol familiar e historial.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        is Resultado.Buscando -> Cargando("Buscando ${r.texto}…")
        is Resultado.Error -> AvisoLista(r.mensaje)
        is Resultado.Encontrado -> FichaAnimal(r.ficha, onAbrir)
        is Resultado.SinConexion -> TarjetaMonco(acento = Advertencia) {
            Text("Sin internet", style = MaterialTheme.typography.titleMedium)
            val a = r.animal
            if (a != null) {
                Text("DIIO ${a.diio ?: "-"} · ${etiquetaCategoria(a.categoria)}", style = MaterialTheme.typography.titleLarge)
                if (a.resguardoHasta?.isAfter(OffsetDateTime.now()) == true) {
                    Resguardo("No entregar leche hasta ${fechaHoraCortaChile(a.resguardoHasta)}")
                }
                Text("Datos guardados en el teléfono. La lectura se enviará al volver internet.", style = MaterialTheme.typography.bodySmall)
            } else {
                Text("No está en los datos guardados del teléfono. La lectura se guardó y se enviará al volver internet.")
            }
        }
        is Resultado.Sugerido -> {
            var confirmar by remember(r) { mutableStateOf(false) }
            TarjetaMonco {
                Text("Chip nuevo: ${formatoChip(r.chip)}", style = MaterialTheme.typography.titleMedium)
                Text("Parece ser el animal con DIIO ${r.animal.diio} (${etiquetaCategoria(r.animal.categoria)}), que todavía no tiene chip.")
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
                    Button(onClick = { confirmar = true }, enabled = !ocupado) { Text("Sí, es ese") }
                    OutlinedButton(onClick = { onNoEsEste(r.chip) }, enabled = !ocupado) { Text("No, es otro") }
                }
            }
            if (confirmar) {
                AlertDialog(
                    onDismissRequest = { confirmar = false },
                    title = { Text("¿Asignar el chip?") },
                    text = { Text("El chip ${formatoChip(r.chip)} quedará asignado al DIIO ${r.animal.diio}.") },
                    confirmButton = {
                        TextButton(onClick = {
                            confirmar = false
                            onVincular(r.chip, r.animal.id)
                        }) { Text("Asignar") }
                    },
                    dismissButton = { TextButton(onClick = { confirmar = false }) { Text("Cancelar") } },
                )
            }
        }
        is Resultado.Nuevo -> {
            var agregando by remember(r) { mutableStateOf(false) }
            TarjetaMonco {
                Text(
                    r.chip?.let { "Chip ${formatoChip(it)}" } ?: "DIIO ${r.diio}",
                    style = MaterialTheme.typography.titleMedium,
                )
                Text("Este animal no está registrado.")
                Button(onClick = { agregando = true }, enabled = !ocupado, modifier = Modifier.padding(top = 8.dp)) {
                    Text("Agregar animal")
                }
            }
            if (agregando) {
                DialogoAgregar(r, onCancelar = { agregando = false }) { diio, categoria, sexo ->
                    agregando = false
                    onAgregar(diio, r.chip, categoria, sexo)
                }
            }
        }
    }
}

@Composable
private fun DialogoAgregar(r: Resultado.Nuevo, onCancelar: () -> Unit, onGuardar: (String?, String, String?) -> Unit) {
    var diio by rememberSaveable { mutableStateOf(diioInicial(r)) }
    var categoria by rememberSaveable { mutableStateOf("VACA") }
    var sexo by rememberSaveable { mutableStateOf("HEMBRA") }
    val diioValido = diio.isEmpty() || (diio.length == 9 && diio.all(Char::isDigit))
    val puedeGuardar = diioValido && (diio.isNotEmpty() || r.chip != null)
    AlertDialog(
        onDismissRequest = onCancelar,
        title = { Text("Agregar animal") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                r.chip?.let { Text("Chip: ${formatoChip(it)}", style = MaterialTheme.typography.bodyMedium) }
                OutlinedTextField(
                    value = diio,
                    onValueChange = { diio = it.filter(Char::isDigit).take(9) },
                    label = { Text("DIIO (arete, 9 dígitos)") },
                    supportingText = {
                        Text(if (!diioValido) "Debe tener 9 dígitos." else "Revisa que coincida con el arete.")
                    },
                    isError = !diioValido,
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                )
                Text("¿Qué es?", style = MaterialTheme.typography.labelLarge)
                listOf("VACA", "VAQUILLA", "TERNERO", "TORO").forEach { c ->
                    Opcion(etiquetaCategoria(c), categoria == c) { categoria = c }
                }
                if (categoria == "TERNERO") {
                    Text("Sexo", style = MaterialTheme.typography.labelLarge)
                    Opcion("Hembra", sexo == "HEMBRA") { sexo = "HEMBRA" }
                    Opcion("Macho", sexo == "MACHO") { sexo = "MACHO" }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = { onGuardar(diio, categoria, if (categoria == "TERNERO") sexo else null) }, enabled = puedeGuardar) {
                Text("Guardar")
            }
        },
        dismissButton = { TextButton(onClick = onCancelar) { Text("Cancelar") } },
    )
}

@Composable
private fun Opcion(texto: String, elegido: Boolean, onElegir: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().selectable(selected = elegido, onClick = onElegir, role = Role.RadioButton).padding(vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        RadioButton(selected = elegido, onClick = null)
        Text(texto, Modifier.padding(start = 8.dp))
    }
}

@Composable
private fun Resguardo(texto: String) {
    Text(
        texto,
        style = MaterialTheme.typography.labelLarge,
        color = Advertencia,
        modifier = Modifier
            .padding(top = 8.dp)
            .fillMaxWidth()
            .background(AdvertenciaFondo, MaterialTheme.shapes.small)
            .padding(horizontal = 12.dp, vertical = 8.dp),
    )
}

/** "3 años y 2 meses", "5 meses", "12 días". */
internal fun edad(nacimiento: LocalDate?, hoy: LocalDate = LocalDate.now()): String? {
    if (nacimiento == null || nacimiento.isAfter(hoy)) return null
    val p = Period.between(nacimiento, hoy)
    val a = p.years
    val m = p.months
    if (a == 0 && m == 0) return if (p.days == 1) "1 día" else "${p.days} días"
    val tm = if (m == 1) "1 mes" else "$m meses"
    if (a == 0) return tm
    val ta = if (a == 1) "1 año" else "$a años"
    return if (m > 0) "$ta y $tm" else ta
}

/** Fecha sin hora ("2026-12-01"): se muestra tal cual. */
private fun fechaTexto(t: String?): String? = t?.let { runCatching { fechaCorta(LocalDate.parse(it.take(10))) }.getOrNull() }

/** Fecha con hora del servidor (UTC): el día se toma en hora de Chile. */
private fun diaChile(t: String?): String? = leerInstante(t)?.let { fechaCorta(it.atZoneSameInstant(ZONA_CHILE).toLocalDate()) }
private fun fechaHoraTexto(t: String?): String? = leerInstante(t)?.let(::fechaHoraCortaChile)

/** Todo el animal: datos, resguardo, árbol familiar e historial. */
@Composable
private fun FichaAnimal(f: Ficha, onAbrir: (Long) -> Unit) {
    val a = f.animal
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        TarjetaMonco {
            Text(a.diio?.let { "DIIO $it" } ?: "Animal sin DIIO", style = MaterialTheme.typography.headlineSmall)
            val nacimiento = runCatching { a.fechaNacimiento?.let { LocalDate.parse(it.take(10)) } }.getOrNull()
            Text(
                listOfNotNull(
                    etiquetaCategoria(a.categoria),
                    a.sexo?.let { if (it == "HEMBRA") "Hembra" else "Macho" },
                    a.estadoProductivo?.let(::etiquetaEstadoProductivo),
                    edad(nacimiento),
                ).joinToString(" · "),
                style = MaterialTheme.typography.bodyLarge,
            )
            Text(
                listOfNotNull(
                    a.chip?.let { "Chip ${formatoChip(it)}" } ?: "Sin chip",
                    nacimiento?.let { "Nació el ${fechaCorta(it)}" },
                    a.propietario?.let { "Propietario: $it" },
                ).joinToString(" · "),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            if (a.fechaBaja != null) Text("De baja", color = MaterialTheme.colorScheme.error, fontWeight = FontWeight.Bold)
            val resguardo = leerInstante(f.resguardoHasta)
            if (resguardo != null && resguardo.isAfter(OffsetDateTime.now())) {
                Resguardo("No entregar leche hasta ${fechaHoraCortaChile(resguardo)}")
            } else {
                Text("Sin resguardo de leche.", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelLarge)
            }
            a.observaciones?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
        }

        TarjetaMonco {
            Text("Árbol familiar", style = MaterialTheme.typography.titleMedium)
            FilaArbol(
                Casilla("Abuela materna", f.abuelos.materna, null),
                Casilla("Abuelo materno", f.abuelos.materno, f.abuelos.maternoExterno),
                onAbrir,
            )
            FilaArbol(
                Casilla("Abuela paterna", f.abuelos.paterna, null),
                Casilla("Abuelo paterno", f.abuelos.paterno, f.abuelos.paternoExterno),
                onAbrir,
            )
            HorizontalDivider(Modifier.padding(vertical = 4.dp))
            FilaArbol(Casilla("Madre", f.madre, null), Casilla("Padre", f.padre, a.padreExterno), onAbrir)
            Text("Crías (${f.crias.size})", style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(top = 6.dp))
            if (f.crias.isEmpty()) Text("Sin crías registradas.", style = MaterialTheme.typography.bodySmall)
            f.crias.forEach { c ->
                CasillaArbol(Casilla(fechaTexto(c.fechaNacimiento) ?: "Cría", c, null), onAbrir, Modifier.fillMaxWidth())
            }
        }

        Lista("Dosis por aplicar", "Nada pendiente.", f.pendientes.map {
            "${fechaHoraTexto(it.fechaProgramada) ?: "-"} · ${it.medicamento} ${cantidadConUnidad(it.cantidad, it.unidad)}" +
                if (it.atrasada) " · atrasada" else ""
        })
        Lista("Últimas dosis aplicadas", "Ninguna todavía.", f.dosis.map {
            "${fechaHoraTexto(it.fecha) ?: "-"} · ${it.medicamento} ${cantidadConUnidad(it.cantidad, it.unidad)}" +
                (it.lote?.let { l -> " · lote $l" } ?: "") + (it.por?.let { p -> " · $p" } ?: "")
        })
        Lista("Tratamientos", "Sin tratamientos.", f.tratamientos.map {
            "${diaChile(it.fecha) ?: "-"} · ${it.motivo ?: it.medicamentos ?: "Sin motivo"} · " +
                when {
                    it.anulado -> "anulado"
                    it.pendientes > 0 -> "en curso"
                    else -> "terminado"
                }
        })
        Lista("Últimas lecturas del bastón", "Primera vez que se lee.", f.lecturas.map {
            "${fechaHoraTexto(it.fecha) ?: "-"}${it.por?.let { p -> " · $p" } ?: ""} · ${if (it.origen == "APPMOVIL") "app" else "panel"}" +
                (it.dispositivo?.let { d -> " · $d" } ?: "")
        })
    }
}

private data class Casilla(val rotulo: String, val animal: AnimalCorto?, val externo: String?)

@Composable
private fun FilaArbol(a: Casilla, b: Casilla, onAbrir: (Long) -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 6.dp)) {
        CasillaArbol(a, onAbrir, Modifier.weight(1f))
        CasillaArbol(b, onAbrir, Modifier.weight(1f))
    }
}

@Composable
private fun CasillaArbol(c: Casilla, onAbrir: (Long) -> Unit, modifier: Modifier = Modifier) {
    val a = c.animal
    val base = modifier
        .background(
            if (a != null) MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.surfaceVariant,
            MaterialTheme.shapes.small,
        )
    Box(if (a != null) base.clickable(onClickLabel = "Ver ficha") { onAbrir(a.id) } else base) {
        Column(Modifier.padding(10.dp)) {
            Text(c.rotulo, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(
                when {
                    a != null -> a.diio ?: a.chip?.let { "Chip ${formatoChip(it)}" } ?: "Sin DIIO"
                    c.externo != null -> c.externo
                    else -> "Sin registrar"
                },
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = if (a != null) FontWeight.SemiBold else FontWeight.Normal,
            )
            if (a != null) {
                Text(
                    etiquetaCategoria(a.categoria) + if (a.deBaja) " · de baja" else "",
                    style = MaterialTheme.typography.labelSmall,
                )
            } else if (c.externo != null) {
                Text("Fuera del predio", style = MaterialTheme.typography.labelSmall)
            }
        }
    }
}

@Composable
private fun Lista(titulo: String, vacio: String, filas: List<String>) {
    TarjetaMonco {
        Text(titulo, style = MaterialTheme.typography.titleMedium)
        if (filas.isEmpty()) {
            Text(vacio, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        filas.forEach { Text("• $it", style = MaterialTheme.typography.bodyMedium) }
    }
}
