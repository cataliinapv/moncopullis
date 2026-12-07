-- 0019: tiempo real para el panel.
-- Agrega a la publicación supabase_realtime las tablas que el panel escucha para mostrar, sin recargar,
-- lo que se registra desde la app, el bot o otro navegador. Realtime aplica la RLS de cada tabla a cada
-- suscriptor: cada persona solo recibe los cambios de las filas que ya puede leer (por ejemplo, la
-- auditoría solo llega a ADMIN y AUDITOR, y las alertas solo a ADMIN y OPERARIO).
-- La tabla usuario NO se publica. Es idempotente: solo agrega las tablas que faltan.
BEGIN;

DO $$
DECLARE
  t text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;
  FOREACH t IN ARRAY ARRAY['dosis', 'movimiento_inventario', 'tratamiento', 'lote', 'medicamento', 'alerta', 'auditoria'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

COMMIT;
