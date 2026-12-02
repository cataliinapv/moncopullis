-- 0017: desvincular Telegram desde el panel.
-- Cada persona puede soltar su propio Telegram para vincular otra cuenta de Telegram;
-- un ADMIN puede hacerlo por otra persona (por ejemplo, si perdió el teléfono).
-- Los registros del bot que quedaron sin confirmar se cancelan: si ese Telegram se vincula
-- después a otra cuenta, no podría confirmar un registro hecho a nombre de la anterior.
BEGIN;

CREATE OR REPLACE FUNCTION fn_desvincular_telegram(p_usuario_id bigint DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_u      bigint := fn_exigir_rol(ARRAY['ADMIN', 'OPERARIO']);
  v_obj    bigint := coalesce(p_usuario_id, v_u);
  v_tg     bigint;
BEGIN
  IF v_obj <> v_u AND fn_rol_actual() <> 'ADMIN' THEN
    PERFORM fn_error('Solo un administrador puede desvincular el Telegram de otra persona.');
  END IF;
  SELECT telegram_user_id INTO v_tg FROM usuario WHERE id = v_obj FOR UPDATE;
  IF NOT FOUND THEN PERFORM fn_error('No existe ese usuario.'); END IF;
  IF v_tg IS NULL THEN PERFORM fn_error('Esta cuenta no tiene Telegram vinculado.'); END IF;

  UPDATE usuario SET telegram_user_id = NULL, telegram_codigo_hash = NULL,
                     telegram_codigo_expira = NULL, telegram_codigo_intentos = 0
   WHERE id = v_obj;
  UPDATE mensaje_bot SET estado = 'CANCELADO', fecha_respuesta = now(), detalle_error = 'Telegram desvinculado'
   WHERE telegram_from_id = v_tg AND estado = 'RECIBIDO';
  PERFORM fn_auditar(v_u, 'MODIFICAR', 'usuario', v_obj, 'Telegram desvinculado',
                     jsonb_build_object('telegram_user_id', jsonb_build_array(v_tg, NULL)));
END $$;

REVOKE ALL ON FUNCTION fn_desvincular_telegram(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION fn_desvincular_telegram(bigint) TO authenticated;

COMMIT;
