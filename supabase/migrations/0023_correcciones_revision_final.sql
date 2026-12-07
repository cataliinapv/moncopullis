-- 0023: correcciones de la revisión final (07-12-2026).
--   1. Fecha de aplicación: como máximo 7 días hacia atrás. Solo un ADMIN puede pasar ese límite, desde el panel
--      y con motivo (queda en la auditoría). Evita que un año mal escrito deje el resguardo de leche ya vencido.
--   2. Lote elegido: la app y el bot pueden indicar el lote del frasco usado (p_lote_id / p_lote). Sin lote, sigue
--      el de siempre (el vigente que vence primero). fn_bot_lotes lista los lotes que alcanzan para la dosis.
--   3. Anular tratamiento con dos opciones: «no se aplicó» (devuelve stock y quita resguardo, como antes) o
--      «se aplicó, registro con error» (las dosis aplicadas se mantienen: no vuelve stock y el resguardo sigue).
--   4. stock_actual del medicamento se suma o resta (antes se recalculaba con un SUM que podía leer una foto vieja
--      si dos transacciones movían lotes distintos del mismo medicamento a la vez).
--   5. search_path fijo en las 7 funciones que el asesor de Supabase marcó.
--   6. Índices para las claves foráneas sin índice.
--   7. ultimo_acceso: fn_registrar_acceso() lo anota al iniciar sesión (panel y app); se rellena desde Auth.
BEGIN;

-- ---------------------------------------------------------------------------------------------
-- 1. fn_aplicar_dosis con límite de 7 días (todas las vías pasan por aquí: panel, app y bot)
-- ---------------------------------------------------------------------------------------------
DROP FUNCTION fn_aplicar_dosis(bigint, bigint, timestamptz);
CREATE FUNCTION fn_aplicar_dosis(p_dosis_id bigint, p_lote_id bigint, p_fecha_aplicada timestamptz,
                                 p_motivo_fecha text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_u     bigint := fn_exigir_rol(ARRAY['ADMIN', 'OPERARIO']);
  v_d     dosis;
  v_l     lote;
  v_t     tratamiento;
  v_resg  smallint;
  v_mov   bigint;
  v_fecha timestamptz := COALESCE(p_fecha_aplicada, now());
  v_mot   text := NULLIF(btrim(p_motivo_fecha), '');
BEGIN
  SELECT * INTO v_d FROM dosis WHERE id = p_dosis_id FOR UPDATE;
  IF NOT FOUND THEN PERFORM fn_error('La dosis no existe.'); END IF;
  IF v_d.estado <> 'PROGRAMADA' THEN PERFORM fn_error('Solo se puede aplicar una dosis programada.'); END IF;
  SELECT * INTO v_t FROM tratamiento WHERE id = v_d.tratamiento_id;
  IF v_t.fecha_anulacion IS NOT NULL THEN PERFORM fn_error('El tratamiento está anulado.'); END IF;
  IF v_fecha > now() + interval '5 minutes' THEN PERFORM fn_error('La fecha de aplicación no puede ser futura.'); END IF;
  IF v_fecha < now() - interval '7 days' THEN
    IF (SELECT rol FROM usuario WHERE id = v_u) <> 'ADMIN' OR v_mot IS NULL THEN
      PERFORM fn_error('La fecha de aplicación tiene más de 7 días. Revisa la fecha; si es correcta, '
                       || 'un administrador debe registrarla desde el panel indicando el motivo.');
    END IF;
    IF length(v_mot) > 200 THEN PERFORM fn_error('El motivo de la fecha admite hasta 200 caracteres.'); END IF;
  END IF;

  SELECT * INTO v_l FROM lote WHERE id = p_lote_id FOR UPDATE;
  IF NOT FOUND OR v_l.medicamento_id <> v_d.medicamento_id THEN PERFORM fn_error('Elige un lote del medicamento indicado.'); END IF;
  IF NOT v_l.activo THEN PERFORM fn_error('El lote está inactivo.'); END IF;
  IF v_l.fecha_vencimiento < v_fecha::date THEN PERFORM fn_error('El lote ' || v_l.numero_lote || ' está vencido.'); END IF;
  IF v_l.stock_lote < v_d.cantidad THEN
    PERFORM fn_error('Stock insuficiente: el lote ' || v_l.numero_lote || ' tiene ' || v_l.stock_lote || ' y la dosis requiere ' || v_d.cantidad || '.');
  END IF;

  SELECT resguardo_leche_dias INTO v_resg FROM medicamento WHERE id = v_d.medicamento_id;
  UPDATE dosis SET estado = 'APLICADA', lote_id = v_l.id, fecha_aplicada = v_fecha, aplicado_por = v_u, origen = fn_origen(),
         fin_resguardo_leche = CASE WHEN v_resg > 0 THEN v_fecha + make_interval(days => v_resg) END
   WHERE id = p_dosis_id;
  INSERT INTO movimiento_inventario (uuid, medicamento_id, lote_id, tipo, cantidad, dosis_id, usuario_id, origen, fecha_evento)
  VALUES (gen_random_uuid(), v_d.medicamento_id, v_l.id, 'SALIDA_DOSIS', v_d.cantidad, v_d.id, v_u, fn_origen(), v_fecha)
  RETURNING id INTO v_mov;
  PERFORM fn_auditar(v_u, 'MODIFICAR', 'dosis', p_dosis_id,
                     'Dosis aplicada con lote ' || v_l.numero_lote
                     || CASE WHEN v_fecha < now() - interval '7 days' THEN '. Fecha de más de 7 días: ' || v_mot ELSE '' END,
                     jsonb_build_object('estado', jsonb_build_array('PROGRAMADA', 'APLICADA'),
                                        'lote_id', jsonb_build_array(NULL, v_l.id)));
  PERFORM fn_generar_alertas();
END $$;
REVOKE ALL ON FUNCTION fn_aplicar_dosis(bigint, bigint, timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION fn_aplicar_dosis(bigint, bigint, timestamptz, text) TO authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. App móvil: lote opcional. Sin p_lote_id, el vigente que vence primero (como antes).
-- ---------------------------------------------------------------------------------------------
DROP FUNCTION fn_app_aplicar_dosis(bigint, timestamptz);
CREATE FUNCTION fn_app_aplicar_dosis(p_dosis_id bigint, p_fecha_aplicada timestamptz DEFAULT NULL,
                                     p_lote_id bigint DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_u     bigint := fn_exigir_rol(ARRAY['ADMIN', 'OPERARIO']);
  v_fecha timestamptz := COALESCE(p_fecha_aplicada, now());
  v_d     dosis;
  v_m     medicamento;
  v_l     lote;
BEGIN
  PERFORM set_config('moncopulli.origen', 'APPMOVIL', true); -- 0015
  SELECT * INTO v_d FROM dosis WHERE id = p_dosis_id FOR UPDATE;
  IF NOT FOUND THEN PERFORM fn_error('La dosis no existe.'); END IF;
  IF v_d.estado = 'APLICADA' THEN
    IF v_d.aplicado_por = v_u THEN RETURN fn_app_resumen_dosis('ya_registrado', v_d.id); END IF;
    PERFORM fn_error('Esta dosis ya fue aplicada por otro usuario.');
  END IF;
  IF v_d.estado <> 'PROGRAMADA' THEN PERFORM fn_error('Solo se puede aplicar una dosis programada.'); END IF;
  IF v_fecha > now() + interval '5 minutes' THEN PERFORM fn_error('La fecha de aplicación no puede ser futura.'); END IF;
  SELECT * INTO v_m FROM medicamento WHERE id = v_d.medicamento_id;
  IF p_lote_id IS NOT NULL THEN
    v_l.id := p_lote_id; -- fn_aplicar_dosis valida medicamento, vencimiento y stock del lote elegido
  ELSE
    SELECT * INTO v_l FROM lote
     WHERE medicamento_id = v_d.medicamento_id AND activo AND stock_lote >= v_d.cantidad
       AND fecha_vencimiento >= GREATEST(current_date, v_fecha::date)
     ORDER BY fecha_vencimiento, id LIMIT 1 FOR UPDATE;
    IF NOT FOUND THEN
      PERFORM fn_error('Stock insuficiente: ningún lote vigente de ' || v_m.nombre_comercial || ' tiene ' || v_d.cantidad || ' ' || v_m.unidad_base || '.');
    END IF;
  END IF;
  PERFORM fn_aplicar_dosis(v_d.id, v_l.id, v_fecha);
  RETURN fn_app_resumen_dosis('creado', v_d.id);
END $$;
REVOKE ALL ON FUNCTION fn_app_aplicar_dosis(bigint, timestamptz, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION fn_app_aplicar_dosis(bigint, timestamptz, bigint) TO authenticated;

DROP FUNCTION fn_app_registrar_aplicacion(uuid, text, bigint, numeric, text, timestamptz, text, text);
CREATE FUNCTION fn_app_registrar_aplicacion(
  p_uuid uuid, p_diio text, p_medicamento_id bigint, p_cantidad numeric, p_indicado_por text,
  p_fecha_aplicada timestamptz DEFAULT NULL, p_motivo text DEFAULT NULL, p_observaciones text DEFAULT NULL,
  p_lote_id bigint DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_u     bigint := fn_exigir_rol(ARRAY['ADMIN', 'OPERARIO']);
  v_diio  text := btrim(p_diio);
  v_ind   text := NULLIF(btrim(p_indicado_por), '');
  v_mot   text := NULLIF(btrim(p_motivo), '');
  v_obs   text := NULLIF(btrim(p_observaciones), '');
  v_cant  numeric := round(p_cantidad, 2);
  v_fecha timestamptz := COALESCE(p_fecha_aplicada, now());
  v_prev  tratamiento;
  v_a     animal;
  v_m     medicamento;
  v_l     lote;
  v_t     bigint;
  v_dosis bigint;
BEGIN
  PERFORM set_config('moncopulli.origen', 'APPMOVIL', true); -- 0015
  IF p_uuid IS NULL THEN PERFORM fn_error('Falta el identificador del registro.'); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_uuid::text, 0));
  SELECT * INTO v_prev FROM tratamiento WHERE uuid = p_uuid;
  IF FOUND THEN
    IF v_prev.creado_por <> v_u THEN PERFORM fn_error('Ese registro pertenece a otro usuario.'); END IF;
    SELECT id INTO v_dosis FROM dosis WHERE tratamiento_id = v_prev.id ORDER BY id LIMIT 1;
    RETURN jsonb_build_object('tratamiento_id', v_prev.id) || fn_app_resumen_dosis('ya_registrado', v_dosis);
  END IF;
  IF v_diio IS NULL OR v_diio !~ '^[0-9]{9}$' THEN PERFORM fn_error('El DIIO debe tener 9 dígitos.'); END IF;
  SELECT * INTO v_a FROM animal WHERE diio = v_diio;
  IF NOT FOUND THEN PERFORM fn_error('No existe un animal con DIIO ' || v_diio || '.'); END IF;
  IF v_a.fecha_baja IS NOT NULL THEN PERFORM fn_error('El animal ' || v_diio || ' está dado de baja.'); END IF;
  IF v_ind IS NULL THEN PERFORM fn_error('Indica quién prescribe el tratamiento.'); END IF;
  IF length(v_ind) > 120 THEN PERFORM fn_error('Quien prescribe admite hasta 120 caracteres.'); END IF;
  IF length(v_mot) > 200 THEN PERFORM fn_error('El motivo admite hasta 200 caracteres.'); END IF;
  IF v_cant IS NULL OR v_cant <= 0 THEN PERFORM fn_error('La cantidad debe ser mayor que 0.'); END IF;
  IF v_cant > 99999999.99 THEN PERFORM fn_error('La cantidad es demasiado grande.'); END IF;
  IF v_fecha > now() + interval '5 minutes' THEN PERFORM fn_error('La fecha de aplicación no puede ser futura.'); END IF;
  SELECT * INTO v_m FROM medicamento WHERE id = p_medicamento_id AND activo;
  IF NOT FOUND THEN PERFORM fn_error('El medicamento no existe o está inactivo.'); END IF;
  IF p_lote_id IS NOT NULL THEN
    SELECT * INTO v_l FROM lote WHERE id = p_lote_id AND medicamento_id = v_m.id FOR UPDATE;
    IF NOT FOUND THEN PERFORM fn_error('Elige un lote del medicamento indicado.'); END IF;
  ELSE
    SELECT * INTO v_l FROM lote
     WHERE medicamento_id = v_m.id AND activo AND stock_lote >= v_cant
       AND fecha_vencimiento >= GREATEST(current_date, v_fecha::date)
     ORDER BY fecha_vencimiento, id LIMIT 1 FOR UPDATE;
    IF NOT FOUND THEN
      PERFORM fn_error('Stock insuficiente: ningún lote vigente de ' || v_m.nombre_comercial || ' tiene ' || v_cant || ' ' || v_m.unidad_base || '.');
    END IF;
  END IF;
  INSERT INTO tratamiento (uuid, animal_id, indicado_por, motivo, observaciones, creado_por)
  VALUES (p_uuid, v_a.id, v_ind, v_mot, v_obs, v_u)
  RETURNING id INTO v_t;
  INSERT INTO dosis (uuid, tratamiento_id, medicamento_id, cantidad, estado, fecha_programada)
  VALUES (gen_random_uuid(), v_t, v_m.id, v_cant, 'PROGRAMADA', v_fecha)
  RETURNING id INTO v_dosis;
  PERFORM fn_auditar(v_u, 'CREAR', 'tratamiento', v_t,
                     'Registro en terreno desde la app móvil: ' || v_m.nombre_comercial || ' a DIIO ' || v_diio);
  PERFORM fn_aplicar_dosis(v_dosis, v_l.id, v_fecha);
  RETURN jsonb_build_object('tratamiento_id', v_t) || fn_app_resumen_dosis('creado', v_dosis);
END $$;
REVOKE ALL ON FUNCTION fn_app_registrar_aplicacion(uuid, text, bigint, numeric, text, timestamptz, text, text, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION fn_app_registrar_aplicacion(uuid, text, bigint, numeric, text, timestamptz, text, text, bigint) TO authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2b. Bot: lotes que alcanzan para una dosis o para un registro por confirmar, y lote opcional al aplicar
-- ---------------------------------------------------------------------------------------------
CREATE FUNCTION fn_bot_lotes(p_clave text, p_tg bigint, p_dosis bigint DEFAULT NULL, p_mensaje bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_med  bigint;
  v_cant numeric;
BEGIN
  PERFORM fn_bot_validar(p_clave);
  PERFORM fn_bot_usuario_operador(p_tg);
  IF p_dosis IS NOT NULL THEN
    SELECT medicamento_id, cantidad INTO v_med, v_cant FROM dosis WHERE id = p_dosis AND estado = 'PROGRAMADA';
  ELSE
    SELECT medicamento_id, cantidad_propuesta INTO v_med, v_cant FROM mensaje_bot
     WHERE id = p_mensaje AND telegram_from_id = p_tg AND estado = 'RECIBIDO';
  END IF;
  IF v_med IS NULL THEN RETURN '[]'::jsonb; END IF;
  RETURN COALESCE((SELECT jsonb_agg(x ORDER BY x.vence, x.id) FROM (
      SELECT l.id, l.numero_lote AS numero, l.fecha_vencimiento AS vence, l.stock_lote AS stock
        FROM lote l
       WHERE l.medicamento_id = v_med AND l.activo AND l.fecha_vencimiento >= current_date AND l.stock_lote >= v_cant
       ORDER BY l.fecha_vencimiento, l.id
       LIMIT 8) x), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION fn_bot_lotes(text, bigint, bigint, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION fn_bot_lotes(text, bigint, bigint, bigint) TO anon;

DROP FUNCTION fn_bot_aplicar_dosis(text, bigint, bigint);
CREATE FUNCTION fn_bot_aplicar_dosis(p_clave text, p_tg bigint, p_dosis bigint, p_lote bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_u usuario;
  v_d dosis;
  v_t tratamiento;
  v_m medicamento;
  v_l lote;
  v_estado text := 'ya_registrado';
BEGIN
  PERFORM fn_bot_validar(p_clave);
  v_u := fn_bot_usuario_operador(p_tg);
  PERFORM fn_bot_actuar_como(v_u);

  -- Bloquea la dosis: dos toques seguidos en Confirmar no la aplican dos veces.
  SELECT * INTO v_d FROM dosis WHERE id = p_dosis FOR UPDATE;
  IF NOT FOUND THEN PERFORM fn_error('No encontré esa dosis.'); END IF;
  SELECT * INTO v_t FROM tratamiento WHERE id = v_d.tratamiento_id;
  SELECT * INTO v_m FROM medicamento WHERE id = v_d.medicamento_id;

  IF v_d.estado = 'PROGRAMADA' THEN
    IF v_t.fecha_anulacion IS NOT NULL THEN PERFORM fn_error('El tratamiento de esa dosis fue anulado.'); END IF;
    IF p_lote IS NOT NULL THEN
      SELECT * INTO v_l FROM lote WHERE id = p_lote; -- fn_aplicar_dosis valida medicamento, vencimiento y stock
      IF NOT FOUND THEN PERFORM fn_error('Ese lote ya no existe.'); END IF;
    ELSE
      -- FEFO, como fn_app_aplicar_dosis: el lote vigente que vence antes y alcanza para la dosis.
      SELECT * INTO v_l FROM lote
       WHERE medicamento_id = v_d.medicamento_id AND activo AND stock_lote >= v_d.cantidad
         AND fecha_vencimiento >= current_date
       ORDER BY fecha_vencimiento, id LIMIT 1 FOR UPDATE;
      IF NOT FOUND THEN
        PERFORM fn_error('Stock insuficiente: ningún lote vigente de ' || v_m.nombre_comercial || ' tiene '
                         || v_d.cantidad || ' ' || v_m.unidad_base || '.');
      END IF;
    END IF;
    PERFORM fn_aplicar_dosis(v_d.id, v_l.id, now());
    SELECT * INTO v_d FROM dosis WHERE id = p_dosis;
    v_estado := 'aplicada';
  ELSIF v_d.estado = 'APLICADA' THEN
    SELECT * INTO v_l FROM lote WHERE id = v_d.lote_id;
  ELSE
    PERFORM fn_error('Esa dosis no se puede aplicar: está ' || lower(v_d.estado) || '.');
  END IF;

  RETURN jsonb_build_object(
    'estado', v_estado,
    'dosis_id', v_d.id,
    'diio', (SELECT diio FROM animal WHERE id = v_t.animal_id),
    'medicamento', v_m.nombre_comercial, 'cantidad', v_d.cantidad, 'unidad', v_m.unidad_base,
    'lote', v_l.numero_lote, 'resguardo_hasta', v_d.fin_resguardo_leche,
    'aplicado_por', (SELECT nombres || ' ' || apellidos FROM usuario WHERE id = v_d.aplicado_por),
    'fecha_aplicada', v_d.fecha_aplicada);
END $$;
REVOKE ALL ON FUNCTION fn_bot_aplicar_dosis(text, bigint, bigint, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION fn_bot_aplicar_dosis(text, bigint, bigint, bigint) TO anon;

DROP FUNCTION fn_bot_confirmar(text, bigint, bigint, boolean);
CREATE FUNCTION fn_bot_confirmar(p_clave text, p_tg bigint, p_mensaje bigint, p_confirmar boolean, p_lote bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_u     usuario;
  v_msg   mensaje_bot;
  v_a     animal;
  v_l     lote;
  v_t     bigint;
  v_dosis dosis;
BEGIN
  PERFORM fn_bot_validar(p_clave);
  v_u := fn_bot_usuario_vinculado(p_tg);
  SELECT * INTO v_msg FROM mensaje_bot WHERE id = p_mensaje AND telegram_from_id = p_tg FOR UPDATE;
  IF NOT FOUND THEN PERFORM fn_error('No encontré ese registro.'); END IF;
  IF v_msg.estado <> 'RECIBIDO' THEN PERFORM fn_error('Ese registro ya fue ' || lower(v_msg.estado) || '.'); END IF;

  IF NOT p_confirmar THEN
    UPDATE mensaje_bot SET estado = 'CANCELADO', fecha_respuesta = now() WHERE id = p_mensaje;
    RETURN jsonb_build_object('estado', 'CANCELADO');
  END IF;
  IF v_msg.fecha_recepcion < now() - interval '30 minutes' THEN
    UPDATE mensaje_bot SET estado = 'CANCELADO', fecha_respuesta = now(), detalle_error = 'Confirmación vencida' WHERE id = p_mensaje;
    RETURN jsonb_build_object('estado', 'CANCELADO', 'error', 'Pasaron más de 30 minutos. Envía el registro de nuevo.');
  END IF;

  BEGIN
    PERFORM fn_bot_actuar_como(v_u);
    SELECT * INTO v_a FROM animal WHERE diio = v_msg.animal_diio_propuesto;
    v_t := fn_crear_tratamiento(v_a.id,
             jsonb_build_object('indicado_por', 'Registro por Telegram de ' || v_u.nombres, 'motivo', left(v_msg.texto, 200)),
             jsonb_build_array(jsonb_build_object('medicamento_id', v_msg.medicamento_id, 'cantidad', v_msg.cantidad_propuesta,
                                                  'fecha_programada', now())));
    SELECT * INTO v_dosis FROM dosis WHERE tratamiento_id = v_t;
    IF p_lote IS NOT NULL THEN
      SELECT * INTO v_l FROM lote WHERE id = p_lote; -- fn_aplicar_dosis valida medicamento, vencimiento y stock
      IF NOT FOUND THEN PERFORM fn_error('Ese lote ya no existe.'); END IF;
    ELSE
      v_l := fn_bot_lote_fefo(v_msg.medicamento_id, v_msg.cantidad_propuesta);
      IF v_l.id IS NULL THEN PERFORM fn_error('Stock insuficiente: ya no queda un lote vigente con esa cantidad.'); END IF;
    END IF;
    PERFORM fn_aplicar_dosis(v_dosis.id, v_l.id, now());
  EXCEPTION WHEN raise_exception OR insufficient_privilege THEN
    UPDATE mensaje_bot SET estado = 'ERROR', fecha_respuesta = now(), detalle_error = left(SQLERRM, 300) WHERE id = p_mensaje;
    RETURN jsonb_build_object('estado', 'ERROR', 'error', SQLERRM);
  END;

  SELECT * INTO v_dosis FROM dosis WHERE id = v_dosis.id;
  UPDATE mensaje_bot SET estado = 'CONFIRMADO', dosis_id = v_dosis.id, fecha_respuesta = now() WHERE id = p_mensaje;
  RETURN jsonb_build_object('estado', 'CONFIRMADO', 'lote', v_l.numero_lote, 'resguardo_hasta', v_dosis.fin_resguardo_leche);
END $$;
REVOKE ALL ON FUNCTION fn_bot_confirmar(text, bigint, bigint, boolean, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION fn_bot_confirmar(text, bigint, bigint, boolean, bigint) TO anon;

-- ---------------------------------------------------------------------------------------------
-- 3. Anular tratamiento: p_se_aplico = true mantiene las dosis aplicadas (stock y resguardo)
-- ---------------------------------------------------------------------------------------------
DROP FUNCTION fn_anular_tratamiento(bigint, text);
CREATE FUNCTION fn_anular_tratamiento(p_id bigint, p_motivo text, p_se_aplico boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_u          bigint := fn_exigir_rol(ARRAY['ADMIN']);
  v_d          dosis;
  v_reversas   integer := 0;
  v_mantenidas integer := 0;
  v_motivo     text := left(btrim(p_motivo), 270);
BEGIN
  IF NULLIF(btrim(p_motivo), '') IS NULL THEN PERFORM fn_error('Indica el motivo de la anulación.'); END IF;
  IF p_se_aplico IS NULL THEN PERFORM fn_error('Indica si las dosis aplicadas se pusieron de verdad.'); END IF;
  UPDATE tratamiento SET fecha_anulacion = now(), motivo_anulacion = left(btrim(p_motivo), 300)
   WHERE id = p_id AND fecha_anulacion IS NULL;
  IF NOT FOUND THEN PERFORM fn_error('El tratamiento no existe o ya está anulado.'); END IF;

  FOR v_d IN SELECT * FROM dosis WHERE tratamiento_id = p_id AND estado IN ('PROGRAMADA', 'APLICADA') FOR UPDATE LOOP
    IF v_d.estado = 'APLICADA' AND p_se_aplico THEN
      -- El remedio sí se puso: la dosis queda aplicada, el stock no vuelve y el resguardo de leche sigue vigente.
      UPDATE dosis SET motivo_estado = 'Tratamiento anulado por registro con error; la dosis sí se aplicó: ' || v_motivo
       WHERE id = v_d.id;
      v_mantenidas := v_mantenidas + 1;
      CONTINUE;
    END IF;
    IF v_d.estado = 'APLICADA' THEN
      INSERT INTO movimiento_inventario (uuid, medicamento_id, lote_id, tipo, cantidad, dosis_id, usuario_id, origen, fecha_evento, observaciones)
      VALUES (gen_random_uuid(), v_d.medicamento_id, v_d.lote_id, 'REVERSA_DOSIS', v_d.cantidad, v_d.id, v_u, 'WEBAPP', now(),
              'Anulación del tratamiento ' || p_id);
      v_reversas := v_reversas + 1;
    END IF;
    UPDATE dosis SET estado = 'ANULADA', motivo_estado = 'Tratamiento anulado: ' || v_motivo WHERE id = v_d.id;
  END LOOP;

  PERFORM fn_auditar(v_u, 'ANULAR', 'tratamiento', p_id,
                     CASE WHEN p_se_aplico
                          THEN 'Tratamiento anulado por registro con error (' || v_mantenidas || ' dosis aplicadas se mantienen con su resguardo): '
                          ELSE 'Tratamiento anulado (' || v_reversas || ' dosis devueltas al stock): ' END
                     || btrim(p_motivo));
  PERFORM fn_generar_alertas();
END $$;
REVOKE ALL ON FUNCTION fn_anular_tratamiento(bigint, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION fn_anular_tratamiento(bigint, text, boolean) TO authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. stock_actual se suma o resta: correcto aunque dos transacciones muevan lotes distintos a la vez
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_mov_actualiza_stock() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  delta numeric := CASE WHEN NEW.tipo IN ('ENTRADA', 'REVERSA_DOSIS', 'ENTRADA_AJUSTE') THEN 1 ELSE -1 END * NEW.cantidad;
BEGIN
  UPDATE lote SET stock_lote = stock_lote + delta
   WHERE id = NEW.lote_id;   -- CHECK stock_lote >= 0 rechaza la salida si no alcanza
  PERFORM set_config('app.stock_update', 'on', true);
  UPDATE medicamento SET stock_actual = stock_actual + delta WHERE id = NEW.medicamento_id;
  PERFORM set_config('app.stock_update', 'off', true);
  RETURN NEW;
END $$;

-- Por si algo quedó descuadrado antes de este cambio (en producción, al 07-12-2026, no había diferencias)
DO $$
BEGIN
  PERFORM set_config('app.stock_update', 'on', true);
  UPDATE medicamento m SET stock_actual = s.total
    FROM (SELECT m2.id, COALESCE(SUM(l.stock_lote), 0) AS total
            FROM medicamento m2 LEFT JOIN lote l ON l.medicamento_id = m2.id GROUP BY m2.id) s
   WHERE s.id = m.id AND m.stock_actual <> s.total;
  PERFORM set_config('app.stock_update', 'off', true);
END $$;

-- ---------------------------------------------------------------------------------------------
-- 5. search_path fijo (asesor de Supabase: function_search_path_mutable)
-- ---------------------------------------------------------------------------------------------
ALTER FUNCTION fn_solo_insercion() SET search_path = public;
ALTER FUNCTION fn_mov_lote_de_dosis() SET search_path = public;
ALTER FUNCTION fn_error(text) SET search_path = public;
ALTER FUNCTION fn_texto(jsonb, text) SET search_path = public;
ALTER FUNCTION fn_rut_valido(text) SET search_path = public;
ALTER FUNCTION fn_medicamento_protege_stock() SET search_path = public;

-- ---------------------------------------------------------------------------------------------
-- 6. Índices de claves foráneas (asesor: unindexed_foreign_keys). Las compuestas reemplazan a las de una columna.
-- ---------------------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS alerta_dosis_idx        ON alerta (dosis_id);
CREATE INDEX IF NOT EXISTS alerta_lote_idx         ON alerta (lote_id);
CREATE INDEX IF NOT EXISTS alerta_medicamento_idx  ON alerta (medicamento_id);
CREATE INDEX IF NOT EXISTS alerta_resuelta_por_idx ON alerta (resuelta_por);
CREATE INDEX IF NOT EXISTS alerta_tratamiento_idx  ON alerta (tratamiento_id);
CREATE INDEX IF NOT EXISTS animal_madre_idx        ON animal (madre_id);
CREATE INDEX IF NOT EXISTS animal_propietario_idx  ON animal (propietario_id);
CREATE INDEX IF NOT EXISTS documento_usuario_idx   ON documento_veterinario (usuario_id);
CREATE INDEX IF NOT EXISTS importacion_usuario_idx ON importacion (usuario_id);
CREATE INDEX IF NOT EXISTS mensaje_bot_medicamento_idx ON mensaje_bot (medicamento_id);
CREATE INDEX IF NOT EXISTS mensaje_bot_usuario_idx     ON mensaje_bot (usuario_id);
CREATE INDEX IF NOT EXISTS tratamiento_animal_idx      ON tratamiento (animal_id);
CREATE INDEX IF NOT EXISTS tratamiento_creado_por_idx  ON tratamiento (creado_por);
CREATE INDEX IF NOT EXISTS dosis_lote_med_idx ON dosis (lote_id, medicamento_id);
DROP INDEX IF EXISTS dosis_lote_idx;
CREATE INDEX IF NOT EXISTS mov_lote_med_idx   ON movimiento_inventario (lote_id, medicamento_id);
DROP INDEX IF EXISTS mov_lote_idx;
CREATE INDEX IF NOT EXISTS mov_dosis_med_idx  ON movimiento_inventario (dosis_id, medicamento_id);

-- ---------------------------------------------------------------------------------------------
-- 7. Último acceso: lo anota el panel y la app al iniciar sesión
-- ---------------------------------------------------------------------------------------------
CREATE FUNCTION fn_registrar_acceso() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE usuario SET ultimo_acceso = now() WHERE auth_user_id = auth.uid() AND activo;
END $$;
REVOKE ALL ON FUNCTION fn_registrar_acceso() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION fn_registrar_acceso() TO authenticated;

UPDATE usuario u SET ultimo_acceso = a.last_sign_in_at
  FROM auth.users a
 WHERE a.id = u.auth_user_id AND a.last_sign_in_at IS NOT NULL AND u.ultimo_acceso IS NULL;

COMMIT;
