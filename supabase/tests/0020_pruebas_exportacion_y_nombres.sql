-- Pruebas de la migración 0020 (exportación a Excel y nombres de usuario). Todo termina en ROLLBACK.
-- Cada rol se simula fijando el "sub" del JWT, que es lo que lee auth.uid().
BEGIN;

ALTER TABLE usuario DROP CONSTRAINT IF EXISTS usuario_auth_user_id_fkey;

INSERT INTO usuario (auth_user_id, rut, nombres, apellidos, email, telefono, rol, activo, telegram_user_id) VALUES
  ('00000000-0000-0000-0000-0000000020a1', '10000201-1', 'Ana', 'Admin', 'x20.admin@prueba.cl', '+56911111111', 'ADMIN', true, 9200000001),
  ('00000000-0000-0000-0000-0000000020b2', '10000202-2', 'Omar', 'Operario', 'x20.operario@prueba.cl', NULL, 'OPERARIO', true, NULL),
  ('00000000-0000-0000-0000-0000000020c3', '10000203-3', 'Aurora', 'Auditora', 'x20.auditor@prueba.cl', NULL, 'AUDITOR', true, NULL),
  ('00000000-0000-0000-0000-0000000020d4', '10000204-4', 'Iris', 'Inactiva', 'x20.inactiva@prueba.cl', NULL, 'AUDITOR', false, NULL);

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

-- N1: el contrato de fn_usuarios_publico es exactamente (id, nombres, apellidos, rol)
DO $$
BEGIN
  IF pg_get_function_result('fn_usuarios_publico'::regproc) <> 'TABLE(id bigint, nombres text, apellidos text, rol text)' THEN
    RAISE EXCEPTION 'N1 FALLA: las columnas de fn_usuarios_publico cambiaron';
  END IF;
  IF has_function_privilege('anon', 'fn_usuarios_publico()', 'execute') THEN
    RAISE EXCEPTION 'N1 FALLA: anon puede ejecutar fn_usuarios_publico';
  END IF;
END $$;

SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_n int;
BEGIN
  -- N2: el AUDITOR ve los nombres de todos (también de cuentas inactivas), aunque la RLS de usuario no lo deje
  PERFORM pg_temp.como('00000000-0000-0000-0000-0000000020c3');
  IF (SELECT count(*) FROM usuario) <> 1 THEN RAISE EXCEPTION 'N2 FALLA: la RLS de usuario cambió'; END IF;
  SELECT count(*) INTO v_n FROM fn_usuarios_publico() u WHERE u.apellidos IN ('Admin', 'Operario', 'Auditora', 'Inactiva');
  IF v_n <> 4 THEN RAISE EXCEPTION 'N2 FALLA: el auditor vio % de 4 nombres', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM fn_usuarios_publico() u WHERE u.nombres = 'Ana' AND u.apellidos = 'Admin' AND u.rol = 'ADMIN') THEN
    RAISE EXCEPTION 'N2 FALLA: falta el nombre y rol del admin';
  END IF;

  -- N3: el OPERARIO también puede usarla
  PERFORM pg_temp.como('00000000-0000-0000-0000-0000000020b2');
  IF (SELECT count(*) FROM fn_usuarios_publico() u WHERE u.apellidos = 'Admin') <> 1 THEN
    RAISE EXCEPTION 'N3 FALLA: el operario no ve nombres';
  END IF;

  -- N4: una cuenta inactiva o sin sesión no puede usarla
  PERFORM pg_temp.como('00000000-0000-0000-0000-0000000020d4');
  PERFORM pg_temp.debe_fallar('N4', 'SELECT * FROM fn_usuarios_publico()', 'permiso');
  PERFORM pg_temp.como('00000000-0000-0000-0000-0000000020ff');
  PERFORM pg_temp.debe_fallar('N4b', 'SELECT * FROM fn_usuarios_publico()', 'permiso');
END $$;

DO $$
DECLARE
  v_id  bigint;
BEGIN
  -- E1: el AUDITOR exporta un módulo de consulta a Excel; queda quién, módulo, filas y huella
  PERFORM pg_temp.como('00000000-0000-0000-0000-0000000020c3');
  v_id := fn_registrar_exportacion('historial', 'XLSX', 12, repeat('c', 64), 'Usuario: Ana Admin');
  IF NOT EXISTS (SELECT 1 FROM intercambio i
                  WHERE i.id = v_id AND i.formato = 'XLSX' AND i.alcance = 'historial' AND i.filas = 12
                    AND i.sha256 = repeat('c', 64) AND i.tipo = 'EXPORTACION'
                    AND i.usuario_id = (SELECT u.id FROM fn_usuarios_publico() u WHERE u.apellidos = 'Auditora')) THEN
    RAISE EXCEPTION 'E1 FALLA: el registro de la exportación no quedó completo';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auditoria a WHERE a.entidad = 'intercambio' AND a.entidad_id = v_id AND a.accion = 'EXPORTAR'
                    AND a.descripcion = 'Exportación a Excel de Historial (12 filas): Usuario: Ana Admin') THEN
    RAISE EXCEPTION 'E1 FALLA: la auditoría no describe la exportación';
  END IF;

  -- E2: las llamadas antiguas (4 parámetros, CSV/JSON y nombre de tabla) siguen funcionando
  v_id := fn_registrar_exportacion('auditoria', 'JSON', 5, repeat('b', 64));
  v_id := fn_registrar_exportacion(p_alcance => 'dosis', p_formato => 'CSV', p_filas => 1, p_sha256 => repeat('d', 64));
  IF NOT EXISTS (SELECT 1 FROM auditoria a WHERE a.entidad_id = v_id AND a.entidad = 'intercambio'
                    AND a.descripcion = 'Exportación CSV de dosis (1 fila)') THEN
    RAISE EXCEPTION 'E2 FALLA: descripción de la llamada antigua';
  END IF;

  -- E3: el AUDITOR no exporta alertas ni usuarios
  PERFORM pg_temp.debe_fallar('E3', $q$SELECT fn_registrar_exportacion('usuarios', 'XLSX', 3, repeat('a', 64))$q$, 'solo puede exportar');
  PERFORM pg_temp.debe_fallar('E3b', $q$SELECT fn_registrar_exportacion('alertas', 'XLSX', 3, repeat('a', 64))$q$, 'solo puede exportar');

  -- E4: validaciones
  PERFORM pg_temp.debe_fallar('E4', $q$SELECT fn_registrar_exportacion('historial', 'PDF', 3, repeat('a', 64))$q$, 'Formato no válido');
  PERFORM pg_temp.debe_fallar('E4b', $q$SELECT fn_registrar_exportacion('historial', 'XLSX', 3, 'abc')$q$, 'Huella');
  PERFORM pg_temp.debe_fallar('E4c', $q$SELECT fn_registrar_exportacion('historial', 'XLSX', -1, repeat('a', 64))$q$, 'filas');

  -- E5: el ADMIN exporta usuarios; el OPERARIO no exporta
  PERFORM pg_temp.como('00000000-0000-0000-0000-0000000020a1');
  v_id := fn_registrar_exportacion('usuarios', 'XLSX', 4, repeat('e', 64));
  IF NOT EXISTS (SELECT 1 FROM auditoria a WHERE a.entidad_id = v_id AND a.entidad = 'intercambio'
                    AND a.descripcion = 'Exportación a Excel de Usuarios (4 filas)') THEN
    RAISE EXCEPTION 'E5 FALLA: exportación del admin';
  END IF;
  PERFORM pg_temp.como('00000000-0000-0000-0000-0000000020b2');
  PERFORM pg_temp.debe_fallar('E5b', $q$SELECT fn_registrar_exportacion('historial', 'XLSX', 1, repeat('a', 64))$q$, 'permiso');
END $$;

RESET ROLE;

-- E6: la restricción de formato acepta XLSX y sigue rechazando otros
DO $$
BEGIN
  IF pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'intercambio_formato')) NOT LIKE '%XLSX%' THEN
    RAISE EXCEPTION 'E6 FALLA: intercambio no acepta XLSX';
  END IF;
  IF pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'intercambio_formato')) NOT LIKE '%JSON%' THEN
    RAISE EXCEPTION 'E6 FALLA: se perdió JSON en intercambio';
  END IF;
END $$;

SELECT 'Pruebas 0020 OK' AS resultado;

ROLLBACK;
