-- =====================================================================
-- Migración 0020: exportación a Excel y nombres de usuario visibles.
-- Aditiva: no cambia datos existentes.
--
-- 1. fn_usuarios_publico(): nombres y rol de todas las cuentas (activas o no) para
--    mostrar quién hizo cada acción. La RLS de usuario solo deja al ADMIN leer a los
--    demás; el AUDITOR y el OPERARIO veían "El sistema". No entrega correo, RUT,
--    teléfono ni datos de Telegram.
-- 2. intercambio acepta el formato 'XLSX' (los registros 'CSV' y 'JSON' siguen válidos).
-- 3. fn_registrar_exportacion acepta 'XLSX', los módulos del panel y un texto opcional
--    con los filtros usados. Sigue guardando quién exportó, módulo, filas y huella SHA-256.
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- 1. Nombres de usuario para el historial y las exportaciones
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_usuarios_publico()
RETURNS TABLE(id bigint, nombres text, apellidos text, rol text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM fn_exigir_rol(ARRAY['ADMIN', 'OPERARIO', 'AUDITOR']);
  RETURN QUERY
    SELECT u.id, u.nombres::text, u.apellidos::text, u.rol::text
      FROM usuario u
     ORDER BY u.nombres, u.apellidos, u.id;
END $$;

COMMENT ON FUNCTION fn_usuarios_publico() IS
  'Nombres y rol de todos los usuarios (sin correo, RUT, teléfono ni Telegram) para mostrar quién hizo cada acción.';

REVOKE ALL ON FUNCTION fn_usuarios_publico() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION fn_usuarios_publico() TO authenticated;

-- ---------------------------------------------------------------------
-- 2. Formato XLSX en el registro de intercambios
-- ---------------------------------------------------------------------
ALTER TABLE intercambio DROP CONSTRAINT intercambio_formato;
ALTER TABLE intercambio ADD CONSTRAINT intercambio_formato CHECK (formato IN ('CSV', 'JSON', 'XLSX'));

-- ---------------------------------------------------------------------
-- 3. Registro de exportaciones
-- ---------------------------------------------------------------------
-- Se reemplaza la firma de 4 parámetros por una de 5 con el último opcional:
-- las llamadas antiguas (4 parámetros, por nombre o posición) siguen funcionando.
DROP FUNCTION fn_registrar_exportacion(text, text, integer, text);

CREATE FUNCTION fn_registrar_exportacion(p_alcance text, p_formato text, p_filas integer, p_sha256 text,
                                         p_filtros text DEFAULT NULL) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_rol    text := fn_rol_actual();
  v_u      bigint := fn_exigir_rol(ARRAY['ADMIN', 'AUDITOR']);
  v_id     bigint;
  v_modulo text;
  v_texto  text;
BEGIN
  IF p_formato IS NULL OR p_formato NOT IN ('CSV', 'JSON', 'XLSX') THEN PERFORM fn_error('Formato no válido.'); END IF;
  IF p_sha256 IS NULL OR p_sha256 !~ '^[0-9a-f]{64}$' THEN PERFORM fn_error('Huella del archivo no válida.'); END IF;
  IF COALESCE(p_filas, -1) < 0 THEN PERFORM fn_error('Cantidad de filas no válida.'); END IF;
  IF p_alcance IS NULL OR btrim(p_alcance) = '' THEN PERFORM fn_error('Falta indicar qué se exportó.'); END IF;
  -- Módulos del panel (0020) y nombres de tabla de las exportaciones anteriores.
  IF v_rol = 'AUDITOR' AND p_alcance NOT IN (
       'tratamientos', 'inventario', 'movimientos', 'animales', 'historial',
       'auditoria', 'auditoria_detalle', 'movimiento_inventario', 'tratamiento', 'dosis') THEN
    PERFORM fn_error('El auditor solo puede exportar las tablas de consulta.');
  END IF;

  v_modulo := CASE p_alcance
    WHEN 'tratamientos' THEN 'Tratamientos y dosis'
    WHEN 'inventario'   THEN 'Inventario'
    WHEN 'movimientos'  THEN 'Movimientos de stock'
    WHEN 'animales'     THEN 'Animales'
    WHEN 'historial'    THEN 'Historial'
    WHEN 'alertas'      THEN 'Alertas'
    WHEN 'usuarios'     THEN 'Usuarios'
    ELSE p_alcance END;
  v_texto := 'Exportación' || CASE WHEN p_formato = 'XLSX' THEN ' a Excel' ELSE ' ' || p_formato END
          || ' de ' || v_modulo || ' (' || p_filas || CASE WHEN p_filas = 1 THEN ' fila)' ELSE ' filas)' END
          || COALESCE(': ' || NULLIF(btrim(p_filtros), ''), '');

  INSERT INTO intercambio (uuid, usuario_id, tipo, alcance, formato, filas, sha256, resultado)
  VALUES (gen_random_uuid(), v_u, 'EXPORTACION', left(p_alcance, 40), p_formato, p_filas, p_sha256, 'OK')
  RETURNING id INTO v_id;
  PERFORM fn_auditar(v_u, 'EXPORTAR', 'intercambio', v_id, v_texto);
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION fn_registrar_exportacion(text, text, integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION fn_registrar_exportacion(text, text, integer, text, text) TO authenticated;

COMMIT;
