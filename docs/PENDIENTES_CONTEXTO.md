# Contexto común para los hilos de trabajo (Moncopulli)

Proyecto: /home/user/moncopullis (git, rama `claude/magical-bell-tauih3`). Sistema de trazabilidad sanitaria e
inventario de medicamentos de la lechería Agrícola Moncopulli (Puyehue). Todo en español de Chile: código,
comentarios, mensajes y textos de interfaz. Usuarios finales: operarios de campo, muchos de 60+ años →
textos cortos, claros, sin jerga técnica, sin flechas decorativas, sin "relleno". Sin ids ni true/false visibles.

## Piezas
- `supabase/migrations/0001..0017` (PostgreSQL 17 en Supabase, proyecto `gagxfsyrsrfnjuseengj`). 18 tablas, RLS en todas.
  Escrituras SOLO por funciones SECURITY DEFINER `fn_*` que llaman `fn_exigir_rol(ARRAY[...])` (devuelve id de usuario),
  validan con `fn_error('mensaje')` (ERRCODE P0001, el panel muestra el texto) y auditan con
  `fn_auditar(usuario, accion, entidad, entidad_id, descripcion, cambios jsonb)`. Origen de la auditoría en
  `current_setting('moncopulli.origen')` (WEBAPP por defecto, TELEGRAM, APPMOVIL, SISTEMA).
  Funciones de app: `fn_app_aplicar_dosis`, `fn_app_omitir_dosis`, `fn_app_registrar_salida`, `fn_app_registrar_aplicacion` (0014/0015).
  Bot: `fn_bot_*` en 0008/0009/0010 (clave del bot validada con `fn_bot_validar`, usuario con `fn_bot_usuario_vinculado`,
  actuar como el usuario con `fn_bot_actuar_como`). 0017 = `fn_desvincular_telegram`.
  Pruebas SQL en `supabase/tests/00NN_*.sql`: todo dentro de BEGIN ... ROLLBACK, simulan roles con
  `set_config('request.jwt.claims', json_build_object('sub', ..., 'role','authenticated')::text, true)`.
- `panel/`: React 18 + TS + Vite + React Router 7 + framer-motion + supabase-js. Estilos en `panel/src/index.css`
  (diseño v4 al final: vidrio, fuente Inter, letra grande). Componentes: Dialogo (con X y fondo bloqueado), Tabla,
  Filtros, Estado (Esqueleto/Vista/Insignia), FormularioDialogo, MenuCuenta, Layout (nav con indicador deslizante,
  botón principal Registrar). Datos: `data/consultas.ts`, `data/ejecutar.ts` (RPC con mensajes amigables), `useConsulta`.
  Comandos (desde panel/): `npx tsc --noEmit`, `npx eslint .`, `npx vitest run`, `npm run build`.
  NO ejecutar `npm install`/`npm ci` (node_modules ya está listo; `fflate@0.8.3` ya instalado para generar .xlsx).
- `bot/`: Cloudflare Worker de Telegram (TypeScript). Pruebas: `cd bot && npm test` (node:test).
- `movil/`: app Android Kotlin/Compose (Hilt, Room, WorkManager, supabase-kt).

## Reglas para todos los hilos
1. Trabaja SOLO en los archivos que tu tarea dice que te pertenecen. Otros hilos editan el resto en paralelo.
   Si necesitas tocar un archivo ajeno, hazlo con cambios mínimos y quirúrgicos (Edit puntual), nunca reescribas el archivo.
2. `panel/src/index.css`: solo AGREGA al final con `cat >> ... <<'EOF'` y un comentario-marca de tu hilo. No lo reescribas.
3. NO hagas commit, stash, checkout, reset ni push. El hilo principal integra y hace commit.
4. NO publiques (ni panel ni bot). El hilo principal publica.
5. Base de datos de producción (Supabase MCP, project_id `gagxfsyrsrfnjuseengj`): puedes LEER libremente.
   Para tu migración: (a) escribe `supabase/migrations/00NN_nombre.sql` (BEGIN; ... COMMIT;) y su prueba
   `supabase/tests/00NN_pruebas_*.sql`; (b) prueba primero ejecutando migración + prueba dentro de una sola transacción
   que termina en ROLLBACK (execute_sql); (c) si pasa, aplica la migración de verdad con execute_sql (sin BEGIN/COMMIT)
   y regístrala: `INSERT INTO supabase_migrations.schema_migrations(version, name, statements) VALUES ('00NN','nombre', ARRAY['<sql>'])`;
   (d) vuelve a correr la prueba (ROLLBACK) contra producción y confirma que pasa y que no quedan datos de prueba.
   Nunca borres ni modifiques datos reales.
6. Capturas/servidores locales: usa SOLO tu puerto asignado. Chromium + Playwright ya están instalados (`require('playwright')`).
   Para el panel con datos falsos puedes compilar con `VITE_SUPABASE_URL=http://127.0.0.1:<puerto_mock> VITE_SUPABASE_ANON_KEY=falso npx vite build --outDir <tu_dir>/dist`
   y servir con `npx vite preview --outDir <tu_dir>/dist --port <puerto_web> --strictPort`, con un mock HTTP propio.
   Hay un mock de ejemplo en /tmp/claude-0/-home-user-moncopullis/04dc2412-12be-5a62-aad6-4e9c4796bca8/scratchpad/web/mock.js (cópialo a tu carpeta; no lo edites).
7. Al terminar, deja: la lista exacta de archivos tocados, cómo lo probaste (comandos y resultados reales), capturas en tu carpeta,
   y cualquier pendiente o riesgo. No inventes resultados: si algo no se pudo probar, dilo.

## Estado al 07-12-2026 (para continuar en otra sesión)
- Hecho y aplicado en Supabase: migraciones 0018 (bot dosis), 0019 (tiempo real), 0020 (exportación/nombres), 0021 (bot: "Sin DIIO" y sin botones de registrar para el AUDITOR).
- Hecho en código (sin publicar): bot nuevo (botones Registrar dosis / Registrar tratamiento), panel (Dosis por aplicar, tiempo real, logo nuevo), app Android (logo + Inter).
- Hilo C (Exportar a Excel + filtro por persona en Historial): revisado el 07-12-2026, está completo.
- Revisión final 07-12-2026: migraciones 0021 y 0022 aplicadas; tarea diaria en el bot para que Supabase no se pause (bot/src/mantener.ts, wrangler.toml [triggers]); informe de carga en docs/CARGA_200_USUARIOS.md.
- Correcciones de la revisión final (rama claude/correcciones-revision-final): migración 0023 (fecha máx. 7 días atrás, lote elegido en app y bot, anulación con dos opciones, stock_actual sumado, search_path, índices, último acceso), bot solo en chat privado y con botón por lote, panel (aviso de fecha, anulación, letras), app (lote y aviso de fecha). PENDIENTE: aplicar 0023 en Supabase ANTES de publicar bot, panel y APK.
- Pendiente: publicar panel (cd panel && npm run build && npx wrangler deploy) y bot (cd bot && npx wrangler deploy). Respaldo del 06-12: falsa alarma (una exportación entró entre el dump y el conteo); corregido en respaldo.yml.
