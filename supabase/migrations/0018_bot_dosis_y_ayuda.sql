-- 0018: el bot muestra y aplica las dosis programadas, y guía mejor a quien no está vinculado.
--   1. fn_bot_usuario_vinculado: mensaje nuevo que explica cómo vincular desde el panel (cada persona genera su
--      propio código desde la 0009). Misma lógica de seguridad: solo cambia el texto.
--   2. fn_bot_vincular: acepta el código con espacios ("123 456"); mensajes más claros. Misma lógica de seguridad.
--   3. fn_bot_dosis_pendientes: dosis PROGRAMADAS (atrasadas y próximas 24 h), máx. 10.
--   4. fn_bot_aplicar_dosis: aplica una dosis programada como el usuario vinculado, con origen TELEGRAM.
--      Usa fn_aplicar_dosis (0008), el mismo camino del panel y la app: stock, resguardo, auditoría y alertas.
--      El lote se elige por FEFO igual que fn_app_aplicar_dosis. (No se llama a fn_app_aplicar_dosis porque
--      esa función fija el origen APPMOVIL.) Idempotente: si la dosis ya estaba aplicada responde 'ya_registrado'.
--   5. fn_bot_animal: agrega 'tratamientos', 'pendientes' y quién aplicó cada dosis ('por').
--      Las claves anteriores no cambian (compatible con el bot ya publicado).
BEGIN;

-- 1. Mensaje para quien no está vinculado (lo usan todas las fn_bot_*).
CREATE OR REPLACE FUNCTION fn_bot_usuario_vinculado(p_tg bigint) RETURNS usuario
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v usuario;
BEGIN
  SELECT * INTO v FROM usuario WHERE telegram_user_id = p_tg AND activo;
  IF NOT FOUND THEN
    PERFORM fn_error(E'Tu cuenta de Telegram no está vinculada.\n'
                     'En el panel toca tus iniciales (arriba a la derecha), pulsa Vincular Telegram y envía aquí:\n'
                     '/vincular tu-correo código\n'
                     'Si en ese menú aparece Desvincular Telegram, tu cuenta está unida a otro Telegram: desvincúlala primero.');
  END IF;
  RETURN v;
END $$;

-- 2. Vincular: igual que la 0009, pero el código se compara sin espacios y los mensajes orientan mejor.
CREATE OR REPLACE FUNCTION fn_bot_vincular(p_clave text, p_tg bigint, p_correo text, p_codigo text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v       usuario;
  v_otro  usuario;
  v_cod   text := regexp_replace(COALESCE(p_codigo, ''), '\s', '', 'g');
  c_falla CONSTANT text := 'Código incorrecto o vencido. Revisa el correo y el código, o genera uno nuevo en el panel.';
BEGIN
  PERFORM fn_bot_validar(p_clave);
  PERFORM set_config('moncopulli.origen', 'TELEGRAM', true);
  SELECT * INTO v_otro FROM usuario WHERE telegram_user_id = p_tg;
  IF FOUND THEN
    PERFORM fn_error('Este Telegram ya está vinculado a la cuenta de ' || v_otro.nombres || ' ' || v_otro.apellidos
                     || '. Para cambiarla, en el panel pulsa Desvincular Telegram.');
  END IF;
  SELECT * INTO v FROM usuario WHERE lower(email) = lower(btrim(p_correo)) AND activo FOR UPDATE;
  IF NOT FOUND OR v.telegram_codigo_hash IS NULL OR v.telegram_codigo_expira < now() OR v.telegram_codigo_intentos >= 3 THEN
    RETURN c_falla;
  END IF;
  IF v.telegram_codigo_hash <> encode(sha256(convert_to(v_cod, 'UTF8')), 'hex') THEN
    UPDATE usuario SET telegram_codigo_intentos = telegram_codigo_intentos + 1 WHERE id = v.id;
    RETURN c_falla;
  END IF;
  UPDATE usuario SET telegram_user_id = p_tg, telegram_codigo_hash = NULL, telegram_codigo_expira = NULL,
                     telegram_codigo_intentos = 0
   WHERE id = v.id;
  PERFORM fn_auditar(v.id, 'MODIFICAR', 'usuario', v.id, 'Cuenta vinculada a Telegram',
                     jsonb_build_object('telegram_user_id', jsonb_build_array(NULL, p_tg)));
  RETURN 'Listo, ' || v.nombres || '. Tu cuenta quedó vinculada. Usa los botones de abajo.';
END $$;

-- Utilidad interna: usuario vinculado que puede registrar (ADMIN u OPERARIO).
CREATE OR REPLACE FUNCTION fn_bot_usuario_operador(p_tg bigint) RETURNS usuario
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v usuario := fn_bot_usuario_vinculado(p_tg);
BEGIN
  IF v.rol NOT IN ('ADMIN', 'OPERARIO') THEN PERFORM fn_error('Tu rol no permite registrar dosis.'); END IF;
  RETURN v;
END $$;

-- 3. Dosis por aplicar: atrasadas primero (la más antigua arriba) y luego las de las próximas 24 horas.
--    'lote' es el lote que se usaría hoy (FEFO) o null si no hay stock suficiente.
CREATE OR REPLACE FUNCTION fn_bot_dosis_pendientes(p_clave text, p_tg bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM fn_bot_validar(p_clave);
  PERFORM fn_bot_usuario_operador(p_tg);
  RETURN COALESCE((SELECT jsonb_agg(x ORDER BY x.fecha_programada, x.dosis_id) FROM (
      SELECT d.id AS dosis_id, a.diio, a.categoria, m.nombre_comercial AS medicamento, d.cantidad,
             m.unidad_base AS unidad, d.fecha_programada, d.fecha_programada < now() AS atrasada,
             (fn_bot_lote_fefo(d.medicamento_id, d.cantidad)).numero_lote AS lote,
             m.resguardo_leche_dias AS resguardo_dias
        FROM dosis d
        JOIN tratamiento t ON t.id = d.tratamiento_id
        JOIN animal a      ON a.id = t.animal_id
        JOIN medicamento m ON m.id = d.medicamento_id
       WHERE d.estado = 'PROGRAMADA' AND t.fecha_anulacion IS NULL AND a.fecha_baja IS NULL
         AND d.fecha_programada < now() + interval '24 hours'
       ORDER BY d.fecha_programada, d.id
       LIMIT 10) x), '[]'::jsonb);
END $$;

-- 4. Aplica una dosis programada desde el bot.
CREATE OR REPLACE FUNCTION fn_bot_aplicar_dosis(p_clave text, p_tg bigint, p_dosis bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
    -- FEFO, como fn_app_aplicar_dosis: el lote vigente que vence antes y alcanza para la dosis.
    SELECT * INTO v_l FROM lote
     WHERE medicamento_id = v_d.medicamento_id AND activo AND stock_lote >= v_d.cantidad
       AND fecha_vencimiento >= current_date
     ORDER BY fecha_vencimiento, id LIMIT 1 FOR UPDATE;
    IF NOT FOUND THEN
      PERFORM fn_error('Stock insuficiente: ningún lote vigente de ' || v_m.nombre_comercial || ' tiene '
                       || v_d.cantidad || ' ' || v_m.unidad_base || '.');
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

-- 5. Consulta del animal: lo de la 0008 más tratamientos, dosis pendientes y quién aplicó cada dosis.
CREATE OR REPLACE FUNCTION fn_bot_animal(p_clave text, p_tg bigint, p_diio text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_a animal;
BEGIN
  PERFORM fn_bot_validar(p_clave);
  PERFORM fn_bot_usuario_vinculado(p_tg);
  SELECT * INTO v_a FROM animal WHERE diio = btrim(p_diio);
  IF NOT FOUND THEN PERFORM fn_error('No encontré un animal con DIIO ' || btrim(p_diio) || '.'); END IF;
  RETURN jsonb_build_object(
    'diio', v_a.diio, 'categoria', v_a.categoria, 'de_baja', v_a.fecha_baja IS NOT NULL,
    'resguardo_hasta', (SELECT max(d.fin_resguardo_leche) FROM dosis d JOIN tratamiento t ON t.id = d.tratamiento_id
                         WHERE t.animal_id = v_a.id AND d.estado = 'APLICADA' AND d.fin_resguardo_leche > now()),
    'ultimas', COALESCE((SELECT jsonb_agg(x ORDER BY x.fecha DESC) FROM (
                 SELECT d.fecha_aplicada AS fecha, m.nombre_comercial AS medicamento, d.cantidad, m.unidad_base AS unidad,
                        u.nombres || ' ' || u.apellidos AS por
                   FROM dosis d JOIN tratamiento t ON t.id = d.tratamiento_id JOIN medicamento m ON m.id = d.medicamento_id
                   LEFT JOIN usuario u ON u.id = d.aplicado_por
                  WHERE t.animal_id = v_a.id AND d.estado = 'APLICADA'
                  ORDER BY d.fecha_aplicada DESC LIMIT 5) x), '[]'::jsonb),
    'tratamientos', COALESCE((SELECT jsonb_agg(x ORDER BY x.fecha DESC) FROM (
                 SELECT t.fecha_creacion AS fecha, t.motivo, t.indicado_por, t.fecha_anulacion IS NOT NULL AS anulado,
                        (SELECT count(*) FROM dosis d WHERE d.tratamiento_id = t.id AND d.estado = 'PROGRAMADA')::int AS pendientes,
                        (SELECT string_agg(DISTINCT m.nombre_comercial, ', ') FROM dosis d JOIN medicamento m ON m.id = d.medicamento_id
                          WHERE d.tratamiento_id = t.id) AS medicamentos
                   FROM tratamiento t
                  WHERE t.animal_id = v_a.id
                  ORDER BY t.fecha_creacion DESC LIMIT 5) x), '[]'::jsonb),
    'pendientes', COALESCE((SELECT jsonb_agg(x ORDER BY x.fecha_programada, x.dosis_id) FROM (
                 SELECT d.id AS dosis_id, d.fecha_programada, m.nombre_comercial AS medicamento, d.cantidad,
                        m.unidad_base AS unidad, d.fecha_programada < now() AS atrasada
                   FROM dosis d JOIN tratamiento t ON t.id = d.tratamiento_id JOIN medicamento m ON m.id = d.medicamento_id
                  WHERE t.animal_id = v_a.id AND d.estado = 'PROGRAMADA' AND t.fecha_anulacion IS NULL
                  ORDER BY d.fecha_programada, d.id LIMIT 5) x), '[]'::jsonb));
END $$;

-- Permisos: como las demás fn_bot_* (anon ejecuta; las protege la clave del bot). La utilidad interna no se expone.
REVOKE ALL ON FUNCTION fn_bot_usuario_operador(bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION fn_bot_dosis_pendientes(text, bigint), fn_bot_aplicar_dosis(text, bigint, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION fn_bot_dosis_pendientes(text, bigint), fn_bot_aplicar_dosis(text, bigint, bigint) TO anon;

COMMIT;
