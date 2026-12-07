-- 0022: ajustes de la revisión final.
--   1. Políticas de lectura: (SELECT fn_rol_actual()) se evalúa una vez por consulta y no por fila.
--      Importa con tiempo real: Realtime revisa la RLS por cada persona conectada en cada cambio. Misma regla, mismo resultado.
--   2. fn_registrar_exportacion: el texto de filtros que va a la auditoría se limita a 200 caracteres.
--   3. fn_bot_vincular: si el Telegram está en una cuenta DESACTIVADA, se libera al vincular con un código válido
--      (esa persona no puede entrar al panel a desvincularlo). Con una cuenta activa sigue igual que antes.
BEGIN;

ALTER POLICY lectura_alertas ON public.alerta USING ((SELECT fn_rol_actual()) = ANY (ARRAY['ADMIN', 'OPERARIO']));
ALTER POLICY lectura_operacion ON public.animal USING ((SELECT fn_rol_actual()) = ANY (ARRAY['ADMIN', 'OPERARIO', 'AUDITOR']));
ALTER POLICY lectura_auditoria ON public.auditoria USING ((SELECT fn_rol_actual()) = ANY (ARRAY['ADMIN', 'AUDITOR']));
ALTER POLICY lectura_auditoria ON public.auditoria_detalle USING ((SELECT fn_rol_actual()) = ANY (ARRAY['ADMIN', 'AUDITOR']));
ALTER POLICY lectura_operacion ON public.documento_veterinario USING ((SELECT fn_rol_actual()) = ANY (ARRAY['ADMIN', 'OPERARIO', 'AUDITOR']));
ALTER POLICY lectura_operacion ON public.dosis USING ((SELECT fn_rol_actual()) = ANY (ARRAY['ADMIN', 'OPERARIO', 'AUDITOR']));
ALTER POLICY lectura_auditoria ON public.importacion USING ((SELECT fn_rol_actual()) = ANY (ARRAY['ADMIN', 'AUDITOR']));
ALTER POLICY lectura_auditoria ON public.importacion_registro USING ((SELECT fn_rol_actual()) = ANY (ARRAY['ADMIN', 'AUDITOR']));
ALTER POLICY lectura_intercambio ON public.intercambio USING ((SELECT fn_rol_actual()) = ANY (ARRAY['ADMIN', 'AUDITOR']));
ALTER POLICY lectura_operacion ON public.lote USING ((SELECT fn_rol_actual()) = ANY (ARRAY['ADMIN', 'OPERARIO', 'AUDITOR']));
ALTER POLICY lectura_operacion ON public.medicamento USING ((SELECT fn_rol_actual()) = ANY (ARRAY['ADMIN', 'OPERARIO', 'AUDITOR']));
ALTER POLICY lectura_operacion ON public.movimiento_inventario USING ((SELECT fn_rol_actual()) = ANY (ARRAY['ADMIN', 'OPERARIO', 'AUDITOR']));
ALTER POLICY lectura_operacion ON public.propietario USING ((SELECT fn_rol_actual()) = ANY (ARRAY['ADMIN', 'OPERARIO', 'AUDITOR']));
ALTER POLICY lectura_operacion ON public.tratamiento USING ((SELECT fn_rol_actual()) = ANY (ARRAY['ADMIN', 'OPERARIO', 'AUDITOR']));
ALTER POLICY lectura_bot ON public.mensaje_bot USING ((SELECT fn_rol_actual()) = 'ADMIN');
ALTER POLICY lectura_admin ON public.proveedor USING ((SELECT fn_rol_actual()) = 'ADMIN');
ALTER POLICY lectura_usuario ON public.usuario USING ((SELECT fn_rol_actual()) = 'ADMIN' OR auth_user_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION fn_registrar_exportacion(p_alcance text, p_formato text, p_filas integer, p_sha256 text,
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
          || COALESCE(': ' || NULLIF(left(btrim(p_filtros), 200), ''), '');

  INSERT INTO intercambio (uuid, usuario_id, tipo, alcance, formato, filas, sha256, resultado)
  VALUES (gen_random_uuid(), v_u, 'EXPORTACION', left(p_alcance, 40), p_formato, p_filas, p_sha256, 'OK')
  RETURNING id INTO v_id;
  PERFORM fn_auditar(v_u, 'EXPORTAR', 'intercambio', v_id, v_texto);
  RETURN v_id;
END $$;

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
  -- Una cuenta desactivada no puede entrar a desvincular: su Telegram se libera al vincular con éxito (más abajo).
  IF FOUND AND v_otro.activo THEN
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
  IF v_otro.id IS NOT NULL THEN
    UPDATE usuario SET telegram_user_id = NULL WHERE id = v_otro.id;
    PERFORM fn_auditar(v.id, 'MODIFICAR', 'usuario', v_otro.id, 'Telegram liberado de una cuenta desactivada',
                       jsonb_build_object('telegram_user_id', jsonb_build_array(p_tg, NULL)));
  END IF;
  UPDATE usuario SET telegram_user_id = p_tg, telegram_codigo_hash = NULL, telegram_codigo_expira = NULL,
                     telegram_codigo_intentos = 0
   WHERE id = v.id;
  PERFORM fn_auditar(v.id, 'MODIFICAR', 'usuario', v.id, 'Cuenta vinculada a Telegram',
                     jsonb_build_object('telegram_user_id', jsonb_build_array(NULL, p_tg)));
  RETURN 'Listo, ' || v.nombres || '. Tu cuenta quedó vinculada. Usa los botones de abajo.';
END $$;

COMMIT;
