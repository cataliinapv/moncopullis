-- Pruebas de la migración 0024 (chip, sexo, padre, ficha, lecturas del bastón). Todo termina en ROLLBACK.
BEGIN;

ALTER TABLE usuario DROP CONSTRAINT IF EXISTS usuario_auth_user_id_fkey;
INSERT INTO usuario (auth_user_id, rut, nombres, apellidos, email, rol) VALUES
  ('00000000-0000-0000-0000-0000000024a1', '10000241-1', 'Ana', 'Admin', 'r24.admin@prueba.cl', 'ADMIN'),
  ('00000000-0000-0000-0000-0000000024b2', '10000242-2', 'Omar', 'Operario', 'r24.operario@prueba.cl', 'OPERARIO'),
  ('00000000-0000-0000-0000-0000000024c3', '10000243-3', 'Aurora', 'Auditora', 'r24.auditor@prueba.cl', 'AUDITOR');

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
  IF position(p_texto IN SQLERRM) = 0 THEN RAISE EXCEPTION '% FALLA: mensaje inesperado: %', p_prueba, SQLERRM; END IF;
END $$;

DO $$
DECLARE
  ADMIN CONSTANT text := '00000000-0000-0000-0000-0000000024a1';
  OPER  CONSTANT text := '00000000-0000-0000-0000-0000000024b2';
  AUD   CONSTANT text := '00000000-0000-0000-0000-0000000024c3';
  v_abuela bigint; v_abuelo bigint; v_madre bigint; v_toro bigint; v_cria bigint; v_sinchip bigint;
  v_f jsonb; v_r jsonb; v_u uuid := gen_random_uuid();
BEGIN
  PERFORM pg_temp.como(OPER);
  -- G1: sexo deducido de la categoría; chip y padre guardados
  v_abuela := fn_guardar_animal(NULL, '{"diio":"999002401","categoria":"VACA"}');
  v_abuelo := fn_guardar_animal(NULL, '{"diio":"999002402","categoria":"TORO"}');
  v_madre  := fn_guardar_animal(NULL, jsonb_build_object('diio', '999002403', 'categoria', 'VACA', 'chip', '152000999002403',
                                                         'madre_id', v_abuela, 'padre_id', v_abuelo));
  v_toro   := fn_guardar_animal(NULL, '{"diio":"999002404","categoria":"TORO","padre_externo":"Pajuela Holstein 123"}');
  v_cria   := fn_guardar_animal(NULL, jsonb_build_object('diio', '999002405', 'categoria', 'TERNERO', 'sexo', 'HEMBRA',
                                                         'madre_id', v_madre, 'padre_id', v_toro, 'fecha_nacimiento', '2026-11-01'));
  IF (SELECT sexo FROM animal WHERE id = v_abuela) <> 'HEMBRA' OR (SELECT sexo FROM animal WHERE id = v_abuelo) <> 'MACHO' THEN
    RAISE EXCEPTION 'G1 FALLA: sexo no deducido';
  END IF;
  -- G2: reglas
  PERFORM pg_temp.debe_fallar('G2a', format('SELECT fn_guardar_animal(NULL, %L)', '{"categoria":"VACA","sexo":"MACHO"}'), 'no corresponde');
  PERFORM pg_temp.debe_fallar('G2b', format('SELECT fn_guardar_animal(NULL, %L)', '{"categoria":"VACA","chip":"152000999002403"}'), 'ya está asignado');
  PERFORM pg_temp.debe_fallar('G2c', format('SELECT fn_guardar_animal(NULL, %L)', '{"categoria":"VACA","chip":"12345"}'), '15 dígitos');
  PERFORM pg_temp.debe_fallar('G2d', format('SELECT fn_guardar_animal(NULL, %L)', jsonb_build_object('categoria', 'VACA', 'padre_id', v_abuela)), 'macho');
  PERFORM pg_temp.debe_fallar('G2e', format('SELECT fn_guardar_animal(NULL, %L)',
          jsonb_build_object('categoria', 'VACA', 'padre_id', v_toro, 'padre_externo', 'x')), 'no ambos');
  -- G3: editar sin los campos nuevos (panel o app antiguos) conserva chip, sexo y padre
  PERFORM fn_guardar_animal(v_madre, jsonb_build_object('diio', '999002403', 'categoria', 'VACA', 'estado_productivo', 'LACTANCIA',
                                                        'madre_id', v_abuela));
  IF (SELECT chip FROM animal WHERE id = v_madre) <> '152000999002403' OR (SELECT padre_id FROM animal WHERE id = v_madre) <> v_abuelo THEN
    RAISE EXCEPTION 'G3 FALLA: se perdieron datos al editar';
  END IF;

  -- F1: ficha con padres, abuelos y crías
  v_f := fn_ficha_animal(v_cria);
  IF v_f -> 'madre' ->> 'diio' <> '999002403' OR v_f -> 'padre' ->> 'diio' <> '999002404'
     OR v_f -> 'abuelos' -> 'materna' ->> 'diio' <> '999002401' OR v_f -> 'abuelos' -> 'materno' ->> 'diio' <> '999002402'
     OR v_f -> 'abuelos' ->> 'paterno_externo' <> 'Pajuela Holstein 123' THEN
    RAISE EXCEPTION 'F1 FALLA: árbol %', v_f;
  END IF;
  IF jsonb_array_length(fn_ficha_animal(v_madre) -> 'crias') <> 1 OR jsonb_array_length(fn_ficha_animal(v_toro) -> 'crias') <> 1 THEN
    RAISE EXCEPTION 'F1b FALLA: crías';
  END IF;
  -- F2: el auditor puede ver la ficha; sin sesión no
  PERFORM pg_temp.como(AUD);
  PERFORM fn_ficha_animal(v_cria);
  PERFORM pg_temp.como(NULL);
  PERFORM pg_temp.debe_fallar('F2', format('SELECT fn_ficha_animal(%s)', v_cria), 'permiso');

  -- B1: buscar por chip registrado, por DIIO, sugerido y nuevo
  PERFORM pg_temp.como(OPER);
  IF fn_buscar_lectura('152000999002403') ->> 'estado' <> 'encontrado' THEN RAISE EXCEPTION 'B1a FALLA'; END IF;
  IF fn_buscar_lectura(NULL, '999002405') -> 'ficha' -> 'animal' ->> 'id' <> v_cria::text THEN RAISE EXCEPTION 'B1b FALLA'; END IF;
  v_r := fn_buscar_lectura('152000999002404');
  IF v_r ->> 'estado' <> 'sugerido' OR (v_r -> 'sugerido' ->> 'id')::bigint <> v_toro THEN RAISE EXCEPTION 'B1c FALLA: %', v_r; END IF;
  v_r := fn_buscar_lectura('982000123456789');
  IF v_r ->> 'estado' <> 'nuevo' OR v_r ->> 'diio_sugerido' <> '123456789' THEN RAISE EXCEPTION 'B1d FALLA: %', v_r; END IF;
  PERFORM pg_temp.debe_fallar('B2', 'SELECT fn_buscar_lectura(''123'')', '15 dígitos');

  -- L1: lectura idempotente; queda en la ficha; una lectura de chip desconocido se asocia al vincularlo
  v_r := fn_registrar_lectura(v_u, '982 000123456789', '982000123456789', NULL, now(), 'APPMOVIL', 'Bastón X');
  IF v_r ->> 'estado' <> 'registrada' OR v_r ->> 'animal_id' IS NOT NULL THEN RAISE EXCEPTION 'L1a FALLA: %', v_r; END IF;
  IF fn_registrar_lectura(v_u, 'x', '982000123456789', NULL, now(), 'APPMOVIL') ->> 'estado' <> 'ya_registrada' THEN
    RAISE EXCEPTION 'L1b FALLA: no es idempotente';
  END IF;
  PERFORM fn_vincular_chip(v_toro, '982000123456789');
  IF (SELECT animal_id FROM lectura_baston WHERE uuid = v_u) <> v_toro THEN RAISE EXCEPTION 'L1c FALLA: no se asoció'; END IF;
  IF jsonb_array_length(fn_ficha_animal(v_toro) -> 'lecturas') <> 1 THEN RAISE EXCEPTION 'L1d FALLA'; END IF;
  PERFORM pg_temp.debe_fallar('L2', 'SELECT fn_vincular_chip(' || v_madre || ', ''982000123456789'')', 'ya está asignado');
  PERFORM pg_temp.debe_fallar('L3', format('SELECT fn_registrar_lectura(gen_random_uuid(), ''x'', NULL, NULL, now(), ''APPMOVIL'')'), 'ningún número');
  PERFORM pg_temp.debe_fallar('L4', format('SELECT fn_registrar_lectura(gen_random_uuid(), ''x'', NULL, ''999002405'', now() + interval ''1 hour'', ''WEBAPP'')'), 'futura');
  -- L5: el auditor no registra lecturas
  PERFORM pg_temp.como(AUD);
  PERFORM pg_temp.debe_fallar('L5', format('SELECT fn_registrar_lectura(gen_random_uuid(), ''x'', NULL, ''999002405'', now(), ''WEBAPP'')'), 'permiso');

  -- P1: permisos
  IF has_function_privilege('anon', 'fn_ficha_animal(bigint)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'fn_animal_corto(bigint)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'fn_registrar_lectura(uuid, text, text, text, timestamptz, text, text)', 'EXECUTE')
     OR has_table_privilege('authenticated', 'lectura_baston', 'INSERT') THEN
    RAISE EXCEPTION 'P1 FALLA: permisos';
  END IF;
  RAISE NOTICE '0024: TODAS PASAN';
END $$;

SELECT '0024: TODAS PASAN' AS resultado;
ROLLBACK;
