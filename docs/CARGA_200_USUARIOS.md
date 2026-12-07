# Qué pasa con 200 personas usando el sistema al mismo tiempo

Estimación del 07-12-2026, hecha leyendo el código y los límites oficiales del plan gratis de Supabase.
No se corrió una prueba de carga contra la base de producción: las pruebas de `pruebas/carga` (k6, hasta
400 usuarios simulados) solo llaman al panel y a las rutas públicas del bot, que respondieron en 51 ms (p95).

## Límites del plan gratis que importan (verificados en supabase.com)

| Recurso | Límite gratis |
|---|---|
| Conexiones de tiempo real a la vez | 200 |
| Mensajes de tiempo real por segundo | 100 |
| Mensajes de tiempo real al mes | 2 millones |
| Pausa por inactividad | tras ~1 semana con poca actividad en la base |

Fuentes: [límites de Realtime](https://supabase.com/docs/guides/realtime/limits),
[pausa de proyectos](https://supabase.com/docs/guides/platform/free-project-pausing).

## Cómo se comporta cada pieza

- **Panel (Cloudflare):** sin problema. Son archivos estáticos.
- **Bot de Telegram:** sin problema. Cada mensaje es una consulta corta y los repetidos se descartan.
- **App Android:** sin problema. No usa tiempo real; envía lo pendiente cuando hay señal.
- **Tiempo real del panel:** es el cuello de botella.
  - Cada pestaña abierta usa 1 de las 200 conexiones. La 201 no queda "En vivo",
    pero sigue funcionando: se actualiza sola cada 20 s.
  - Aplicar una dosis cambia 5 tablas (dosis, lote, medicamento, movimiento e historial).
    Con 200 pestañas abiertas eso genera unos 1.000 mensajes en menos de 1 segundo, sobre el límite de 100 por segundo.
    Supabase puede cortar mensajes o desconectar pestañas.
    Las pantallas igual se corrigen solas al reconectar, porque vuelven a consultar.
  - Mensajes al mes: con 200 pestañas abiertas todo el día alcanza para unas 2.000 dosis al mes.
- **Base de datos:** después de cada cambio, cada pestaña vuelve a consultar.

## Lo que ya se corrigió (07-12-2026)

1. El contador "Dosis por aplicar" ahora se cuenta en la base. Antes bajaba hasta 500 filas solo para contarlas.
2. Cada pestaña espera entre 0 y 3 s, al azar, antes de volver a consultar.
   Así 200 pestañas no consultan en el mismo instante.
3. El respaldo de cada 20 s solo consulta si el tiempo real está desconectado.
4. Las reglas de lectura (RLS) calculan el rol una vez por consulta y no por fila (migración 0022).
5. La pantalla de dosis avisa si hay más de 500 programadas.

## Qué hacer si de verdad habrá 200 personas a la vez

1. **Publicar menos tablas en tiempo real** (cambio chico): dejar solo `dosis` y `alerta`.
   Baja los mensajes unas 4 veces. Los cambios de stock se verían al recargar o al volver a la pestaña.
2. **Un solo aviso por cambio** (cambio mediano): un trigger que mande un único mensaje "hubo cambios"
   por operación, en vez de uno por tabla.
3. **Plan Pro de Supabase:** 500 conexiones, 500 mensajes por segundo y sin pausas por inactividad.
   Revisar el precio vigente en supabase.com/pricing.

Para una lechería con 5 a 20 personas conectadas a la vez, el plan gratis alcanza con margen.
