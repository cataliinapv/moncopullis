-- Pruebas de la migración 0021. Todo dentro de una transacción que termina en ROLLBACK.
BEGIN;

ALTER TABLE usuario DROP CONSTRAINT IF EXISTS usuario_auth_user_id_fkey;
INSERT INTO usuario (auth_user_id, rut, nombres, apellidos, email, rol, telegram_user_id) VALUES
  ('00000000-0000-0000-0000-0000000021a1', '10000211-1', 'Ana', 'Admin', 'bot21.admin@prueba.cl', 'ADMIN', 9210000001),
  ('00000000-0000-0000-0000-0000000021b2', '10000212-2', 'Omar', 'Operario', 'bot21.operario@prueba.cl', 'OPERARIO', 9210000002),
  ('00000000-0000-0000-0000-0000000021c3', '10000213-3', 'Aurora', 'Auditora', 'bot21.auditor@prueba.cl', 'AUDITOR', 9210000003);
INSERT INTO bot_clave (id, hash) VALUES (1, sha256(convert_to('clave-prueba-21', 'UTF8')))
ON CONFLICT (id) DO UPDATE SET hash = EXCLUDED.hash;

DO $$
DECLARE
  c       CONSTANT text := 'clave-prueba-21';
  v_med   bigint;
  v_sin   bigint;
  v_lista jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000021a1', 'role', 'authenticated')::text, true);
  v_med := fn_guardar_medicamento(NULL, '{"nombre_comercial":"BOT 0021","unidad_base":"ML","contenido_envase":100,"stock_minimo":1,"resguardo_leche_dias":0}');
  PERFORM fn_registrar_entrada(v_med, 'L21', DATE '2031-01-31', 50, NULL, NULL);
  PERFORM fn_guardar_animal(NULL, '{"diio":"999002101","categoria":"VACA","estado_productivo":"LACTANCIA"}');
  v_sin := fn_guardar_animal(NULL, '{"categoria":"TERNERO"}');
  PERFORM fn_crear_tratamiento(v_sin, '{"indicado_por":"Dr. Prueba","motivo":"Prueba 0021"}',
            jsonb_build_array(jsonb_build_object('medicamento_id', v_med, 'cantidad', 1, 'fecha_programada', now() - interval '500 days')));
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);

  -- T1: el animal sin DIIO aparece como 'Sin DIIO' (nunca null)
  v_lista := fn_bot_dosis_pendientes(c, 9210000002);
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_lista) e WHERE e -> 'diio' = 'null'::jsonb OR e ->> 'diio' IS NULL) THEN
    RAISE EXCEPTION 'T1 FALLA: diio null en %', v_lista;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_lista) e WHERE e ->> 'diio' = 'Sin DIIO' AND e ->> 'medicamento' = 'BOT 0021') THEN
    RAISE EXCEPTION 'T1 FALLA: no aparece Sin DIIO en %', v_lista;
  END IF;

  -- T2: puede_registrar según el rol; las claves de antes siguen
  IF (fn_bot_animal(c, 9210000003, '999002101') ->> 'puede_registrar')::boolean THEN RAISE EXCEPTION 'T2 FALLA: auditor'; END IF;
  IF NOT (fn_bot_animal(c, 9210000002, '999002101') ->> 'puede_registrar')::boolean THEN RAISE EXCEPTION 'T2 FALLA: operario'; END IF;
  IF NOT (fn_bot_animal(c, 9210000001, '999002101') ->> 'puede_registrar')::boolean THEN RAISE EXCEPTION 'T2 FALLA: admin'; END IF;
  IF NOT (fn_bot_animal(c, 9210000002, '999002101') ?& ARRAY['diio','categoria','de_baja','resguardo_hasta','ultimas','tratamientos','pendientes']) THEN
    RAISE EXCEPTION 'T2 FALLA: faltan claves';
  END IF;

  -- T3: permisos conservados
  IF NOT has_function_privilege('anon', 'fn_bot_animal(text, bigint, text)', 'EXECUTE')
     OR NOT has_function_privilege('anon', 'fn_bot_dosis_pendientes(text, bigint)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'fn_bot_dosis_pendientes(text, bigint)', 'EXECUTE') THEN
    RAISE EXCEPTION 'T3 FALLA: permisos';
  END IF;
  RAISE NOTICE 'T1 a T3: TODAS PASAN';
END $$;

SELECT 'T1 a T3: TODAS PASAN' AS resultado;
ROLLBACK;
