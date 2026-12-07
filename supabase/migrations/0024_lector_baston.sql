-- 0024: lector de bastón (chip electrónico), ficha completa y árbol genealógico.
--   1. animal: chip (ISO 11784, 15 dígitos, único), sexo, padre (animal registrado o texto: toro de otro predio o pajuela).
--   2. fn_guardar_animal acepta chip, sexo, padre_id y padre_externo. Al editar, si no vienen, se conservan
--      (así el panel o la app antiguos no borran datos).
--   3. fn_ficha_animal: todo el animal en una llamada (datos, resguardo, padres, abuelos, crías, tratamientos,
--      dosis, pendientes y últimas lecturas).
--   4. fn_buscar_lectura: busca por chip o DIIO. Si el chip no está, propone el animal cuyo DIIO calza con los
--      últimos 9 dígitos (solo sugerencia: hay que confirmar con fn_vincular_chip).
--   5. lectura_baston + fn_registrar_lectura: historial de cada pistoleo, idempotente por uuid (la app las guarda
--      sin señal y las envía después).
--   El número se interpreta en el panel y en la app (decimal, con espacio o punto, hexadecimal, prefijos de marca);
--   la base solo recibe chip de 15 dígitos o DIIO de 9 y los valida.
BEGIN;

-- ---------------------------------------------------------------------------------------------
-- 1. Columnas nuevas
-- ---------------------------------------------------------------------------------------------
ALTER TABLE animal
  ADD COLUMN chip          char(15),
  ADD COLUMN sexo          varchar(6),
  ADD COLUMN padre_id      bigint REFERENCES animal(id) ON DELETE RESTRICT,
  ADD COLUMN padre_externo varchar(120);

ALTER TABLE animal
  ADD CONSTRAINT animal_chip_formato   CHECK (chip IS NULL OR chip ~ '^[0-9]{15}$'),
  ADD CONSTRAINT animal_chip_key       UNIQUE (chip),
  ADD CONSTRAINT animal_sexo           CHECK (sexo IS NULL OR sexo IN ('HEMBRA', 'MACHO')),
  ADD CONSTRAINT animal_sexo_categoria CHECK (sexo IS NULL
                                              OR (categoria IN ('VACA', 'VAQUILLA') AND sexo = 'HEMBRA')
                                              OR (categoria = 'TORO' AND sexo = 'MACHO')
                                              OR categoria = 'TERNERO'),
  ADD CONSTRAINT animal_padre_no_propio CHECK (padre_id IS NULL OR padre_id <> id),
  ADD CONSTRAINT animal_padre_uno      CHECK (padre_id IS NULL OR padre_externo IS NULL);

CREATE INDEX animal_padre_idx ON animal (padre_id);

-- Sexo que se deduce de la categoría
UPDATE animal SET sexo = 'HEMBRA' WHERE sexo IS NULL AND categoria IN ('VACA', 'VAQUILLA');
UPDATE animal SET sexo = 'MACHO'  WHERE sexo IS NULL AND categoria = 'TORO';

-- ---------------------------------------------------------------------------------------------
-- 2. fn_guardar_animal con chip, sexo y padre
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_guardar_animal(p_id bigint, p jsonb) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_u     bigint := fn_exigir_rol(ARRAY['ADMIN', 'OPERARIO']);
  v_ant   animal;
  v_n     animal;
  v_diio  text := fn_texto(p, 'diio');
  v_cat   text := fn_texto(p, 'categoria');
  v_est   text := fn_texto(p, 'estado_productivo');
  v_madre bigint := (p ->> 'madre_id')::bigint;
  v_prop  bigint := (p ->> 'propietario_id')::bigint;
  v_chip  text;
  v_sexo  text;
  v_padre bigint;
  v_pext  text;
BEGIN
  IF p_id IS NOT NULL THEN
    SELECT * INTO v_ant FROM animal WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN PERFORM fn_error('El animal no existe.'); END IF;
    IF v_ant.fecha_baja IS NOT NULL THEN PERFORM fn_error('No se puede modificar un animal dado de baja.'); END IF;
  END IF;
  -- Campos de la 0024: si no vienen en p, al editar se conservan los actuales
  v_chip  := CASE WHEN p ? 'chip' THEN fn_texto(p, 'chip') ELSE v_ant.chip END;
  v_sexo  := CASE WHEN p ? 'sexo' THEN fn_texto(p, 'sexo') ELSE v_ant.sexo END;
  v_padre := CASE WHEN p ? 'padre_id' THEN (p ->> 'padre_id')::bigint ELSE v_ant.padre_id END;
  v_pext  := CASE WHEN p ? 'padre_externo' THEN fn_texto(p, 'padre_externo') ELSE v_ant.padre_externo END;
  -- Sexo deducido de la categoría cuando no se indica
  IF v_sexo IS NULL AND v_cat IN ('VACA', 'VAQUILLA') THEN v_sexo := 'HEMBRA'; END IF;
  IF v_sexo IS NULL AND v_cat = 'TORO' THEN v_sexo := 'MACHO'; END IF;

  IF v_diio IS NOT NULL AND v_diio !~ '^[0-9]{9}$' THEN PERFORM fn_error('El DIIO debe tener 9 dígitos.'); END IF;
  IF v_cat IS NULL OR v_cat NOT IN ('VACA', 'VAQUILLA', 'TERNERO', 'TORO') THEN PERFORM fn_error('Elige una categoría.'); END IF;
  IF v_est IS NOT NULL AND (v_cat <> 'VACA' OR v_est NOT IN ('LACTANCIA', 'SECA')) THEN
    PERFORM fn_error('El estado productivo solo aplica a vacas (Lactancia o Seca).');
  END IF;
  IF COALESCE(fn_texto(p, 'origen_ingreso'), 'NACIDO_EN_PREDIO') NOT IN ('NACIDO_EN_PREDIO', 'COMPRA', 'PRESTAMO_RECIBIDO') THEN
    PERFORM fn_error('Elige un origen de ingreso válido.');
  END IF;
  IF v_diio IS NOT NULL AND EXISTS (SELECT 1 FROM animal WHERE diio = v_diio AND id IS DISTINCT FROM p_id) THEN
    PERFORM fn_error('Ya existe un animal con el DIIO ' || v_diio || '.');
  END IF;
  IF v_chip IS NOT NULL AND v_chip !~ '^[0-9]{15}$' THEN PERFORM fn_error('El chip debe tener 15 dígitos.'); END IF;
  IF v_chip IS NOT NULL AND EXISTS (SELECT 1 FROM animal WHERE chip = v_chip AND id IS DISTINCT FROM p_id) THEN
    PERFORM fn_error('El chip ' || v_chip || ' ya está asignado a otro animal.');
  END IF;
  IF v_sexo IS NOT NULL AND v_sexo NOT IN ('HEMBRA', 'MACHO') THEN PERFORM fn_error('Elige el sexo: hembra o macho.'); END IF;
  IF (v_cat IN ('VACA', 'VAQUILLA') AND v_sexo = 'MACHO') OR (v_cat = 'TORO' AND v_sexo = 'HEMBRA') THEN
    PERFORM fn_error('El sexo no corresponde a la categoría.');
  END IF;
  IF v_madre IS NOT NULL AND (v_madre = p_id OR NOT EXISTS (SELECT 1 FROM animal WHERE id = v_madre AND categoria IN ('VACA', 'VAQUILLA'))) THEN
    PERFORM fn_error('La madre debe ser otra vaca o vaquilla registrada.');
  END IF;
  IF v_padre IS NOT NULL AND (v_padre = p_id OR NOT EXISTS (
       SELECT 1 FROM animal WHERE id = v_padre AND (categoria = 'TORO' OR sexo = 'MACHO'))) THEN
    PERFORM fn_error('El padre debe ser otro animal macho registrado (toro o ternero macho).');
  END IF;
  IF v_padre IS NOT NULL AND v_pext IS NOT NULL THEN
    PERFORM fn_error('Indica el padre como animal registrado o como texto, no ambos.');
  END IF;
  IF length(v_pext) > 120 THEN PERFORM fn_error('El padre (texto) admite hasta 120 caracteres.'); END IF;
  IF v_prop IS NOT NULL AND NOT EXISTS (SELECT 1 FROM propietario WHERE id = v_prop AND activo) THEN
    PERFORM fn_error('El propietario no existe o está inactivo.');
  END IF;
  IF (p ->> 'fecha_nacimiento')::date > current_date THEN PERFORM fn_error('La fecha de nacimiento no puede ser futura.'); END IF;

  IF p_id IS NULL THEN
    INSERT INTO animal (diio, categoria, estado_productivo, propietario_id, fecha_nacimiento, observaciones, madre_id,
                        origen_ingreso, chip, sexo, padre_id, padre_externo)
    VALUES (v_diio, v_cat, v_est, v_prop, (p ->> 'fecha_nacimiento')::date, fn_texto(p, 'observaciones'), v_madre,
            COALESCE(fn_texto(p, 'origen_ingreso'), 'NACIDO_EN_PREDIO'), v_chip, v_sexo, v_padre, v_pext)
    RETURNING * INTO v_n;
    PERFORM fn_auditar(v_u, 'CREAR', 'animal', v_n.id, 'Animal registrado: ' || COALESCE(v_diio, 'sin DIIO') || ' (' || v_cat || ')'
                       || CASE WHEN v_chip IS NOT NULL THEN ', chip ' || v_chip ELSE '' END);
  ELSE
    UPDATE animal SET diio = v_diio, categoria = v_cat, estado_productivo = v_est, propietario_id = v_prop,
           fecha_nacimiento = (p ->> 'fecha_nacimiento')::date, observaciones = fn_texto(p, 'observaciones'), madre_id = v_madre,
           origen_ingreso = COALESCE(fn_texto(p, 'origen_ingreso'), 'NACIDO_EN_PREDIO'),
           chip = v_chip, sexo = v_sexo, padre_id = v_padre, padre_externo = v_pext
     WHERE id = p_id RETURNING * INTO v_n;
    PERFORM fn_auditar(v_u, 'MODIFICAR', 'animal', p_id, 'Animal modificado: ' || COALESCE(v_n.diio, 'sin DIIO'), jsonb_build_object(
      'diio', jsonb_build_array(v_ant.diio, v_n.diio), 'categoria', jsonb_build_array(v_ant.categoria, v_n.categoria),
      'estado_productivo', jsonb_build_array(v_ant.estado_productivo, v_n.estado_productivo),
      'propietario_id', jsonb_build_array(v_ant.propietario_id, v_n.propietario_id),
      'fecha_nacimiento', jsonb_build_array(v_ant.fecha_nacimiento, v_n.fecha_nacimiento),
      'madre_id', jsonb_build_array(v_ant.madre_id, v_n.madre_id),
      'origen_ingreso', jsonb_build_array(v_ant.origen_ingreso, v_n.origen_ingreso),
      'chip', jsonb_build_array(v_ant.chip, v_n.chip), 'sexo', jsonb_build_array(v_ant.sexo, v_n.sexo),
      'padre_id', jsonb_build_array(v_ant.padre_id, v_n.padre_id),
      'padre_externo', jsonb_build_array(v_ant.padre_externo, v_n.padre_externo)));
  END IF;
  RETURN v_n.id;
END $$;

-- ---------------------------------------------------------------------------------------------
-- 3. Ficha completa del animal
-- ---------------------------------------------------------------------------------------------
-- Resumen corto de un animal para el árbol (null si no existe)
CREATE FUNCTION fn_animal_corto(p_id bigint) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('id', a.id, 'diio', a.diio, 'chip', a.chip, 'categoria', a.categoria, 'sexo', a.sexo,
                            'fecha_nacimiento', a.fecha_nacimiento, 'de_baja', a.fecha_baja IS NOT NULL,
                            'padre_externo', a.padre_externo)
    FROM animal a WHERE a.id = p_id;
$$;

CREATE FUNCTION fn_ficha_animal(p_id bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_a     animal;
  v_madre animal;
  v_padre animal;
BEGIN
  PERFORM fn_exigir_rol(ARRAY['ADMIN', 'OPERARIO', 'AUDITOR']);
  SELECT * INTO v_a FROM animal WHERE id = p_id;
  IF NOT FOUND THEN PERFORM fn_error('El animal no existe.'); END IF;
  SELECT * INTO v_madre FROM animal WHERE id = v_a.madre_id;
  SELECT * INTO v_padre FROM animal WHERE id = v_a.padre_id;

  RETURN jsonb_build_object(
    'animal', jsonb_build_object(
      'id', v_a.id, 'diio', v_a.diio, 'chip', v_a.chip, 'categoria', v_a.categoria, 'sexo', v_a.sexo,
      'estado_productivo', v_a.estado_productivo, 'fecha_nacimiento', v_a.fecha_nacimiento,
      'fecha_baja', v_a.fecha_baja, 'motivo_baja', v_a.motivo_baja, 'origen_ingreso', v_a.origen_ingreso,
      'observaciones', v_a.observaciones, 'padre_externo', v_a.padre_externo,
      'madre_id', v_a.madre_id, 'padre_id', v_a.padre_id, 'propietario_id', v_a.propietario_id,
      'propietario', (SELECT nombre_completo FROM propietario WHERE id = v_a.propietario_id)),
    'resguardo_hasta', (SELECT max(d.fin_resguardo_leche) FROM dosis d JOIN tratamiento t ON t.id = d.tratamiento_id
                         WHERE t.animal_id = v_a.id AND d.estado = 'APLICADA' AND d.fin_resguardo_leche > now()),
    'madre', fn_animal_corto(v_a.madre_id),
    'padre', fn_animal_corto(v_a.padre_id),
    'abuelos', jsonb_build_object(
      'materna', fn_animal_corto(v_madre.madre_id), 'materno', fn_animal_corto(v_madre.padre_id),
      'materno_externo', v_madre.padre_externo,
      'paterna', fn_animal_corto(v_padre.madre_id), 'paterno', fn_animal_corto(v_padre.padre_id),
      'paterno_externo', v_padre.padre_externo),
    'crias', COALESCE((SELECT jsonb_agg(fn_animal_corto(c.id) ORDER BY c.fecha_nacimiento DESC NULLS LAST, c.id DESC)
                         FROM (SELECT id, fecha_nacimiento FROM animal WHERE madre_id = v_a.id OR padre_id = v_a.id
                                ORDER BY fecha_nacimiento DESC NULLS LAST, id DESC LIMIT 50) c), '[]'::jsonb),
    'tratamientos', COALESCE((SELECT jsonb_agg(x ORDER BY x.fecha DESC) FROM (
        SELECT t.id, t.fecha_creacion AS fecha, t.motivo, t.indicado_por, t.fecha_anulacion IS NOT NULL AS anulado,
               (SELECT count(*) FROM dosis d WHERE d.tratamiento_id = t.id AND d.estado = 'PROGRAMADA')::int AS pendientes,
               (SELECT string_agg(DISTINCT m.nombre_comercial, ', ') FROM dosis d JOIN medicamento m ON m.id = d.medicamento_id
                 WHERE d.tratamiento_id = t.id) AS medicamentos
          FROM tratamiento t WHERE t.animal_id = v_a.id ORDER BY t.fecha_creacion DESC LIMIT 20) x), '[]'::jsonb),
    'dosis', COALESCE((SELECT jsonb_agg(x ORDER BY x.fecha DESC) FROM (
        SELECT d.fecha_aplicada AS fecha, m.nombre_comercial AS medicamento, d.cantidad, m.unidad_base AS unidad,
               l.numero_lote AS lote, d.fin_resguardo_leche AS resguardo_hasta, u.nombres || ' ' || u.apellidos AS por
          FROM dosis d JOIN tratamiento t ON t.id = d.tratamiento_id JOIN medicamento m ON m.id = d.medicamento_id
          LEFT JOIN lote l ON l.id = d.lote_id LEFT JOIN usuario u ON u.id = d.aplicado_por
         WHERE t.animal_id = v_a.id AND d.estado = 'APLICADA'
         ORDER BY d.fecha_aplicada DESC LIMIT 20) x), '[]'::jsonb),
    'pendientes', COALESCE((SELECT jsonb_agg(x ORDER BY x.fecha_programada) FROM (
        SELECT d.id AS dosis_id, d.fecha_programada, m.nombre_comercial AS medicamento, d.cantidad, m.unidad_base AS unidad,
               d.fecha_programada < now() AS atrasada
          FROM dosis d JOIN tratamiento t ON t.id = d.tratamiento_id JOIN medicamento m ON m.id = d.medicamento_id
         WHERE t.animal_id = v_a.id AND d.estado = 'PROGRAMADA' AND t.fecha_anulacion IS NULL
         ORDER BY d.fecha_programada LIMIT 20) x), '[]'::jsonb),
    'lecturas', COALESCE((SELECT jsonb_agg(x ORDER BY x.fecha DESC) FROM (
        SELECT r.fecha_lectura AS fecha, r.origen, r.dispositivo, u.nombres || ' ' || u.apellidos AS por
          FROM lectura_baston r LEFT JOIN usuario u ON u.id = r.usuario_id
         WHERE r.animal_id = v_a.id ORDER BY r.fecha_lectura DESC LIMIT 10) x), '[]'::jsonb));
END $$;

-- ---------------------------------------------------------------------------------------------
-- 4. Buscar lo que leyó el bastón
-- ---------------------------------------------------------------------------------------------
CREATE FUNCTION fn_buscar_lectura(p_chip text DEFAULT NULL, p_diio text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id bigint;
  v_c  animal;
BEGIN
  PERFORM fn_exigir_rol(ARRAY['ADMIN', 'OPERARIO', 'AUDITOR']);
  IF p_chip IS NULL AND p_diio IS NULL THEN PERFORM fn_error('No llegó ningún número.'); END IF;
  IF p_chip IS NOT NULL AND p_chip !~ '^[0-9]{15}$' THEN PERFORM fn_error('El chip debe tener 15 dígitos.'); END IF;
  IF p_diio IS NOT NULL AND p_diio !~ '^[0-9]{9}$' THEN PERFORM fn_error('El DIIO debe tener 9 dígitos.'); END IF;

  IF p_chip IS NOT NULL THEN SELECT id INTO v_id FROM animal WHERE chip = p_chip; END IF;
  IF v_id IS NULL AND p_diio IS NOT NULL THEN SELECT id INTO v_id FROM animal WHERE diio = p_diio; END IF;
  IF v_id IS NOT NULL THEN
    RETURN jsonb_build_object('estado', 'encontrado', 'chip', p_chip, 'diio', p_diio, 'ficha', fn_ficha_animal(v_id));
  END IF;

  -- Chip sin animal: ¿hay uno sin chip cuyo DIIO calce con los últimos 9 dígitos? Solo se sugiere.
  IF p_chip IS NOT NULL THEN
    SELECT * INTO v_c FROM animal WHERE diio = right(p_chip, 9) AND chip IS NULL AND fecha_baja IS NULL;
    IF FOUND THEN
      RETURN jsonb_build_object('estado', 'sugerido', 'chip', p_chip, 'diio', p_diio, 'sugerido', fn_animal_corto(v_c.id));
    END IF;
  END IF;
  RETURN jsonb_build_object('estado', 'nuevo', 'chip', p_chip, 'diio', p_diio,
                            'diio_sugerido', CASE WHEN p_chip IS NOT NULL THEN right(p_chip, 9) END);
END $$;

-- Asignar (o cambiar, si se perdió el arete) el chip de un animal
CREATE FUNCTION fn_vincular_chip(p_animal_id bigint, p_chip text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_u bigint := fn_exigir_rol(ARRAY['ADMIN', 'OPERARIO']);
  v_a animal;
BEGIN
  IF p_chip IS NULL OR p_chip !~ '^[0-9]{15}$' THEN PERFORM fn_error('El chip debe tener 15 dígitos.'); END IF;
  SELECT * INTO v_a FROM animal WHERE id = p_animal_id FOR UPDATE;
  IF NOT FOUND THEN PERFORM fn_error('El animal no existe.'); END IF;
  IF v_a.fecha_baja IS NOT NULL THEN PERFORM fn_error('El animal está dado de baja.'); END IF;
  IF v_a.chip = p_chip THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM animal WHERE chip = p_chip) THEN
    PERFORM fn_error('El chip ' || p_chip || ' ya está asignado a otro animal.');
  END IF;
  UPDATE animal SET chip = p_chip WHERE id = p_animal_id;
  -- Las lecturas anteriores de ese chip quedan asociadas al animal
  UPDATE lectura_baston SET animal_id = p_animal_id WHERE chip = p_chip AND animal_id IS NULL;
  PERFORM fn_auditar(v_u, 'MODIFICAR', 'animal', p_animal_id,
                     CASE WHEN v_a.chip IS NULL THEN 'Chip asignado: ' ELSE 'Chip cambiado: ' END || p_chip,
                     jsonb_build_object('chip', jsonb_build_array(v_a.chip, p_chip)));
END $$;

-- ---------------------------------------------------------------------------------------------
-- 5. Historial de lecturas del bastón
-- ---------------------------------------------------------------------------------------------
CREATE TABLE lectura_baston (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  uuid           uuid        NOT NULL UNIQUE,
  codigo_leido   varchar(80) NOT NULL,
  chip           char(15)    CHECK (chip IS NULL OR chip ~ '^[0-9]{15}$'),
  diio           char(9)     CHECK (diio IS NULL OR diio ~ '^[0-9]{9}$'),
  animal_id      bigint      REFERENCES animal(id) ON DELETE RESTRICT,
  usuario_id     bigint      NOT NULL REFERENCES usuario(id) ON DELETE RESTRICT,
  origen         varchar(10) NOT NULL CHECK (origen IN ('WEBAPP', 'APPMOVIL')),
  dispositivo    varchar(80),
  fecha_lectura  timestamptz NOT NULL,
  fecha_registro timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lectura_algo CHECK (chip IS NOT NULL OR diio IS NOT NULL)
);
CREATE INDEX lectura_animal_idx  ON lectura_baston (animal_id, fecha_lectura DESC);
CREATE INDEX lectura_chip_idx    ON lectura_baston (chip);
CREATE INDEX lectura_usuario_idx ON lectura_baston (usuario_id);
ALTER TABLE lectura_baston ENABLE ROW LEVEL SECURITY;
CREATE POLICY lectura_operacion ON lectura_baston FOR SELECT TO authenticated
  USING ((SELECT fn_rol_actual()) = ANY (ARRAY['ADMIN', 'OPERARIO', 'AUDITOR']));
REVOKE ALL ON lectura_baston FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON lectura_baston FROM authenticated;

CREATE FUNCTION fn_registrar_lectura(p_uuid uuid, p_codigo text, p_chip text, p_diio text, p_fecha timestamptz,
                                     p_origen text, p_dispositivo text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_u     bigint := fn_exigir_rol(ARRAY['ADMIN', 'OPERARIO']);
  v_prev  lectura_baston;
  v_id    bigint;
  v_fecha timestamptz := COALESCE(p_fecha, now());
BEGIN
  IF p_uuid IS NULL THEN PERFORM fn_error('Falta el identificador de la lectura.'); END IF;
  SELECT * INTO v_prev FROM lectura_baston WHERE uuid = p_uuid;
  IF FOUND THEN RETURN jsonb_build_object('estado', 'ya_registrada', 'animal_id', v_prev.animal_id); END IF;
  IF p_chip IS NULL AND p_diio IS NULL THEN PERFORM fn_error('No llegó ningún número.'); END IF;
  IF p_chip IS NOT NULL AND p_chip !~ '^[0-9]{15}$' THEN PERFORM fn_error('El chip debe tener 15 dígitos.'); END IF;
  IF p_diio IS NOT NULL AND p_diio !~ '^[0-9]{9}$' THEN PERFORM fn_error('El DIIO debe tener 9 dígitos.'); END IF;
  IF p_origen NOT IN ('WEBAPP', 'APPMOVIL') THEN PERFORM fn_error('Origen de lectura no válido.'); END IF;
  IF v_fecha > now() + interval '5 minutes' THEN PERFORM fn_error('La fecha de lectura no puede ser futura.'); END IF;
  IF v_fecha < now() - interval '60 days' THEN PERFORM fn_error('La lectura tiene más de 60 días.'); END IF;

  IF p_chip IS NOT NULL THEN SELECT id INTO v_id FROM animal WHERE chip = p_chip; END IF;
  IF v_id IS NULL AND p_diio IS NOT NULL THEN SELECT id INTO v_id FROM animal WHERE diio = p_diio; END IF;
  INSERT INTO lectura_baston (uuid, codigo_leido, chip, diio, animal_id, usuario_id, origen, dispositivo, fecha_lectura)
  VALUES (p_uuid, left(COALESCE(NULLIF(btrim(p_codigo), ''), COALESCE(p_chip, p_diio)), 80), p_chip, p_diio, v_id, v_u,
          p_origen, left(NULLIF(btrim(p_dispositivo), ''), 80), v_fecha);
  RETURN jsonb_build_object('estado', 'registrada', 'animal_id', v_id);
END $$;

-- Permisos: solo con sesión; las utilidades internas no se exponen
REVOKE ALL ON FUNCTION fn_animal_corto(bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION fn_ficha_animal(bigint), fn_buscar_lectura(text, text), fn_vincular_chip(bigint, text),
                       fn_registrar_lectura(uuid, text, text, text, timestamptz, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION fn_ficha_animal(bigint), fn_buscar_lectura(text, text), fn_vincular_chip(bigint, text),
                          fn_registrar_lectura(uuid, text, text, text, timestamptz, text, text) TO authenticated;

COMMIT;
