-- Pruebas de la migración 0017 (desvincular Telegram). Todo termina en ROLLBACK.
-- Cada rol se simula fijando el "sub" del JWT, que es lo que lee auth.uid().
BEGIN;

ALTER TABLE usuario DROP CONSTRAINT IF EXISTS usuario_auth_user_id_fkey;

INSERT INTO usuario (auth_user_id, rut, nombres, apellidos, email, rol, telegram_user_id) VALUES
  ('00000000-0000-0000-0000-0000000017a1', '10000171-1', 'Ana', 'Admin', 'tg.admin@prueba.cl', 'ADMIN', 9100000001),
  ('00000000-0000-0000-0000-0000000017b2', '10000172-2', 'Omar', 'Operario', 'tg.operario@prueba.cl', 'OPERARIO', 9100000002),
  ('00000000-0000-0000-0000-0000000017b3', '10000173-3', 'Olga', 'Operaria', 'tg.operaria@prueba.cl', 'OPERARIO', 9100000003),
  ('00000000-0000-0000-0000-0000000017c4', '10000174-4', 'Aurora', 'Auditora', 'tg.auditor@prueba.cl', 'AUDITOR', NULL);

CREATE FUNCTION pg_temp.como(p_sub text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', p_sub, 'role', 'authenticated')::text, true);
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

-- Registro del bot sin confirmar hecho desde el Telegram del operario
INSERT INTO mensaje_bot (telegram_update_id, telegram_chat_id, telegram_from_id, usuario_id, texto, estado)
SELECT 917001, 9100000002, 9100000002, id, '[FALSO] prueba 0017', 'RECIBIDO' FROM usuario WHERE email = 'tg.operario@prueba.cl';

DO $$
DECLARE
  v_op  bigint := (SELECT id FROM usuario WHERE email = 'tg.operario@prueba.cl');
  v_op2 bigint := (SELECT id FROM usuario WHERE email = 'tg.operaria@prueba.cl');
  v_ad  bigint := (SELECT id FROM usuario WHERE email = 'tg.admin@prueba.cl');
BEGIN
  -- D1: el AUDITOR no puede usar la función
  PERFORM pg_temp.como('00000000-0000-0000-0000-0000000017c4');
  PERFORM pg_temp.debe_fallar('D1', 'SELECT fn_desvincular_telegram()', 'permiso');

  -- D2: un OPERARIO no puede desvincular a otra persona
  PERFORM pg_temp.como('00000000-0000-0000-0000-0000000017b2');
  PERFORM pg_temp.debe_fallar('D2', format('SELECT fn_desvincular_telegram(%s)', v_op2), 'Solo un administrador');

  -- D3: el OPERARIO desvincula su propio Telegram; su registro pendiente se cancela y queda auditado
  PERFORM fn_desvincular_telegram();
  IF (SELECT telegram_user_id FROM usuario WHERE id = v_op) IS NOT NULL THEN RAISE EXCEPTION 'D3 FALLA: sigue vinculado'; END IF;
  IF (SELECT estado FROM mensaje_bot WHERE telegram_update_id = 917001) <> 'CANCELADO' THEN
    RAISE EXCEPTION 'D3 FALLA: el registro pendiente no se canceló';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auditoria WHERE entidad = 'usuario' AND entidad_id = v_op AND descripcion = 'Telegram desvinculado') THEN
    RAISE EXCEPTION 'D3 FALLA: no quedó auditado';
  END IF;

  -- D4: desvincular otra vez avisa que no hay vinculación
  PERFORM pg_temp.debe_fallar('D4', 'SELECT fn_desvincular_telegram()', 'no tiene Telegram vinculado');

  -- D5: el ADMIN desvincula a otra persona
  PERFORM pg_temp.como('00000000-0000-0000-0000-0000000017a1');
  PERFORM fn_desvincular_telegram(v_op2);
  IF (SELECT telegram_user_id FROM usuario WHERE id = v_op2) IS NOT NULL THEN RAISE EXCEPTION 'D5 FALLA: sigue vinculada'; END IF;
  IF (SELECT telegram_user_id FROM usuario WHERE id = v_ad) IS NULL THEN RAISE EXCEPTION 'D5 FALLA: se tocó al ADMIN'; END IF;

  -- D6: usuario inexistente
  PERFORM pg_temp.debe_fallar('D6', 'SELECT fn_desvincular_telegram(-1)', 'No existe ese usuario');

  -- D7: ya desvinculado, el operario puede generar un código nuevo para vincular otro Telegram
  PERFORM pg_temp.como('00000000-0000-0000-0000-0000000017b2');
  IF length(fn_generar_codigo_telegram()) <> 6 THEN RAISE EXCEPTION 'D7 FALLA: no generó código'; END IF;
END $$;

-- D8: anon no puede ejecutarla
DO $$ BEGIN
  IF has_function_privilege('anon', 'fn_desvincular_telegram(bigint)', 'EXECUTE') THEN RAISE EXCEPTION 'D8 FALLA: anon puede ejecutarla'; END IF;
END $$;

SELECT 'D1 a D8: TODAS PASAN' AS resultado;
ROLLBACK;
