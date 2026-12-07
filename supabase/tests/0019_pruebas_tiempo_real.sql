-- Pruebas de la migración 0019 (tiempo real). Todo termina en ROLLBACK.
BEGIN;

DO $$
DECLARE
  t text;
BEGIN
  -- T1: las siete tablas que escucha el panel están publicadas
  FOREACH t IN ARRAY ARRAY['dosis', 'movimiento_inventario', 'tratamiento', 'lote', 'medicamento', 'alerta', 'auditoria'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      RAISE EXCEPTION 'T1 FALLA: % no está en supabase_realtime', t;
    END IF;
    -- T2: todas tienen RLS activa (Realtime la aplica a cada suscriptor)
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = format('public.%I', t)::regclass) THEN
      RAISE EXCEPTION 'T2 FALLA: % no tiene RLS activa', t;
    END IF;
  END LOOP;

  -- T3: datos personales y secretos no se publican
  FOREACH t IN ARRAY ARRAY['usuario', 'mensaje_bot'] LOOP
    IF EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      RAISE EXCEPTION 'T3 FALLA: % no debe estar en supabase_realtime', t;
    END IF;
  END LOOP;

  -- T4: la publicación entrega altas, cambios y bajas
  IF NOT (SELECT pubinsert AND pubupdate AND pubdelete FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RAISE EXCEPTION 'T4 FALLA: la publicación no entrega insert/update/delete';
  END IF;

  RAISE NOTICE '0019: todas las pruebas pasaron';
END $$;

ROLLBACK;
