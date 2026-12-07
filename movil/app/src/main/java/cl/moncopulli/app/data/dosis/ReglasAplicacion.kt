package cl.moncopulli.app.data.dosis

import cl.moncopulli.app.data.ZONA_CHILE
import cl.moncopulli.app.data.inventario.LoteStock
import cl.moncopulli.app.data.inventario.MedicamentoStock
import java.time.LocalDate
import java.time.OffsetDateTime

/** Días hacia atrás que acepta el servidor (fn_aplicar_dosis, migración 0023). Más atrás, solo un ADMIN desde el panel. */
const val DIAS_ATRAS_MAX = 7L

enum class RevisionFecha { FUTURA, HOY, OTRO_DIA, ANTIGUA }

/**
 * Cómo es la fecha de aplicación respecto de [ahora]. null = "ahora" (HOY).
 * OTRO_DIA pide confirmar (el resguardo de leche se cuenta desde esa fecha); ANTIGUA el servidor la rechaza.
 */
fun revisarFecha(fecha: OffsetDateTime?, ahora: OffsetDateTime): RevisionFecha = when {
    fecha == null -> RevisionFecha.HOY
    fecha.isAfter(ahora.plusMinutes(5)) -> RevisionFecha.FUTURA
    fecha.isBefore(ahora.minusDays(DIAS_ATRAS_MAX)) -> RevisionFecha.ANTIGUA
    fecha.atZoneSameInstant(ZONA_CHILE).toLocalDate() == ahora.atZoneSameInstant(ZONA_CHILE).toLocalDate() -> RevisionFecha.HOY
    else -> RevisionFecha.OTRO_DIA
}

const val MSG_FECHA_ANTIGUA =
    "La fecha tiene más de $DIAS_ATRAS_MAX días. Revisa el día; si es correcta, pide a un administrador que la registre desde el panel."
const val MSG_CONFIRMAR_FECHA = "Marca la casilla para confirmar que la fecha es correcta."

/**
 * Lotes que el servidor aceptaría para [cantidad]: no vencidos ese día (ni hoy) y con stock suficiente.
 * El que vence primero va arriba (es el que se marca por defecto, igual que antes).
 */
fun lotesQueAlcanzan(m: MedicamentoStock?, cantidad: Double?, dia: LocalDate, hoy: LocalDate): List<LoteStock> {
    if (m == null || cantidad == null || cantidad <= 0) return emptyList()
    val desde = if (dia.isAfter(hoy)) dia else hoy
    return m.lotes
        .filter { !it.vencimiento.isBefore(desde) && it.stock >= cantidad }
        .sortedWith(compareBy<LoteStock>({ it.vencimiento }, { it.id }))
}

/**
 * Lote que se envía al servidor: con un solo lote (o ninguno, o la lista sin cargar) va null y el servidor usa el
 * que vence primero, como siempre. Con varios, el elegido; si no se eligió o ya no está, el primero de la lista.
 */
fun loteParaEnviar(lotes: List<LoteStock>, elegido: Long?): Long? = when {
    lotes.size <= 1 -> null
    elegido != null && lotes.any { it.id == elegido } -> elegido
    else -> lotes.first().id
}
