-- Pruebas de la migración 0022. Todo dentro de una transacción que termina en ROLLBACK.
BEGIN;

ALTER TABLE usuario DROP CONSTRAINT IF EXISTS usuario_auth_user_id_fkey;
INSERT INTO usuario (auth_user_id, rut, nombres, apellidos, email, rol, telegram_user_id, activo) VALUES
  ('00000000-0000-0000-0000-0000000022a1', '10000221-1', 'Ana', 'Admin', 'r22.admin@prueba.cl', 'ADMIN', NULL, true),
  ('00000000-0000-0000-0000-0000000022b2', '10000222-2', 'Omar', 'Operario', 'r22.operario@prueba.cl', 'OPERARIO', 9220000002, true),
  ('00000000-0000-0000-0000-0000000022c3', '10000223-3', 'Aurora', 'Auditora', 'r22.auditor@prueba.cl', 'AUDITOR', NULL, true),
  ('00000000-0000-0000-0000-0000000022d4', '10000224-4', 'Ida', 'Inactiva', 'r22.inactiva@prueba.cl', 'OPERARIO', 9220000004, false),
  ('00000000-0000-0000-0000-0000000022e5', '10000225-5', 'Nora', 'Nueva', 'r22.nueva@prueba.cl', 'OPERARIO', NULL, true);
INSERT INTO bot_clave (id, hash) VALUES (1, sha256(convert_to('clave-prueba-22', 'UTF8')))
ON CONFLICT (id) DO UPDATE SET hash = EXCLUDED.hash;

CREATE FUNCTION pg_temp.como(p_sub text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', COALESCE(p_sub, ''), true),
         set_config('request.jwt.claims', CASE WHEN p_sub IS NULL THEN ''
                    ELSE json_build_object('sub', p_sub, 'role', 'authenticated')::text END, true);
$$;

DO $$
DECLARE
  c       CONSTANT text := 'clave-prueba-22';
  v_cod   text;
  v_txt   text;
  v_desc  text;
BEGIN
  -- P1: ninguna política llama a fn_rol_actual() o auth.uid() fuera de un SELECT (se evalúan una vez por consulta)
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
              AND (regexp_replace(COALESCE(qual, '') || COALESCE(with_check, ''), '\(\s*SELECT\s+(fn_rol_actual|auth\.uid)\(\)', '', 'gi')
                   ~ '(fn_rol_actual|auth\.uid)\(\)')) THEN
    RAISE EXCEPTION 'P1 FALLA: queda una política sin (SELECT ...)';
  END IF;

  -- P2: el texto de filtros se limita a 200 caracteres en la auditoría
  PERFORM pg_temp.como('00000000-0000-0000-0000-0000000022a1');
  PERFORM fn_registrar_exportacion('inventario', 'XLSX', 3, repeat('a', 64), repeat('x', 5000));
  SELECT descripcion INTO v_desc FROM auditoria WHERE accion = 'EXPORTAR' ORDER BY id DESC LIMIT 1;
  IF length(v_desc) > 300 OR position(repeat('x', 200) IN v_desc) = 0 THEN RAISE EXCEPTION 'P2 FALLA: %', length(v_desc); END IF;

  -- P3: un Telegram en una cuenta DESACTIVADA se libera al vincular con un código válido
  PERFORM pg_temp.como('00000000-0000-0000-0000-0000000022e5');
  v_cod := fn_generar_codigo_telegram();
  PERFORM pg_temp.como(NULL);
  v_txt := fn_bot_vincular(c, 9220000004, 'r22.nueva@prueba.cl', v_cod);
  IF position('quedó vinculada' IN v_txt) = 0
     OR (SELECT telegram_user_id FROM usuario WHERE email = 'r22.nueva@prueba.cl') IS DISTINCT FROM 9220000004
     OR (SELECT telegram_user_id FROM usuario WHERE email = 'r22.inactiva@prueba.cl') IS NOT NULL THEN
    RAISE EXCEPTION 'P3 FALLA: %', v_txt;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auditoria WHERE descripcion = 'Telegram liberado de una cuenta desactivada') THEN
    RAISE EXCEPTION 'P3 FALLA: sin auditoría';
  END IF;

  -- P4: con una cuenta ACTIVA sigue rechazando (y un código malo no libera nada)
  BEGIN
    PERFORM fn_bot_vincular(c, 9220000002, 'r22.nueva@prueba.cl', '000000');
    RAISE EXCEPTION 'P4 FALLA: se aceptó';
  EXCEPTION WHEN OTHERS THEN
    IF position('ya está vinculado a la cuenta de Omar Operario' IN SQLERRM) = 0 THEN RAISE EXCEPTION 'P4 FALLA: %', SQLERRM; END IF;
  END;
  RAISE NOTICE 'P1 a P4: PASAN';
END $$;

-- P5: las políticas reescritas dan el mismo resultado (se prueba con el rol authenticated, que respeta la RLS)
SELECT pg_temp.como('00000000-0000-0000-0000-0000000022c3');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF (SELECT count(*) FROM usuario) <> 1 THEN RAISE EXCEPTION 'P5 FALLA: el auditor ve otros usuarios'; END IF;
  IF EXISTS (SELECT 1 FROM alerta) THEN RAISE EXCEPTION 'P5 FALLA: el auditor ve alertas'; END IF;
  IF NOT EXISTS (SELECT 1 FROM auditoria) THEN RAISE EXCEPTION 'P5 FALLA: el auditor no ve la auditoría'; END IF;
END $$;
RESET ROLE;
SELECT pg_temp.como('00000000-0000-0000-0000-0000000022b2');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM auditoria) THEN RAISE EXCEPTION 'P5 FALLA: el operario ve la auditoría'; END IF;
  IF (SELECT count(*) FROM usuario) <> 1 THEN RAISE EXCEPTION 'P5 FALLA: el operario ve otros usuarios'; END IF;
END $$;
RESET ROLE;
SELECT pg_temp.como('00000000-0000-0000-0000-0000000022a1');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF (SELECT count(*) FROM usuario WHERE email LIKE 'r22.%') <> 5 THEN RAISE EXCEPTION 'P5 FALLA: el admin no ve a todos'; END IF;
END $$;
RESET ROLE;

SELECT 'P1 a P5: TODAS PASAN' AS resultado;
ROLLBACK;
