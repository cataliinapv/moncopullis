-- =====================================================================
-- Pruebas de la migración 0023 (fecha de 7 días, lote elegido en app y bot, anulación con dos opciones,
-- stock sumado, search_path, último acceso). Todo dentro de una transacción que termina en ROLLBACK.
-- =====================================================================
BEGIN;

ALTER TABLE usuario DROP CONSTRAINT IF EXISTS usuario_auth_user_id_fkey;
INSERT INTO usuario (auth_user_id, rut, nombres, apellidos, email, rol, telegram_user_id) VALUES
  ('00000000-0000-0000-0000-0000000023a1', '10000231-1', 'Ana', 'Admin', 'r23.admin@prueba.cl', 'ADMIN', 9230000001),
  ('00000000-0000-0000-0000-0000000023b2', '10000232-2', 'Omar', 'Operario', 'r23.operario@prueba.cl', 'OPERARIO', 9230000002),
  ('00000000-0000-0000-0000-0000000023c3', '10000233-3', 'Olga', 'Operaria', 'r23.operaria@prueba.cl', 'OPERARIO', 9230000003);
INSERT INTO bot_clave (id, hash) VALUES (1, sha256(convert_to('clave-prueba-23', 'UTF8')))
ON CONFLICT (id) DO UPDATE SET hash = EXCLUDED.hash;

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
  c        CONSTANT text := 'clave-prueba-23';
  ADMIN    CONSTANT text := '00000000-0000-0000-0000-0000000023a1';
  OPER     CONSTANT text := '00000000-0000-0000-0000-0000000023b2';
  v_med    bigint;
  v_otro   bigint;
  v_pronto bigint;
  v_lejano bigint;
  v_lotro  bigint;
  v_animal bigint;
  v_t      bigint;
  v_d      bigint[];
  v_r      jsonb;
  v_msg    bigint;
  v_stock  numeric;
  v_n      integer;
BEGIN
  -- Datos: un medicamento con dos lotes vigentes y resguardo de 5 días, otro medicamento, una vaca
  PERFORM pg_temp.como(ADMIN);
  v_med := fn_guardar_medicamento(NULL, '{"nombre_comercial":"CORR 0023","unidad_base":"ML","contenido_envase":100,
                                          "stock_minimo":1,"resguardo_leche_dias":5}');
  PERFORM fn_registrar_entrada(v_med, 'L23-PRONTO', DATE '2030-01-31', 30, NULL, NULL);
  PERFORM fn_registrar_entrada(v_med, 'L23-LEJANO', DATE '2031-06-30', 40, NULL, NULL);
  SELECT id INTO v_pronto FROM lote WHERE numero_lote = 'L23-PRONTO';
  SELECT id INTO v_lejano FROM lote WHERE numero_lote = 'L23-LEJANO';
  v_otro := fn_guardar_medicamento(NULL, '{"nombre_comercial":"OTRO 0023","unidad_base":"ML","contenido_envase":100,
                                           "stock_minimo":1,"resguardo_leche_dias":0}');
  PERFORM fn_registrar_entrada(v_otro, 'L23-OTRO', DATE '2030-01-31', 10, NULL, NULL);
  SELECT id INTO v_lotro FROM lote WHERE numero_lote = 'L23-OTRO';
  v_animal := fn_guardar_animal(NULL, '{"diio":"999002301","categoria":"VACA","estado_productivo":"LACTANCIA"}');
  v_t := fn_crear_tratamiento(v_animal, '{"indicado_por":"Dr. Prueba","motivo":"Prueba 0023"}',
           (SELECT jsonb_agg(jsonb_build_object('medicamento_id', v_med, 'cantidad', 2, 'fecha_programada', now() - make_interval(days => 10 - i)))
              FROM generate_series(1, 8) i));
  SELECT array_agg(id ORDER BY id) INTO v_d FROM dosis WHERE tratamiento_id = v_t;

  -- F1: un operario no puede registrar una aplicación de hace más de 7 días
  PERFORM pg_temp.como(OPER);
  PERFORM pg_temp.debe_fallar('F1', format('SELECT fn_aplicar_dosis(%s, %s, now() - interval ''8 days'')', v_d[1], v_pronto),
                              'más de 7 días');
  -- F1b: ni con motivo
  PERFORM pg_temp.debe_fallar('F1b', format('SELECT fn_aplicar_dosis(%s, %s, now() - interval ''8 days'', ''Olvido'')', v_d[1], v_pronto),
                              'más de 7 días');
  -- F2: dentro de 7 días sí, y el resguardo se cuenta desde esa fecha
  PERFORM fn_aplicar_dosis(v_d[1], v_pronto, now() - interval '6 days');
  IF (SELECT fin_resguardo_leche FROM dosis WHERE id = v_d[1]) <> (SELECT fecha_aplicada FROM dosis WHERE id = v_d[1]) + interval '5 days' THEN
    RAISE EXCEPTION 'F2 FALLA: resguardo mal calculado';
  END IF;
  -- F3: el ADMIN sin motivo no puede; con motivo sí, y el motivo queda en la auditoría
  PERFORM pg_temp.como(ADMIN);
  PERFORM pg_temp.debe_fallar('F3', format('SELECT fn_aplicar_dosis(%s, %s, now() - interval ''30 days'')', v_d[2], v_pronto),
                              'más de 7 días');
  PERFORM fn_aplicar_dosis(v_d[2], v_pronto, now() - interval '30 days', 'Cuaderno de terreno sin traspasar');
  IF NOT EXISTS (SELECT 1 FROM auditoria WHERE entidad = 'dosis' AND entidad_id = v_d[2]
                    AND descripcion LIKE '%más de 7 días: Cuaderno de terreno sin traspasar%') THEN
    RAISE EXCEPTION 'F3 FALLA: el motivo no quedó en la auditoría';
  END IF;
  -- F4: la app (registro en terreno) también respeta el límite
  PERFORM pg_temp.como(OPER);
  PERFORM pg_temp.debe_fallar('F4', format('SELECT fn_app_registrar_aplicacion(gen_random_uuid(), ''999002301'', %s, 1, ''Dr. Prueba'', now() - interval ''9 days'')', v_med),
                              'más de 7 días');
  PERFORM pg_temp.debe_fallar('F4b', format('SELECT fn_app_aplicar_dosis(%s, now() - interval ''8 days'')', v_d[3]), 'más de 7 días');

  -- L1: registro en terreno con el lote elegido (no el que vence primero)
  v_r := fn_app_registrar_aplicacion(gen_random_uuid(), '999002301', v_med, 3, 'Dr. Prueba', NULL, NULL, NULL, v_lejano);
  IF v_r ->> 'lote' <> 'L23-LEJANO' THEN RAISE EXCEPTION 'L1 FALLA: lote % en vez de L23-LEJANO', v_r ->> 'lote'; END IF;
  -- L1b: sin lote sigue el que vence primero
  v_r := fn_app_registrar_aplicacion(gen_random_uuid(), '999002301', v_med, 1, 'Dr. Prueba');
  IF v_r ->> 'lote' <> 'L23-PRONTO' THEN RAISE EXCEPTION 'L1b FALLA: sin lote no usó el FEFO'; END IF;
  -- L2: un lote de otro medicamento se rechaza (app y dosis programada)
  PERFORM pg_temp.debe_fallar('L2', format('SELECT fn_app_registrar_aplicacion(gen_random_uuid(), ''999002301'', %s, 1, ''Dr. Prueba'', NULL, NULL, NULL, %s)', v_med, v_lotro),
                              'Elige un lote del medicamento');
  PERFORM pg_temp.debe_fallar('L2b', format('SELECT fn_app_aplicar_dosis(%s, NULL, %s)', v_d[3], v_lotro), 'Elige un lote del medicamento');
  -- L3: dosis programada desde la app con el lote elegido
  v_r := fn_app_aplicar_dosis(v_d[3], NULL, v_lejano);
  IF (SELECT lote_id FROM dosis WHERE id = v_d[3]) <> v_lejano THEN RAISE EXCEPTION 'L3 FALLA: no usó el lote elegido'; END IF;

  -- L4: el bot lista los lotes que alcanzan, el que vence primero arriba
  v_r := fn_bot_lotes(c, 9230000002, v_d[4]);
  IF jsonb_array_length(v_r) <> 2 OR (v_r -> 0 ->> 'numero') <> 'L23-PRONTO' OR (v_r -> 1 ->> 'numero') <> 'L23-LEJANO' THEN
    RAISE EXCEPTION 'L4 FALLA: lotes %', v_r;
  END IF;
  PERFORM pg_temp.debe_fallar('L4b', format('SELECT fn_bot_lotes(''mala'', 9230000002, %s)', v_d[4]), 'Clave del bot');
  -- L5: el bot aplica con el lote elegido
  v_r := fn_bot_aplicar_dosis(c, 9230000002, v_d[4], v_lejano);
  IF v_r ->> 'lote' <> 'L23-LEJANO' OR v_r ->> 'estado' <> 'aplicada' THEN RAISE EXCEPTION 'L5 FALLA: %', v_r; END IF;
  PERFORM pg_temp.debe_fallar('L5b', format('SELECT fn_bot_aplicar_dosis(''%s'', 9230000002, %s, %s)', c, v_d[5], v_lotro),
                              'Elige un lote del medicamento');
  -- L6: registro por botones: lotes del mensaje y confirmación con lote
  v_r := fn_bot_preparar_id(c, 9230000002, 9230000002, 923000001, 'Registro con botones', '999002301', v_med, 2);
  v_msg := (v_r ->> 'mensaje_id')::bigint;
  IF jsonb_array_length(fn_bot_lotes(c, 9230000002, NULL, v_msg)) <> 2 THEN RAISE EXCEPTION 'L6 FALLA: lotes del mensaje'; END IF;
  -- L7: otra persona no ve los lotes de ese mensaje
  IF jsonb_array_length(fn_bot_lotes(c, 9230000003, NULL, v_msg)) <> 0 THEN RAISE EXCEPTION 'L7 FALLA: mensaje ajeno'; END IF;
  v_r := fn_bot_confirmar(c, 9230000002, v_msg, true, v_lejano);
  IF v_r ->> 'estado' <> 'CONFIRMADO' OR v_r ->> 'lote' <> 'L23-LEJANO' THEN RAISE EXCEPTION 'L6b FALLA: %', v_r; END IF;
  -- L8: confirmar con un lote de otro medicamento deja el mensaje en ERROR y no descuenta
  v_r := fn_bot_preparar_id(c, 9230000002, 9230000002, 923000002, 'Registro con botones', '999002301', v_med, 2);
  v_msg := (v_r ->> 'mensaje_id')::bigint;
  v_stock := (SELECT stock_lote FROM lote WHERE id = v_lotro);
  v_r := fn_bot_confirmar(c, 9230000002, v_msg, true, v_lotro);
  IF v_r ->> 'estado' <> 'ERROR' OR (SELECT stock_lote FROM lote WHERE id = v_lotro) <> v_stock THEN
    RAISE EXCEPTION 'L8 FALLA: %', v_r;
  END IF;

  -- A1: anular "se aplicó, registro con error": las aplicadas siguen, sin devolver stock; las programadas se anulan
  PERFORM pg_temp.como(ADMIN);
  v_stock := (SELECT stock_actual FROM medicamento WHERE id = v_med);
  PERFORM fn_anular_tratamiento(v_t, 'Indicado por mal escrito', true);
  SELECT count(*) INTO v_n FROM dosis WHERE tratamiento_id = v_t AND estado = 'APLICADA';
  IF v_n <> 4 THEN RAISE EXCEPTION 'A1 FALLA: % dosis aplicadas en vez de 4', v_n; END IF;
  IF EXISTS (SELECT 1 FROM dosis WHERE tratamiento_id = v_t AND estado = 'PROGRAMADA') THEN
    RAISE EXCEPTION 'A1 FALLA: quedaron dosis programadas';
  END IF;
  IF (SELECT stock_actual FROM medicamento WHERE id = v_med) <> v_stock THEN RAISE EXCEPTION 'A1 FALLA: devolvió stock'; END IF;
  IF (fn_bot_animal(c, 9230000001, '999002301') ->> 'resguardo_hasta') IS NULL THEN
    RAISE EXCEPTION 'A1 FALLA: se perdió el resguardo de leche';
  END IF;
  -- A2: anular "no se aplicó" (por defecto, como antes): devuelve stock y la dosis queda anulada
  v_t := fn_crear_tratamiento(v_animal, '{"indicado_por":"Dr. Prueba","motivo":"Prueba 0023 b"}',
           jsonb_build_array(jsonb_build_object('medicamento_id', v_otro, 'cantidad', 4, 'fecha_programada', now())));
  PERFORM fn_aplicar_dosis((SELECT id FROM dosis WHERE tratamiento_id = v_t), v_lotro, now());
  PERFORM fn_anular_tratamiento(v_t, 'Se registró al animal equivocado');
  IF (SELECT stock_lote FROM lote WHERE id = v_lotro) <> 10
     OR (SELECT estado FROM dosis WHERE tratamiento_id = v_t) <> 'ANULADA' THEN
    RAISE EXCEPTION 'A2 FALLA: no devolvió stock o no anuló la dosis';
  END IF;
  PERFORM pg_temp.debe_fallar('A3', 'SELECT fn_anular_tratamiento(1, ''x'', NULL)', 'Indica si');

  -- S1: stock_actual del medicamento igual a la suma de sus lotes después de todo lo anterior
  IF EXISTS (SELECT 1 FROM medicamento m WHERE m.stock_actual <> (SELECT COALESCE(sum(stock_lote), 0) FROM lote WHERE medicamento_id = m.id)) THEN
    RAISE EXCEPTION 'S1 FALLA: stock_actual descuadrado';
  END IF;

  -- U1: último acceso
  PERFORM pg_temp.como(OPER);
  PERFORM fn_registrar_acceso();
  IF (SELECT ultimo_acceso FROM usuario WHERE email = 'r23.operario@prueba.cl') IS NULL THEN RAISE EXCEPTION 'U1 FALLA'; END IF;
  IF has_function_privilege('anon', 'fn_registrar_acceso()', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'fn_registrar_acceso()', 'EXECUTE') THEN
    RAISE EXCEPTION 'U1 FALLA: permisos';
  END IF;

  -- P1: permisos de las funciones con firma nueva
  IF has_function_privilege('anon', 'fn_aplicar_dosis(bigint, bigint, timestamptz, text)', 'EXECUTE')
     OR has_function_privilege('anon', 'fn_anular_tratamiento(bigint, text, boolean)', 'EXECUTE')
     OR NOT has_function_privilege('anon', 'fn_bot_lotes(text, bigint, bigint, bigint)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'fn_bot_lotes(text, bigint, bigint, bigint)', 'EXECUTE')
     OR NOT has_function_privilege('anon', 'fn_bot_confirmar(text, bigint, bigint, boolean, bigint)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'fn_bot_confirmar(text, bigint, bigint, boolean, bigint)', 'EXECUTE') THEN
    RAISE EXCEPTION 'P1 FALLA: permisos de ejecución';
  END IF;
  -- P2: ninguna función propia queda sin search_path
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_%'
                AND NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) cfg WHERE cfg LIKE 'search_path=%')) THEN
    RAISE EXCEPTION 'P2 FALLA: hay funciones sin search_path';
  END IF;

  RAISE NOTICE '0023: TODAS PASAN';
END $$;

SELECT '0023: TODAS PASAN' AS resultado;
ROLLBACK;
