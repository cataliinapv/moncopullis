-- 0021: ajustes del bot tras la revisión de código.
--   1. fn_bot_dosis_pendientes: un animal sin DIIO aparece como 'Sin DIIO' (antes el bot mostraba "null").
--   2. fn_bot_animal: agrega 'puede_registrar' (ADMIN u OPERARIO) para que el bot no muestre botones
--      de registrar al AUDITOR. Las demás claves no cambian. Los permisos de ejecución se conservan.
BEGIN;

CREATE OR REPLACE FUNCTION fn_bot_dosis_pendientes(p_clave text, p_tg bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM fn_bot_validar(p_clave);
  PERFORM fn_bot_usuario_operador(p_tg);
  RETURN COALESCE((SELECT jsonb_agg(x ORDER BY x.fecha_programada, x.dosis_id) FROM (
      SELECT d.id AS dosis_id, COALESCE(a.diio, 'Sin DIIO') AS diio, a.categoria, m.nombre_comercial AS medicamento, d.cantidad,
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

CREATE OR REPLACE FUNCTION fn_bot_animal(p_clave text, p_tg bigint, p_diio text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_a animal;
  v_u usuario;
BEGIN
  PERFORM fn_bot_validar(p_clave);
  v_u := fn_bot_usuario_vinculado(p_tg);
  SELECT * INTO v_a FROM animal WHERE diio = btrim(p_diio);
  IF NOT FOUND THEN PERFORM fn_error('No encontré un animal con DIIO ' || btrim(p_diio) || '.'); END IF;
  RETURN jsonb_build_object(
    'diio', v_a.diio, 'categoria', v_a.categoria, 'de_baja', v_a.fecha_baja IS NOT NULL,
    'puede_registrar', v_u.rol IN ('ADMIN', 'OPERARIO'),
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

COMMIT;
