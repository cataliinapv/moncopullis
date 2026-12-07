-- =====================================================================
-- Pruebas de la migración 0018 (bot: dosis pendientes, aplicar dosis, consulta del animal y vinculación).
-- Todo ocurre dentro de una transacción que termina en ROLLBACK.
-- La clave del bot se reemplaza por una de prueba; el ROLLBACK final restaura la real.
-- =====================================================================

BEGIN;

ALTER TABLE usuario DROP CONSTRAINT IF EXISTS usuario_auth_user_id_fkey;

INSERT INTO usuario (auth_user_id, rut, nombres, apellidos, email, rol, telegram_user_id) VALUES
  ('00000000-0000-0000-0000-0000000018a1', '10000181-1', 'Ana', 'Admin', 'bot18.admin@prueba.cl', 'ADMIN', 9180000001),
  ('00000000-0000-0000-0000-0000000018b2', '10000182-2', 'Omar', 'Operario', 'bot18.operario@prueba.cl', 'OPERARIO', 9180000002),
  ('00000000-0000-0000-0000-0000000018c3', '10000183-3', 'Aurora', 'Auditora', 'bot18.auditor@prueba.cl', 'AUDITOR', 9180000003),
  ('00000000-0000-0000-0000-0000000018d4', '10000184-4', 'Olga', 'Operaria', 'bot18.operaria@prueba.cl', 'OPERARIO', NULL);

INSERT INTO bot_clave (id, hash) VALUES (1, sha256(convert_to('clave-prueba-18', 'UTF8')))
ON CONFLICT (id) DO UPDATE SET hash = EXCLUDED.hash;

-- fn_bot_actuar_como también fija request.jwt.claim.sub (auth.uid() lo lee primero): se limpia aquí.
CREATE FUNCTION pg_temp.como(p_sub text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', COALESCE(p_sub, ''), true),
         set_config('request.jwt.claims', CASE WHEN p_sub IS NULL THEN ''
                    ELSE json_build_object('sub', p_sub, 'role', 'authenticated')::text END, true);
$$;

CREATE FUNCTION pg_temp.debe_fallar(p_prueba text, p_sql text, p_texto text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RAISE EXCEPTION '% FALLA: se aceptó la operación', p_prueba;
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE p_prueba || ' FALLA%' THEN RAISE; END IF;
  IF position(p_texto IN SQLERRM) = 0 THEN
    RAISE EXCEPTION '% FALLA: mensaje inesperado: %', p_prueba, SQLERRM;
  END IF;
END $$;

DO $$
DECLARE
  c       CONSTANT text := 'clave-prueba-18';
  v_op    bigint := (SELECT id FROM usuario WHERE email = 'bot18.operario@prueba.cl');
  v_op2   bigint := (SELECT id FROM usuario WHERE email = 'bot18.operaria@prueba.cl');
  v_med   bigint;
  v_poco  bigint;
  v_animal bigint;
  v_t1    bigint;
  v_t2    bigint;
  v_t3    bigint;
  v_atr   bigint;
  v_prox  bigint;
  v_lejos bigint;
  v_sin   bigint;
  v_anul  bigint;
  v_r     jsonb;
  v_lista jsonb;
  v_stock numeric;
  v_cod   text;
  v_txt   text;
BEGIN
  -- Datos: medicamento con resguardo y dos lotes; otro medicamento con poco stock; una vaca con tres tratamientos
  PERFORM pg_temp.como('00000000-0000-0000-0000-0000000018a1');
  v_med := fn_guardar_medicamento(NULL, '{"nombre_comercial":"BOTDOSIS 0018","unidad_base":"ML","contenido_envase":100,
                                          "stock_minimo":1,"resguardo_leche_dias":3}');
  PERFORM fn_registrar_entrada(v_med, 'L18-LEJANO', DATE '2031-06-30', 50, NULL, NULL);
  PERFORM fn_registrar_entrada(v_med, 'L18-PRONTO', DATE '2030-01-31', 20, NULL, NULL);
  v_poco := fn_guardar_medicamento(NULL, '{"nombre_comercial":"BOTPOCO 0018","unidad_base":"ML","contenido_envase":100,
                                           "stock_minimo":1,"resguardo_leche_dias":0}');
  PERFORM fn_registrar_entrada(v_poco, 'L18-POCO', DATE '2030-01-31', 2, NULL, NULL);
  v_animal := fn_guardar_animal(NULL, '{"diio":"999001801","categoria":"VACA","estado_productivo":"LACTANCIA"}');

  v_t1 := fn_crear_tratamiento(v_animal, '{"indicado_por":"Dr. Prueba","motivo":"Mastitis prueba 0018"}',
            jsonb_build_array(
              jsonb_build_object('medicamento_id', v_med, 'cantidad', 15, 'fecha_programada', now() - interval '400 days'),
              jsonb_build_object('medicamento_id', v_med, 'cantidad', 15, 'fecha_programada', now() - interval '399 days'),
              jsonb_build_object('medicamento_id', v_med, 'cantidad', 15, 'fecha_programada', now() + interval '3 hours'),
              jsonb_build_object('medicamento_id', v_med, 'cantidad', 15, 'fecha_programada', now() + interval '3 days')));
  SELECT id INTO v_atr   FROM dosis WHERE tratamiento_id = v_t1 AND fecha_programada = now() - interval '400 days';
  SELECT id INTO v_sin   FROM dosis WHERE tratamiento_id = v_t1 AND fecha_programada = now() - interval '399 days';
  SELECT id INTO v_prox  FROM dosis WHERE tratamiento_id = v_t1 AND fecha_programada = now() + interval '3 hours';
  SELECT id INTO v_lejos FROM dosis WHERE tratamiento_id = v_t1 AND fecha_programada = now() + interval '3 days';
  v_t2 := fn_crear_tratamiento(v_animal, '{"indicado_por":"Dr. Prueba","motivo":"Anulado prueba 0018"}',
            jsonb_build_array(jsonb_build_object('medicamento_id', v_med, 'cantidad', 1, 'fecha_programada', now() - interval '401 days')));
  SELECT id INTO v_anul FROM dosis WHERE tratamiento_id = v_t2;
  PERFORM fn_anular_tratamiento(v_t2, 'Prueba 0018');
  v_t3 := fn_crear_tratamiento(v_animal, '{"indicado_por":"Dr. Prueba","motivo":"Poco stock prueba 0018"}',
            jsonb_build_array(jsonb_build_object('medicamento_id', v_poco, 'cantidad', 5, 'fecha_programada', now() - interval '398 days')));
  PERFORM pg_temp.como(NULL);

  -- S1: mensaje nuevo para quien no está vinculado (explica el panel y conserva "no está vinculada")
  PERFORM pg_temp.debe_fallar('S1', format('SELECT fn_bot_dosis_pendientes(%L, 9189999999)', c), 'pulsa Vincular Telegram');
  PERFORM pg_temp.debe_fallar('S1', format('SELECT fn_bot_stock(%L, 9189999999)', c), '/vincular tu-correo código');
  PERFORM pg_temp.debe_fallar('S1', format('SELECT fn_bot_verificar(%L, 9189999999)', c), 'no está vinculada');
  PERFORM pg_temp.debe_fallar('S1', format('SELECT fn_bot_aplicar_dosis(%L, 9189999999, %s)', c, v_atr), 'no está vinculada');

  -- S2: clave equivocada
  PERFORM pg_temp.debe_fallar('S2', format('SELECT fn_bot_dosis_pendientes(%L, 9180000002)', 'otra'), 'Clave del bot inválida');
  PERFORM pg_temp.debe_fallar('S2', format('SELECT fn_bot_aplicar_dosis(%L, 9180000002, %s)', 'otra', v_atr), 'Clave del bot inválida');

  -- S3: el AUDITOR vinculado no ve ni aplica dosis
  PERFORM pg_temp.debe_fallar('S3', format('SELECT fn_bot_dosis_pendientes(%L, 9180000003)', c), 'Tu rol no permite');
  PERFORM pg_temp.debe_fallar('S3', format('SELECT fn_bot_aplicar_dosis(%L, 9180000003, %s)', c, v_atr), 'Tu rol no permite');
  IF (SELECT estado FROM dosis WHERE id = v_atr) <> 'PROGRAMADA' THEN RAISE EXCEPTION 'S3 FALLA: el auditor cambió la dosis'; END IF;

  -- S4: pendientes: atrasadas primero, sin la anulada ni la de dentro de 3 días; con lote FEFO
  v_lista := fn_bot_dosis_pendientes(c, 9180000002);
  IF (v_lista -> 0 ->> 'dosis_id')::bigint <> v_atr OR NOT (v_lista -> 0 ->> 'atrasada')::boolean
     OR v_lista -> 0 ->> 'diio' <> '999001801' OR v_lista -> 0 ->> 'medicamento' <> 'BOTDOSIS 0018'
     OR (v_lista -> 0 ->> 'cantidad')::numeric <> 15 OR v_lista -> 0 ->> 'unidad' <> 'ML'
     OR v_lista -> 0 ->> 'lote' <> 'L18-PRONTO' OR v_lista -> 0 ->> 'categoria' <> 'VACA' THEN
    RAISE EXCEPTION 'S4 FALLA: primera dosis inesperada: %', v_lista -> 0;
  END IF;
  IF jsonb_array_length(v_lista) > 10 THEN RAISE EXCEPTION 'S4 FALLA: más de 10 dosis'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_lista) e WHERE (e ->> 'dosis_id')::bigint IN (v_anul, v_lejos)) THEN
    RAISE EXCEPTION 'S4 FALLA: aparece la dosis anulada o la de dentro de 3 días';
  END IF;
  IF jsonb_array_length(v_lista) < 10 AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_lista) e
                                                       WHERE (e ->> 'dosis_id')::bigint = v_prox AND NOT (e ->> 'atrasada')::boolean) THEN
    RAISE EXCEPTION 'S4 FALLA: falta la dosis de las próximas 24 horas';
  END IF;

  -- S5: el operario aplica la dosis atrasada: lote FEFO, stock descontado, resguardo y origen TELEGRAM
  SELECT stock_actual INTO v_stock FROM medicamento WHERE id = v_med;
  v_r := fn_bot_aplicar_dosis(c, 9180000002, v_atr);
  IF v_r ->> 'estado' <> 'aplicada' OR v_r ->> 'lote' <> 'L18-PRONTO' OR v_r ->> 'diio' <> '999001801'
     OR (v_r ->> 'resguardo_hasta') IS NULL OR (v_r ->> 'cantidad')::numeric <> 15 OR v_r ->> 'medicamento' <> 'BOTDOSIS 0018'
     OR v_r ->> 'unidad' <> 'ML' THEN
    RAISE EXCEPTION 'S5 FALLA: %', v_r;
  END IF;
  IF (SELECT stock_actual FROM medicamento WHERE id = v_med) <> v_stock - 15
     OR (SELECT stock_lote FROM lote WHERE medicamento_id = v_med AND numero_lote = 'L18-PRONTO') <> 5 THEN
    RAISE EXCEPTION 'S5 FALLA: el stock no bajó 15';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM dosis WHERE id = v_atr AND estado = 'APLICADA' AND origen = 'TELEGRAM' AND aplicado_por = v_op)
     OR NOT EXISTS (SELECT 1 FROM movimiento_inventario WHERE dosis_id = v_atr AND tipo = 'SALIDA_DOSIS' AND origen = 'TELEGRAM')
     OR NOT EXISTS (SELECT 1 FROM auditoria WHERE entidad = 'dosis' AND entidad_id = v_atr AND usuario_id = v_op AND origen = 'TELEGRAM') THEN
    RAISE EXCEPTION 'S5 FALLA: falta origen TELEGRAM o el usuario en dosis, movimiento o auditoría';
  END IF;

  -- S6: idempotencia: repetir no descuenta otra vez; otro usuario ve 'ya_registrado' con quién la aplicó
  v_r := fn_bot_aplicar_dosis(c, 9180000002, v_atr);
  IF v_r ->> 'estado' <> 'ya_registrado' OR v_r ->> 'lote' <> 'L18-PRONTO' THEN RAISE EXCEPTION 'S6 FALLA: %', v_r; END IF;
  v_r := fn_bot_aplicar_dosis(c, 9180000001, v_atr);
  IF v_r ->> 'estado' <> 'ya_registrado' OR v_r ->> 'aplicado_por' <> 'Omar Operario' THEN RAISE EXCEPTION 'S6 FALLA: %', v_r; END IF;
  IF (SELECT stock_actual FROM medicamento WHERE id = v_med) <> v_stock - 15
     OR (SELECT count(*) FROM movimiento_inventario WHERE dosis_id = v_atr AND tipo = 'SALIDA_DOSIS') <> 1 THEN
    RAISE EXCEPTION 'S6 FALLA: el stock se descontó más de una vez';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(fn_bot_dosis_pendientes(c, 9180000002)) e WHERE (e ->> 'dosis_id')::bigint = v_atr) THEN
    RAISE EXCEPTION 'S6 FALLA: la dosis aplicada sigue pendiente';
  END IF;

  -- S7: el ADMIN aplica la siguiente: el lote próximo ya no alcanza, FEFO pasa al lejano
  v_r := fn_bot_aplicar_dosis(c, 9180000001, v_sin);
  IF v_r ->> 'estado' <> 'aplicada' OR v_r ->> 'lote' <> 'L18-LEJANO' THEN RAISE EXCEPTION 'S7 FALLA: %', v_r; END IF;

  -- S8: sin stock suficiente se rechaza y la dosis sigue programada
  PERFORM pg_temp.debe_fallar('S8', format('SELECT fn_bot_aplicar_dosis(%L, 9180000002, %s)', c,
                              (SELECT id FROM dosis WHERE tratamiento_id = v_t3)), 'Stock insuficiente');
  IF (SELECT estado FROM dosis WHERE tratamiento_id = v_t3) <> 'PROGRAMADA' THEN RAISE EXCEPTION 'S8 FALLA'; END IF;

  -- S9: una dosis anulada o inexistente no se aplica
  PERFORM pg_temp.debe_fallar('S9', format('SELECT fn_bot_aplicar_dosis(%L, 9180000002, %s)', c, v_anul), 'está anulada');
  PERFORM pg_temp.debe_fallar('S9', format('SELECT fn_bot_aplicar_dosis(%L, 9180000002, -1)', c), 'No encontré esa dosis');

  -- S10: consulta del animal: claves de siempre más tratamientos, pendientes y quién aplicó
  v_r := fn_bot_animal(c, 9180000003, '999001801');
  IF v_r ->> 'diio' <> '999001801' OR (v_r ->> 'resguardo_hasta') IS NULL
     OR jsonb_array_length(v_r -> 'ultimas') <> 2 OR v_r -> 'ultimas' -> 0 ->> 'por' NOT IN ('Omar Operario', 'Ana Admin')
     OR jsonb_array_length(v_r -> 'tratamientos') <> 3
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'tratamientos') e WHERE (e ->> 'anulado')::boolean AND e ->> 'motivo' = 'Anulado prueba 0018')
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'tratamientos') e
                     WHERE e ->> 'motivo' = 'Mastitis prueba 0018' AND (e ->> 'pendientes')::int = 2 AND e ->> 'medicamentos' = 'BOTDOSIS 0018')
     OR jsonb_array_length(v_r -> 'pendientes') <> 3
     OR (v_r -> 'pendientes' -> 0 ->> 'dosis_id')::bigint <> (SELECT id FROM dosis WHERE tratamiento_id = v_t3) THEN
    RAISE EXCEPTION 'S10 FALLA: %', v_r;
  END IF;

  -- S11: /vincular acepta el código con espacios y el correo en mayúsculas; un Telegram ya vinculado lo dice claro
  PERFORM pg_temp.como('00000000-0000-0000-0000-0000000018d4');
  v_cod := fn_generar_codigo_telegram();
  PERFORM pg_temp.como(NULL);
  PERFORM pg_temp.debe_fallar('S11', format('SELECT fn_bot_vincular(%L, 9180000002, %L, %L)', c, 'bot18.operaria@prueba.cl', v_cod),
                              'ya está vinculado a la cuenta de Omar Operario');
  v_txt := fn_bot_vincular(c, 9180000004, ' BOT18.Operaria@Prueba.cl ', substr(v_cod, 1, 3) || ' ' || substr(v_cod, 4));
  IF position('quedó vinculada' IN v_txt) = 0 OR (SELECT telegram_user_id FROM usuario WHERE id = v_op2) <> 9180000004 THEN
    RAISE EXCEPTION 'S11 FALLA: %', v_txt;
  END IF;
  IF position('incorrecto o vencido' IN fn_bot_vincular(c, 9180000005, 'bot18.operaria@prueba.cl', v_cod)) = 0 THEN
    RAISE EXCEPTION 'S11 FALLA: el código se usó dos veces';
  END IF;

  -- S12: permisos: anon llama a las funciones nuevas (las protege la clave); la utilidad interna no se expone
  IF NOT has_function_privilege('anon', 'fn_bot_dosis_pendientes(text, bigint)', 'EXECUTE')
     OR NOT has_function_privilege('anon', 'fn_bot_aplicar_dosis(text, bigint, bigint, bigint)', 'EXECUTE')
     OR NOT has_function_privilege('anon', 'fn_bot_animal(text, bigint, text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'fn_bot_aplicar_dosis(text, bigint, bigint, bigint)', 'EXECUTE')
     OR has_function_privilege('anon', 'fn_bot_usuario_operador(bigint)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'fn_bot_usuario_operador(bigint)', 'EXECUTE')
     OR has_function_privilege('anon', 'fn_bot_usuario_vinculado(bigint)', 'EXECUTE') THEN
    RAISE EXCEPTION 'S12 FALLA: permisos de ejecución incorrectos';
  END IF;
  RAISE NOTICE 'S1 a S12: TODAS PASAN';
END $$;

SELECT 'S1 a S12: TODAS PASAN' AS resultado;
ROLLBACK;
