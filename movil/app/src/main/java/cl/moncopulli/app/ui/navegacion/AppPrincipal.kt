package cl.moncopulli.app.ui.navegacion

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.FloatingActionButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.foundation.clickable
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.NavDestination.Companion.hierarchy
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import cl.moncopulli.app.R
import cl.moncopulli.app.data.auth.Perfil
import cl.moncopulli.app.ui.actividad.ActividadScreen
import cl.moncopulli.app.ui.inicio.InicioScreen
import cl.moncopulli.app.ui.animales.AnimalesScreen
import cl.moncopulli.app.ui.comun.EtiquetaBeta
import cl.moncopulli.app.ui.inventario.InventarioScreen
import cl.moncopulli.app.ui.lector.LectorScreen
import cl.moncopulli.app.ui.theme.Urgente
import cl.moncopulli.app.ui.registrar.RegistrarScreen

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AppPrincipal(
    perfil: Perfil,
    onCerrarSesion: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: PrincipalViewModel = hiltViewModel(),
) {
    val enLinea by viewModel.enLinea.collectAsStateWithLifecycle()
    val pendientes by viewModel.pendientes.collectAsStateWithLifecycle()
    val rechazados by viewModel.rechazados.collectAsStateWithLifecycle()
    var confirmandoCierre by rememberSaveable { mutableStateOf(false) }
    val navController = rememberNavController()
    val entrada by navController.currentBackStackEntryAsState()
    val actual = Pestana.entries.firstOrNull { p ->
        entrada?.destination?.hierarchy?.any { it.hasRoute(p.ruta::class) } == true
    } ?: Pestana.INICIO
    val enLector = entrada?.destination?.hasRoute(RutaLector::class) == true

    fun abrirLector(ruta: RutaLector = RutaLector()) {
        navController.navigate(ruta) {
            // Una sola pantalla de lector en la pila: la nueva reemplaza a la anterior
            popUpTo<RutaLector> { inclusive = true }
            launchSingleTop = true
        }
    }

    // El bastón leyó mientras se veía otra pantalla: abrir el lector con esa lectura
    LaunchedEffect(navController) {
        viewModel.lecturas.collect { lb ->
            if (navController.currentDestination?.hasRoute(RutaLector::class) != true) {
                abrirLector(RutaLector(codigo = lb.lectura.texto, dispositivo = lb.dispositivo))
            }
        }
    }

    fun irA(p: Pestana) {
        navController.navigate(p.ruta) {
            // Una sola copia de cada pestaña; "atrás" vuelve a Inicio y luego sale.
            popUpTo(navController.graph.findStartDestination().id) { saveState = true }
            launchSingleTop = true
            restoreState = true
        }
    }

    Scaffold(
        modifier = modifier,
        topBar = {
            // Rediseño: barra clara del color del fondo, título grande en Inter y acciones en pastillas.
            TopAppBar(
                // Una línea: con fuente grande se corta con "…" en vez de partir la palabra (DEF-01).
                title = {
                    // El lector todavía está en prueba: lleva la etiqueta Beta
                    TituloBarra(if (enLector) "Lector" else actual.etiqueta, beta = enLector)
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background,
                    scrolledContainerColor = MaterialTheme.colorScheme.background,
                    titleContentColor = MaterialTheme.colorScheme.onBackground,
                    actionIconContentColor = MaterialTheme.colorScheme.primary,
                ),
                actions = {
                    ChipConexion(enLinea, pendientes, onClick = { irA(Pestana.ACTIVIDAD) })
                    MenuCuenta(perfil, onLector = { abrirLector() }) {
                        // Cerrar sesión borra el outbox: si hay algo sin enviar, preguntar antes.
                        if (pendientes + rechazados > 0) confirmandoCierre = true else onCerrarSesion()
                    }
                },
            )
        },
        bottomBar = {
            BarraInferior(actual.takeUnless { enLector }, pendientes, rechazados, ::irA)
        },
        floatingActionButton = {
            // Botón translúcido del lector, en todas las pestañas
            if (!enLector) BotonLectorFlotante(onClick = { abrirLector() })
        },
    ) { padding ->
        NavHost(
            navController = navController,
            startDestination = RutaInicio,
            modifier = Modifier.padding(padding),
        ) {
            composable<RutaInicio> { InicioScreen() }
            composable<RutaAnimales> { AnimalesScreen(onFicha = { abrirLector(RutaLector(animalId = it)) }) }
            composable<RutaRegistrar> { RegistrarScreen() }
            composable<RutaInventario> { InventarioScreen() }
            composable<RutaActividad> { ActividadScreen() }
            composable<RutaLector> { LectorScreen() }
        }
    }

    if (confirmandoCierre) {
        DialogoCerrarSesion(
            pendientes = pendientes,
            rechazados = rechazados,
            onVerActividad = {
                confirmandoCierre = false
                irA(Pestana.ACTIVIDAD)
            },
            onConfirmar = {
                confirmandoCierre = false
                onCerrarSesion()
            },
            onCancelar = { confirmandoCierre = false },
        )
    }
}

@Composable
private fun DialogoCerrarSesion(
    pendientes: Int,
    rechazados: Int,
    onVerActividad: () -> Unit,
    onConfirmar: () -> Unit,
    onCancelar: () -> Unit,
) {
    val partes = buildList {
        if (pendientes > 0) add(if (pendientes == 1) "1 registro por enviar" else "$pendientes registros por enviar")
        if (rechazados > 0) add(if (rechazados == 1) "1 rechazado" else "$rechazados rechazados")
    }
    AlertDialog(
        onDismissRequest = onCancelar,
        title = { Text("¿Cerrar sesión?") },
        text = {
            Text(
                "Tienes ${partes.joinToString(" y ")}. Si cierras sesión se borran de este teléfono y " +
                    "no llegarán al sistema. Conéctate a internet y espera a que se envíen, o revísalos en Actividad."
            )
        },
        confirmButton = {
            TextButton(onClick = onVerActividad) { Text("Ver actividad") }
        },
        dismissButton = {
            // Acción destructiva: en rojo y como botón secundario, para no tocarla por error.
            TextButton(onClick = onConfirmar) { Text("Cerrar sesión y borrar", color = Urgente) }
        },
    )
}

@Composable
internal fun BarraInferior(actual: Pestana?, pendientes: Int, rechazados: Int, onElegir: (Pestana) -> Unit) {
    // Barra blanca con borde superior sutil; la pestaña activa lleva una pastilla verde claro.
    HorizontalDivider(color = MaterialTheme.colorScheme.outline)
    // Ancho real disponible para cada nombre: en teléfonos angostos o con letra grande no caben los 5 completos
    val config = LocalConfiguration.current
    val anchoUtil = config.screenWidthDp / config.fontScale
    val estrecho = anchoUtil < 400
    val sinNombres = anchoUtil < 300
    NavigationBar(containerColor = MaterialTheme.colorScheme.surface, tonalElevation = 0.dp) {
        Pestana.entries.forEach { p ->
            val esRegistrar = p == Pestana.REGISTRAR
            NavigationBarItem(
                selected = p == actual,
                onClick = { onElegir(p) },
                icon = {
                    if (esRegistrar) {
                        // Registrar destacado: círculo verde siempre visible.
                        Box(
                            modifier = Modifier
                                .size(44.dp)
                                .background(MaterialTheme.colorScheme.primary, CircleShape),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                painterResource(p.icono),
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.onPrimary,
                            )
                        }
                    } else if (p == Pestana.ACTIVIDAD && pendientes + rechazados > 0) {
                        IconoConInsignia(p, pendientes, rechazados)
                    } else if (p == Pestana.ANIMALES) {
                        // La vaca es más ancha que alta: un poco más grande para que se lea igual que los otros íconos.
                        Icon(painterResource(p.icono), contentDescription = null, modifier = Modifier.size(28.dp))
                    } else {
                        Icon(painterResource(p.icono), contentDescription = null)
                    }
                },
                label = {
                    Text(
                        p.etiqueta,
                        maxLines = 1,
                        softWrap = false,
                        overflow = TextOverflow.Ellipsis,
                        style = if (estrecho) MaterialTheme.typography.labelSmall.copy(letterSpacing = 0.sp)
                        else MaterialTheme.typography.labelMedium,
                    )
                },
                // Si ni con letra chica caben, solo la pestaña activa muestra su nombre (patrón de Material)
                alwaysShowLabel = !sinNombres,
                colors = if (esRegistrar) {
                    NavigationBarItemDefaults.colors(indicatorColor = Color.Transparent)
                } else {
                    NavigationBarItemDefaults.colors(
                        indicatorColor = MaterialTheme.colorScheme.secondaryContainer,
                        selectedIconColor = MaterialTheme.colorScheme.primary,
                        selectedTextColor = MaterialTheme.colorScheme.primary,
                        unselectedIconColor = MaterialTheme.colorScheme.onSurfaceVariant,
                        unselectedTextColor = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                },
            )
        }
    }
}

/**
 * Insignia de Actividad: pendientes + rechazados. Roja si hay rechazados (una aplicación real que no
 * quedó registrada requiere acción); verde si solo hay pendientes (se envían solos).
 */
@Composable
private fun IconoConInsignia(p: Pestana, pendientes: Int, rechazados: Int) {
    val total = pendientes + rechazados
    val hayRechazos = rechazados > 0
    BadgedBox(
        badge = {
            Badge(
                containerColor = if (hayRechazos) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary,
                contentColor = if (hayRechazos) MaterialTheme.colorScheme.onError else MaterialTheme.colorScheme.onPrimary,
                modifier = Modifier.semantics {
                    contentDescription = buildString {
                        if (pendientes > 0) append("$pendientes por enviar. ")
                        if (rechazados > 0) append("$rechazados rechazados.")
                    }
                },
            ) { Text(if (total > 99) "99+" else "$total") }
        },
    ) {
        Icon(painterResource(p.icono), contentDescription = null)
    }
}

@Composable
internal fun MenuCuenta(perfil: Perfil, onLector: () -> Unit = {}, onCerrarSesion: () -> Unit) {
    var abierto by remember { mutableStateOf(false) }
    val uri = LocalUriHandler.current
    val iniciales = (perfil.nombres.take(1) + perfil.apellidos.take(1)).uppercase()
    Box(Modifier.padding(end = 8.dp, start = 4.dp)) {
        // Avatar con iniciales en vez de un ícono genérico.
        Box(
            modifier = Modifier
                .size(38.dp)
                .clip(CircleShape)
                .background(MaterialTheme.colorScheme.primary)
                .clickable(onClickLabel = "Cuenta") { abierto = true },
            contentAlignment = Alignment.Center,
        ) {
            Text(iniciales.ifBlank { "?" }, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onPrimary)
        }
        DropdownMenu(expanded = abierto, onDismissRequest = { abierto = false }, shape = MaterialTheme.shapes.large) {
            Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp)) {
                Text("${perfil.nombres} ${perfil.apellidos}", style = MaterialTheme.typography.titleSmall)
                Text(
                    etiquetaRol(perfil.rol),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            HorizontalDivider()
            DropdownMenuItem(
                text = {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("Lector de bastón")
                        EtiquetaBeta(Modifier.padding(start = 8.dp))
                    }
                },
                leadingIcon = { Icon(painterResource(R.drawable.ic_lector), contentDescription = null) },
                onClick = {
                    abierto = false
                    onLector()
                },
            )
            DropdownMenuItem(
                text = { Text("Abrir panel web") },
                leadingIcon = { Icon(painterResource(R.drawable.ic_abrir), contentDescription = null) },
                onClick = {
                    abierto = false
                    uri.openUri(URL_PANEL)
                },
            )
            DropdownMenuItem(
                text = { Text("Cerrar sesión", color = Urgente) },
                leadingIcon = { Icon(painterResource(R.drawable.ic_salir), contentDescription = null, tint = Urgente) },
                onClick = {
                    abierto = false
                    onCerrarSesion()
                },
            )
        }
    }
}

/** Panel web publicado en Cloudflare Workers (mismo sistema y cuentas que la app). */
const val URL_PANEL = "https://moncopulli-panel.itskay666.workers.dev/"

private fun etiquetaRol(rol: String) = when (rol) {
    "ADMIN" -> "Administrador"
    "OPERARIO" -> "Operario"
    "AUDITOR" -> "Auditor"
    else -> rol
}

/** Título de la barra superior; con [beta] agrega la etiqueta de función en prueba. */
@Composable
internal fun TituloBarra(texto: String, beta: Boolean = false) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(
            texto,
            style = MaterialTheme.typography.headlineSmall,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f, fill = false),
        )
        if (beta) EtiquetaBeta(Modifier.padding(start = 8.dp))
    }
}

/** Botón translúcido del lector de bastón (en prueba), presente en todas las pestañas. */
@Composable
internal fun BotonLectorFlotante(onClick: () -> Unit) {
    // La etiqueta va fuera del botón (encima de su borde) para que no la recorte el círculo
    Box(Modifier.padding(top = 10.dp, end = 6.dp)) {
        FloatingActionButton(
            onClick = onClick,
            shape = CircleShape,
            containerColor = MaterialTheme.colorScheme.primary.copy(alpha = 0.85f),
            contentColor = MaterialTheme.colorScheme.onPrimary,
            elevation = FloatingActionButtonDefaults.elevation(defaultElevation = 3.dp),
            modifier = Modifier.semantics { contentDescription = "Lector de bastón (en prueba)" },
        ) {
            Icon(painterResource(R.drawable.ic_lector), contentDescription = null)
        }
        EtiquetaBeta(Modifier.align(Alignment.TopEnd).offset(x = 6.dp, y = (-10).dp))
    }
}
