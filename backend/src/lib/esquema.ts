import { pool } from "../db.js";
import { carpetaConstruccionActual } from "./estructura.js";

let preparacion: Promise<void> | null = null;

// Columnas agregadas después de la creación inicial; idempotente para bases ya existentes.
export function asegurarEsquema(): Promise<void> {
  if (!preparacion) {
    preparacion = (async () => {
      await pool.query("ALTER TABLE proyectos ADD COLUMN IF NOT EXISTS estructura TEXT");
      await pool.query("ALTER TABLE proyectos ADD COLUMN IF NOT EXISTS nombre_corto TEXT NOT NULL DEFAULT ''");
      await pool.query("ALTER TABLE proyectos ADD COLUMN IF NOT EXISTS numero_contrato TEXT NOT NULL DEFAULT ''");
      await pool.query("ALTER TABLE proyectos ADD COLUMN IF NOT EXISTS organizadores TEXT NOT NULL DEFAULT ''");
      await pool.query("ALTER TABLE proyectos ADD COLUMN IF NOT EXISTS entidad_contratante TEXT NOT NULL DEFAULT ''");
      await pool.query("ALTER TABLE proyectos ADD COLUMN IF NOT EXISTS entidad_contratista TEXT NOT NULL DEFAULT ''");
      await pool.query("ALTER TABLE proyectos ADD COLUMN IF NOT EXISTS fecha_asignacion DATE");
      await pool.query("ALTER TABLE proyectos ADD COLUMN IF NOT EXISTS creado_por TEXT");
      await pool.query(
        "ALTER TABLE proyectos ADD COLUMN IF NOT EXISTS avance_origen TEXT NOT NULL DEFAULT 'Manual'",
      );
      await pool.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
             WHERE conrelid = 'proyectos'::regclass
               AND conname = 'proyectos_avance_origen_check'
          ) THEN
            ALTER TABLE proyectos ADD CONSTRAINT proyectos_avance_origen_check
              CHECK (avance_origen IN ('Manual', 'EDT', 'Gantt'));
          END IF;
        END $$;
      `);
      await pool.query(
        "ALTER TABLE proyectos ADD COLUMN IF NOT EXISTS presupuesto_negociacion BIGINT NOT NULL DEFAULT 0",
      );
      await pool.query(
        "ALTER TABLE proyectos ADD COLUMN IF NOT EXISTS presupuesto_ejecucion BIGINT NOT NULL DEFAULT 0",
      );
      await pool.query(
        "ALTER TABLE proyectos ADD COLUMN IF NOT EXISTS presupuesto_alerta BIGINT NOT NULL DEFAULT 0",
      );
      await pool.query("ALTER TABLE documentos ADD COLUMN IF NOT EXISTS carpeta TEXT");
      await pool.query("ALTER TABLE documentos ADD COLUMN IF NOT EXISTS fecha_documento DATE");
      await pool.query("ALTER TABLE documentos ADD COLUMN IF NOT EXISTS numero_documento TEXT");

      // La estructura de «Construcción ejecución» se alineó con el modelo de carpetas:
      // se migran las rutas antiguas de documentos y actividades sin borrar archivos.
      const { rows: documentosAntiguos } = await pool.query<{ id: string; carpeta: string }>(
        `SELECT d.id, d.carpeta
           FROM documentos d
           JOIN proyectos p ON p.id = d.proyecto_id
          WHERE p.estructura = 'construccion'
            AND d.carpeta IS NOT NULL
            AND (d.carpeta LIKE '2.Control de obra/%'
              OR d.carpeta LIKE '4.Calidad/%'
              OR d.carpeta LIKE '3.Comunicaciones/%')`,
      );
      for (const documento of documentosAntiguos) {
        const carpeta = carpetaConstruccionActual(documento.carpeta);
        if (carpeta !== documento.carpeta) {
          await pool.query("UPDATE documentos SET carpeta = $1 WHERE id = $2", [carpeta, documento.id]);
        }
      }

      const { rows: actividadesAntiguas } = await pool.query<{ id: string; carpeta: string }>(
        `SELECT a.id, a.carpeta
           FROM edt_actividades a
           JOIN proyectos p ON p.id = a.proyecto_id
          WHERE p.estructura = 'construccion'
            AND a.carpeta IS NOT NULL
            AND (a.carpeta LIKE '2.Control de obra/%'
              OR a.carpeta LIKE '4.Calidad/%'
              OR a.carpeta LIKE '3.Comunicaciones/%')`,
      );
      for (const actividad of actividadesAntiguas) {
        const carpeta = carpetaConstruccionActual(actividad.carpeta);
        if (carpeta !== actividad.carpeta) {
          await pool.query("UPDATE edt_actividades SET carpeta = $1 WHERE id = $2", [carpeta, actividad.id]);
        }
      }

      // El CHECK original sólo admitía cinco estados; se reemplaza sin perder filas.
      await pool.query(`
        DO $$
        DECLARE restriccion record;
        BEGIN
          FOR restriccion IN
            SELECT conname FROM pg_constraint
             WHERE conrelid = 'proyectos'::regclass
               AND contype = 'c'
               AND pg_get_constraintdef(oid) LIKE '%estado%'
          LOOP
            EXECUTE format('ALTER TABLE proyectos DROP CONSTRAINT %I', restriccion.conname);
          END LOOP;
        END $$;
      `);
      await pool.query(`
        ALTER TABLE proyectos ADD CONSTRAINT proyectos_estado_check
          CHECK (estado IN (
            'En formulación',
            'En ejecución',
            'En ejecución, prorrogado en tiempo',
            'En ejecución, adición presupuestal',
            'En ejecución, modificado',
            'Suspendido',
            'Finalizado',
            'Cerrado'
          ))
      `);

      // Reordenó «Control de obra»: anticipo salió del presupuesto y las fases se renumeraron.
      // Sólo cambia metadatos; los archivos físicos y los blobs conservan su ruta.
      const prefijo = "'2.Control de obra/";
      await pool.query(`
        UPDATE documentos d SET carpeta = '2.Control de obra/1.Anticipo'
          FROM proyectos p
         WHERE d.proyecto_id = p.id AND p.estructura = 'construccion'
           AND (d.carpeta = ${prefijo}1.Cronograma y presupuesto/1.Ppto ejecucion/0.Anticipo'
                OR d.carpeta LIKE ${prefijo}1.Cronograma y presupuesto/1.Ppto ejecucion/0.Anticipo/%')
      `);
      for (const cambio of [
        ["1.Cronograma y presupuesto", "2.Cronograma y presupuesto"],
        ["2.Registro fotografico", "3.Registro fotografico"],
        ["3.Modificaciones al proyecto", "5.Modificaciones al proyecto"],
      ]) {
        const [viejo, nuevo] = cambio;
        await pool.query(
          `UPDATE documentos d
              SET carpeta = $1 || substr(d.carpeta, $2::int)
             FROM proyectos p
            WHERE d.proyecto_id = p.id AND p.estructura = 'construccion'
              AND (d.carpeta = $3 OR d.carpeta LIKE $3 || '/%')`,
          [`2.Control de obra/${nuevo}`, `2.Control de obra/${viejo}`.length + 1, `2.Control de obra/${viejo}`],
        );
      }

      await pool.query("ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS telefono TEXT");
      await pool.query(
        "ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS whatsapp_opt_in BOOLEAN NOT NULL DEFAULT false",
      );
      // 2FA: el login y el callback de Google leen estas columnas; sin ellas todo inicio de sesión falla.
      await pool.query("ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS totp_secret TEXT");
      await pool.query("ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS totp_habilitado_en TIMESTAMPTZ");
      await pool.query("ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS totp_codigos TEXT[]");
      await pool.query(`
        CREATE TABLE IF NOT EXISTS desafios_2fa (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          usuario_id UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
          token_hash TEXT NOT NULL UNIQUE,
          expira_en TIMESTAMPTZ NOT NULL,
          intentos INT NOT NULL DEFAULT 0,
          creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await pool.query("CREATE INDEX IF NOT EXISTS ix_desafios_2fa_expira ON desafios_2fa (expira_en)");
      await pool.query(`
        CREATE TABLE IF NOT EXISTS edt_actividades (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          proyecto_id TEXT NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
          etapa SMALLINT NOT NULL CHECK (etapa BETWEEN 1 AND 3),
          padre_id UUID REFERENCES edt_actividades(id) ON DELETE CASCADE,
          actividad TEXT NOT NULL DEFAULT '',
          responsable TEXT,
          fecha_cumplimiento DATE,
          estado TEXT NOT NULL DEFAULT 'No realizado'
            CHECK (estado IN ('Completado', 'En ejecución', 'No realizado')),
          orden INTEGER NOT NULL DEFAULT 0,
          creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
          actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS ix_edt_proyecto ON edt_actividades (proyecto_id, etapa, orden)",
      );
      await pool.query(
        "ALTER TABLE edt_actividades ADD COLUMN IF NOT EXISTS responsable_id UUID REFERENCES usuarios(id) ON DELETE SET NULL",
      );
      // Vincula responsables históricos escritos a mano con usuarios registrados del mismo nombre.
      await pool.query(`
        UPDATE edt_actividades e
           SET responsable_id = u.id
          FROM usuarios u
         WHERE e.responsable_id IS NULL
           AND e.responsable IS NOT NULL
           AND lower(btrim(e.responsable)) = lower(btrim(u.nombre))
           AND u.activo = true
      `);
      await pool.query(
        "ALTER TABLE tareas_tablero ADD COLUMN IF NOT EXISTS edt_actividad_id UUID REFERENCES edt_actividades(id) ON DELETE SET NULL",
      );
      await pool.query(
        "CREATE INDEX IF NOT EXISTS ix_tareas_tablero_edt ON tareas_tablero (edt_actividad_id)",
      );

      await pool.query(`
        DO $$
        DECLARE nueva BOOLEAN;
        BEGIN
          SELECT NOT EXISTS (
            SELECT 1 FROM information_schema.columns
             WHERE table_schema = current_schema()
               AND table_name = 'proyectos' AND column_name = 'tipo_contrato'
          ) INTO nueva;
          IF nueva THEN
            ALTER TABLE proyectos ADD COLUMN tipo_contrato TEXT NOT NULL DEFAULT 'Interventoría';
            -- La estructura de construcción identifica los contratos de obra existentes.
            UPDATE proyectos SET tipo_contrato = 'Obra' WHERE estructura = 'construccion';
          END IF;
        END $$;
      `);
      await pool.query(`
        DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'proyectos'::regclass
       AND conname = 'proyectos_tipo_contrato_check'
       AND pg_get_constraintdef(oid) LIKE '%Consultoría%'
  ) THEN
    ALTER TABLE proyectos DROP CONSTRAINT IF EXISTS proyectos_tipo_contrato_check;
    ALTER TABLE proyectos ADD CONSTRAINT proyectos_tipo_contrato_check
      CHECK (tipo_contrato IN ('Obra', 'Interventoría', 'Consultoría'));
  END IF;
END $$;
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS edt_fases (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          proyecto_id TEXT NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
          nombre TEXT NOT NULL,
          descripcion TEXT NOT NULL DEFAULT '',
          clave TEXT,
          orden INTEGER NOT NULL DEFAULT 1,
          es_principal BOOLEAN NOT NULL DEFAULT false,
          depende_de_fase_id UUID REFERENCES edt_fases(id) ON DELETE SET NULL,
          creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
          actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS ix_edt_fases_proyecto ON edt_fases (proyecto_id, orden)",
      );
      await pool.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS ux_edt_fases_clave
          ON edt_fases (proyecto_id, clave) WHERE clave IS NOT NULL
      `);
      await pool.query("ALTER TABLE edt_actividades ADD COLUMN IF NOT EXISTS fase_id UUID REFERENCES edt_fases(id) ON DELETE CASCADE");
      await pool.query("ALTER TABLE edt_actividades ADD COLUMN IF NOT EXISTS descripcion TEXT NOT NULL DEFAULT ''");
      await pool.query("ALTER TABLE edt_actividades ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'Actividad'");
      await pool.query("ALTER TABLE edt_actividades ADD COLUMN IF NOT EXISTS plantilla_clave TEXT");
      await pool.query("ALTER TABLE edt_actividades ADD COLUMN IF NOT EXISTS prioridad TEXT NOT NULL DEFAULT 'Alta'");
      await pool.query("ALTER TABLE edt_actividades ADD COLUMN IF NOT EXISTS requiere_documento BOOLEAN NOT NULL DEFAULT false");
      await pool.query("ALTER TABLE edt_actividades ADD COLUMN IF NOT EXISTS no_aplica BOOLEAN NOT NULL DEFAULT false");
      await pool.query("ALTER TABLE edt_actividades ADD COLUMN IF NOT EXISTS carpeta TEXT");
      await pool.query("ALTER TABLE edt_actividades ALTER COLUMN etapa SET DEFAULT 1");
      await pool.query(
        "CREATE INDEX IF NOT EXISTS ix_edt_fase ON edt_actividades (fase_id, orden)",
      );
      await pool.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS ux_edt_actividad_clave
          ON edt_actividades (proyecto_id, plantilla_clave) WHERE plantilla_clave IS NOT NULL
      `);
      // Puente Gantt ↔ EDT: los hitos derivados de una actividad EDT cuelgan de su fase.
      await pool.query(
        "ALTER TABLE actividades ADD COLUMN IF NOT EXISTS fase_id UUID REFERENCES edt_fases(id) ON DELETE SET NULL",
      );
      await pool.query(
        "ALTER TABLE actividades ADD COLUMN IF NOT EXISTS edt_actividad_id UUID REFERENCES edt_actividades(id) ON DELETE CASCADE",
      );
      await pool.query(
        "CREATE INDEX IF NOT EXISTS ix_actividades_fase ON actividades (fase_id)",
      );
      await pool.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS ux_actividades_edt
          ON actividades (edt_actividad_id) WHERE edt_actividad_id IS NOT NULL
      `);
      await pool.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
             WHERE conrelid = 'edt_actividades'::regclass
               AND conname = 'edt_actividades_tipo_check'
          ) THEN
            ALTER TABLE edt_actividades ADD CONSTRAINT edt_actividades_tipo_check
              CHECK (tipo IN ('Actividad', 'Documento', 'Acta'));
          END IF;
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
             WHERE conrelid = 'edt_actividades'::regclass
               AND conname = 'edt_actividades_prioridad_check'
          ) THEN
            ALTER TABLE edt_actividades ADD CONSTRAINT edt_actividades_prioridad_check
              CHECK (prioridad IN ('Alta', 'Media', 'Baja'));
          END IF;
        END $$;
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS edt_requisitos (
          actividad_id UUID NOT NULL REFERENCES edt_actividades(id) ON DELETE CASCADE,
          requisito_id UUID NOT NULL REFERENCES edt_actividades(id) ON DELETE CASCADE,
          PRIMARY KEY (actividad_id, requisito_id),
          CHECK (actividad_id <> requisito_id)
        )
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS edt_actividad_formatos (
          actividad_id UUID NOT NULL REFERENCES edt_actividades(id) ON DELETE CASCADE,
          formato_id TEXT NOT NULL REFERENCES formatos(id) ON DELETE CASCADE,
          creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (actividad_id, formato_id)
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS ix_edt_formatos_formato ON edt_actividad_formatos (formato_id)",
      );
      await pool.query(`
        CREATE TABLE IF NOT EXISTS contactos_externos (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          nombre TEXT NOT NULL,
          email TEXT NOT NULL,
          organizacion TEXT NOT NULL DEFAULT '',
          activo BOOLEAN NOT NULL DEFAULT true,
          creado_por TEXT,
          creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
          actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await pool.query(
        "CREATE UNIQUE INDEX IF NOT EXISTS ux_contactos_externos_email ON contactos_externos (lower(email))",
      );
      await pool.query(
        "ALTER TABLE edt_actividades ADD COLUMN IF NOT EXISTS contacto_externo_id UUID REFERENCES contactos_externos(id) ON DELETE SET NULL",
      );
      await pool.query(
        "ALTER TABLE edt_actividades ADD COLUMN IF NOT EXISTS correo_enviado_en TIMESTAMPTZ",
      );
      await pool.query(
        "CREATE INDEX IF NOT EXISTS ix_edt_actividades_contacto ON edt_actividades (contacto_externo_id)",
      );
      await pool.query(`
        CREATE TABLE IF NOT EXISTS correos_entrantes (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          message_id TEXT NOT NULL UNIQUE,
          actividad_id UUID NOT NULL REFERENCES edt_actividades(id) ON DELETE CASCADE,
          remitente TEXT NOT NULL DEFAULT '',
          asunto TEXT NOT NULL DEFAULT '',
          recibido_en TIMESTAMPTZ,
          documentos INTEGER NOT NULL DEFAULT 0,
          creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS ix_correos_entrantes_actividad ON correos_entrantes (actividad_id)",
      );
      await pool.query(
        "ALTER TABLE documentos ADD COLUMN IF NOT EXISTS edt_actividad_id UUID REFERENCES edt_actividades(id) ON DELETE SET NULL",
      );
      await pool.query(
        "CREATE INDEX IF NOT EXISTS ix_documentos_edt ON documentos (edt_actividad_id)",
      );
      await pool.query(
        "ALTER TABLE documentos ADD COLUMN IF NOT EXISTS adjunto_tarea_id UUID REFERENCES adjuntos_tarea(id) ON DELETE CASCADE",
      );
      await pool.query(
        "CREATE UNIQUE INDEX IF NOT EXISTS ux_documentos_adjunto ON documentos (adjunto_tarea_id)",
      );

      await pool.query(
        "ALTER TABLE tableros ADD COLUMN IF NOT EXISTS proyecto_id TEXT REFERENCES proyectos(id) ON DELETE CASCADE",
      );
      await pool.query(
        "ALTER TABLE tableros ADD COLUMN IF NOT EXISTS fase_id UUID REFERENCES edt_fases(id) ON DELETE CASCADE",
      );
      await pool.query(
        "ALTER TABLE tableros ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'Manual'",
      );
      await pool.query(
        "CREATE INDEX IF NOT EXISTS ix_tableros_proyecto ON tableros (proyecto_id, fase_id)",
      );
      await pool.query(
        "ALTER TABLE tareas_personales ADD COLUMN IF NOT EXISTS proyecto_id TEXT REFERENCES proyectos(id) ON DELETE SET NULL",
      );
      await pool.query(
        "CREATE INDEX IF NOT EXISTS ix_tareas_personales_proyecto ON tareas_personales (proyecto_id)",
      );

      await pool.query(`
        CREATE TABLE IF NOT EXISTS proyecto_valores (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          proyecto_id TEXT NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
          valor_id TEXT REFERENCES valores_referencia(id) ON DELETE SET NULL,
          tabla_id TEXT REFERENCES valores_tablas(id) ON DELETE SET NULL,
          fila_indice INTEGER,
          nombre TEXT NOT NULL,
          categoria TEXT NOT NULL DEFAULT 'Otro'
            CHECK (categoria IN ('Material', 'Instrumento', 'Otro')),
          unidad TEXT NOT NULL DEFAULT '',
          cantidad NUMERIC(14, 3) NOT NULL DEFAULT 0 CHECK (cantidad >= 0),
          valor_unitario BIGINT NOT NULL DEFAULT 0 CHECK (valor_unitario >= 0),
          valor_total BIGINT GENERATED ALWAYS AS ((cantidad * valor_unitario)::bigint) STORED,
          tipo_proyecto TEXT NOT NULL DEFAULT '',
          origen TEXT NOT NULL DEFAULT 'Manual' CHECK (origen IN ('Manual', 'Tabla')),
          creado_por TEXT,
          creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
          actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS ix_proyecto_valores_proyecto ON proyecto_valores (proyecto_id, categoria)",
      );
      await pool.query(
        "CREATE INDEX IF NOT EXISTS ix_proyecto_valores_tipo ON proyecto_valores (tipo_proyecto)",
      );

      // Presupuesto contractual, recursos APU y contabilidad de obra.
      await pool.query(`
        CREATE TABLE IF NOT EXISTS proyecto_presupuesto_lineas (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          proyecto_id TEXT NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
          padre_id UUID REFERENCES proyecto_presupuesto_lineas(id) ON DELETE CASCADE,
          edt_actividad_id UUID REFERENCES edt_actividades(id) ON DELETE SET NULL,
          codigo TEXT NOT NULL DEFAULT '',
          codigo_edt TEXT NOT NULL DEFAULT '',
          descripcion TEXT NOT NULL,
          unidad TEXT NOT NULL DEFAULT '',
          cantidad NUMERIC(16, 4) NOT NULL DEFAULT 0 CHECK (cantidad >= 0),
          valor_unitario BIGINT NOT NULL DEFAULT 0 CHECK (valor_unitario >= 0),
          valor_total BIGINT GENERATED ALWAYS AS ((cantidad * valor_unitario)::bigint) STORED,
          clase TEXT NOT NULL DEFAULT 'Item'
            CHECK (clase IN ('Actividad EDT', 'Item', 'Indirecto', 'Otro')),
          categoria TEXT NOT NULL DEFAULT '',
          codigo_apu TEXT NOT NULL DEFAULT '',
          region_apu TEXT NOT NULL DEFAULT '',
          fuente TEXT NOT NULL DEFAULT 'Manual',
          posicion INTEGER NOT NULL DEFAULT 0,
          creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
          actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS ix_presupuesto_lineas_proyecto
          ON proyecto_presupuesto_lineas (proyecto_id, posicion, codigo)
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS ix_presupuesto_lineas_apu
          ON proyecto_presupuesto_lineas (region_apu, codigo_apu)
          WHERE codigo_apu <> ''
      `);
      await pool.query("ALTER TABLE proyecto_presupuesto_lineas ADD COLUMN IF NOT EXISTS edt_actividad_id UUID REFERENCES edt_actividades(id) ON DELETE SET NULL");
      await pool.query(`
        CREATE TABLE IF NOT EXISTS catalogo_apu (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          region TEXT NOT NULL,
          codigo TEXT NOT NULL,
          descripcion TEXT NOT NULL,
          unidad TEXT NOT NULL DEFAULT '',
          valor_unitario BIGINT NOT NULL DEFAULT 0 CHECK (valor_unitario >= 0),
          publicacion TEXT NOT NULL DEFAULT '',
          archivo_fuente TEXT NOT NULL DEFAULT '',
          hoja_fuente TEXT NOT NULL DEFAULT '',
          actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (region, codigo, publicacion)
        )
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS catalogo_apu_recursos (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          apu_id UUID NOT NULL REFERENCES catalogo_apu(id) ON DELETE CASCADE,
          tipo TEXT NOT NULL CHECK (tipo IN ('Equipo', 'Mano de obra', 'Material', 'Transporte')),
          codigo TEXT NOT NULL DEFAULT '',
          descripcion TEXT NOT NULL,
          unidad TEXT NOT NULL DEFAULT '',
          rendimiento NUMERIC(16, 6) NOT NULL DEFAULT 0 CHECK (rendimiento >= 0),
          valor_unitario BIGINT NOT NULL DEFAULT 0 CHECK (valor_unitario >= 0),
          valor_total BIGINT GENERATED ALWAYS AS ((rendimiento * valor_unitario)::bigint) STORED,
          categoria TEXT NOT NULL DEFAULT '',
          posicion INTEGER NOT NULL DEFAULT 0
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS ix_catalogo_apu_recursos ON catalogo_apu_recursos (apu_id, tipo, posicion)",
      );
      await pool.query(`
        CREATE TABLE IF NOT EXISTS proyecto_presupuesto_linea_apus (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          linea_id UUID NOT NULL REFERENCES proyecto_presupuesto_lineas(id) ON DELETE CASCADE,
          apu_id UUID REFERENCES catalogo_apu(id) ON DELETE SET NULL,
          secuencia SMALLINT NOT NULL CHECK (secuencia BETWEEN 1 AND 4),
          codigo TEXT NOT NULL,
          region TEXT NOT NULL,
          publicacion TEXT NOT NULL,
          descripcion TEXT NOT NULL,
          unidad TEXT NOT NULL DEFAULT '',
          valor_unitario BIGINT NOT NULL CHECK (valor_unitario >= 0),
          UNIQUE (linea_id, secuencia)
        )
      `);
      await pool.query("CREATE INDEX IF NOT EXISTS ix_presupuesto_linea_apus_linea ON proyecto_presupuesto_linea_apus (linea_id, secuencia)");
      await pool.query(`
        CREATE TABLE IF NOT EXISTS proyecto_presupuesto_recursos (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          linea_id UUID NOT NULL REFERENCES proyecto_presupuesto_lineas(id) ON DELETE CASCADE,
          componente_apu_id UUID REFERENCES proyecto_presupuesto_linea_apus(id) ON DELETE CASCADE,
          tipo TEXT NOT NULL CHECK (tipo IN ('Equipo', 'Mano de obra', 'Material', 'Transporte')),
          codigo TEXT NOT NULL DEFAULT '',
          descripcion TEXT NOT NULL,
          unidad TEXT NOT NULL DEFAULT '',
          rendimiento NUMERIC(16, 6) NOT NULL DEFAULT 0 CHECK (rendimiento >= 0),
          valor_unitario BIGINT NOT NULL DEFAULT 0 CHECK (valor_unitario >= 0),
          valor_total BIGINT GENERATED ALWAYS AS ((rendimiento * valor_unitario)::bigint) STORED,
          categoria TEXT NOT NULL DEFAULT '',
          creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await pool.query("ALTER TABLE proyecto_presupuesto_recursos ADD COLUMN IF NOT EXISTS componente_apu_id UUID REFERENCES proyecto_presupuesto_linea_apus(id) ON DELETE CASCADE");
      await pool.query(
        "CREATE INDEX IF NOT EXISTS ix_presupuesto_recursos_linea ON proyecto_presupuesto_recursos (linea_id, tipo)",
      );
      await pool.query(`
        CREATE TABLE IF NOT EXISTS proyecto_presupuesto_movimientos (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          proyecto_id TEXT NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
          fecha DATE NOT NULL,
          clasificacion TEXT NOT NULL DEFAULT '',
          tercero TEXT NOT NULL DEFAULT '',
          actividad TEXT NOT NULL DEFAULT '',
          descripcion TEXT NOT NULL,
          tipo TEXT NOT NULL CHECK (tipo IN ('Ingreso', 'Egreso')),
          valor BIGINT NOT NULL CHECK (valor >= 0),
          valor_firmado BIGINT GENERATED ALWAYS AS
            (CASE WHEN tipo = 'Ingreso' THEN valor ELSE -valor END) STORED,
          factura_electronica BOOLEAN NOT NULL DEFAULT false,
          codigo_factura TEXT NOT NULL DEFAULT '',
          observaciones TEXT NOT NULL DEFAULT '',
          ingresos BIGINT NOT NULL DEFAULT 0 CHECK (ingresos >= 0),
          egresos BIGINT NOT NULL DEFAULT 0 CHECK (egresos >= 0),
          deudas BIGINT NOT NULL DEFAULT 0 CHECK (deudas >= 0),
          es_prestamo BOOLEAN NOT NULL DEFAULT false,
          cargo TEXT NOT NULL DEFAULT '',
          periodo TEXT NOT NULL DEFAULT '',
          descripcion_laboral TEXT NOT NULL DEFAULT '',
          fecha_inicio DATE,
          fecha_fin DATE,
          pago_extra BIGINT NOT NULL DEFAULT 0 CHECK (pago_extra >= 0),
          linea_presupuesto_id UUID REFERENCES proyecto_presupuesto_lineas(id) ON DELETE SET NULL,
          creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await pool.query("ALTER TABLE proyecto_presupuesto_movimientos ADD COLUMN IF NOT EXISTS ingresos BIGINT NOT NULL DEFAULT 0 CHECK (ingresos >= 0)");
      await pool.query("ALTER TABLE proyecto_presupuesto_movimientos ADD COLUMN IF NOT EXISTS egresos BIGINT NOT NULL DEFAULT 0 CHECK (egresos >= 0)");
      await pool.query("ALTER TABLE proyecto_presupuesto_movimientos ADD COLUMN IF NOT EXISTS deudas BIGINT NOT NULL DEFAULT 0 CHECK (deudas >= 0)");
      await pool.query("ALTER TABLE proyecto_presupuesto_movimientos ADD COLUMN IF NOT EXISTS es_prestamo BOOLEAN NOT NULL DEFAULT false");
      await pool.query("ALTER TABLE proyecto_presupuesto_movimientos ADD COLUMN IF NOT EXISTS cargo TEXT NOT NULL DEFAULT ''");
      await pool.query("ALTER TABLE proyecto_presupuesto_movimientos ADD COLUMN IF NOT EXISTS periodo TEXT NOT NULL DEFAULT ''");
      await pool.query("ALTER TABLE proyecto_presupuesto_movimientos ADD COLUMN IF NOT EXISTS descripcion_laboral TEXT NOT NULL DEFAULT ''");
      await pool.query("ALTER TABLE proyecto_presupuesto_movimientos ADD COLUMN IF NOT EXISTS fecha_inicio DATE");
      await pool.query("ALTER TABLE proyecto_presupuesto_movimientos ADD COLUMN IF NOT EXISTS fecha_fin DATE");
      await pool.query("ALTER TABLE proyecto_presupuesto_movimientos ADD COLUMN IF NOT EXISTS pago_extra BIGINT NOT NULL DEFAULT 0 CHECK (pago_extra >= 0)");
      await pool.query("ALTER TABLE proyecto_presupuesto_movimientos ADD COLUMN IF NOT EXISTS linea_presupuesto_id UUID REFERENCES proyecto_presupuesto_lineas(id) ON DELETE SET NULL");
      await pool.query("CREATE INDEX IF NOT EXISTS ix_presupuesto_movimientos_linea ON proyecto_presupuesto_movimientos (linea_presupuesto_id)");
      await pool.query(
        "CREATE INDEX IF NOT EXISTS ix_presupuesto_movimientos_fecha ON proyecto_presupuesto_movimientos (proyecto_id, fecha)",
      );

      // Informes: el semanal es el registro base; mensual y trimestral son consolidaciones.
      await pool.query("ALTER TABLE informes ADD COLUMN IF NOT EXISTS periodo_inicio DATE");
      await pool.query("ALTER TABLE informes ADD COLUMN IF NOT EXISTS periodo_fin DATE");
      await pool.query(
        "ALTER TABLE informes ADD COLUMN IF NOT EXISTS contenido TEXT NOT NULL DEFAULT ''",
      );
      await pool.query(
        "ALTER TABLE informes ADD COLUMN IF NOT EXISTS consolidado BOOLEAN NOT NULL DEFAULT false",
      );
      await pool.query(
        `CREATE INDEX IF NOT EXISTS ix_informes_periodo
           ON informes (proyecto, tipo, periodo_inicio, periodo_fin)`,
      );

      await pool.query(`
        CREATE TABLE IF NOT EXISTS desembolsos (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          proyecto_id TEXT NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
          fecha DATE NOT NULL,
          concepto TEXT NOT NULL,
          valor BIGINT NOT NULL CHECK (valor >= 0),
          clase TEXT NOT NULL DEFAULT 'Desembolso'
            CHECK (clase IN ('Desembolso', 'Acta parcial')),
          numero_acta TEXT,
          creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS ix_desembolsos_proyecto ON desembolsos (proyecto_id, fecha)",
      );
      await pool.query(`
        CREATE TABLE IF NOT EXISTS proyecto_avance_cortes (
          id BIGSERIAL PRIMARY KEY,
          proyecto_id TEXT NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
          fecha_corte DATE NOT NULL,
          avance_real INTEGER NOT NULL CHECK (avance_real BETWEEN 0 AND 100),
          ejecucion_real INTEGER NOT NULL CHECK (ejecucion_real BETWEEN 0 AND 100),
          creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (proyecto_id, fecha_corte)
        )
      `);
      await pool.query(
        `CREATE INDEX IF NOT EXISTS ix_proyecto_avance_cortes
           ON proyecto_avance_cortes (proyecto_id, fecha_corte)`,
      );
      await pool.query(`
        CREATE TABLE IF NOT EXISTS carpeta_compartidos (
          id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          proyecto_id      TEXT NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
          carpeta          TEXT NOT NULL,
          etiqueta         TEXT NOT NULL DEFAULT '',
          token_hash       TEXT NOT NULL UNIQUE,
          token_ultimos    TEXT NOT NULL DEFAULT '',
          permite_subida   BOOLEAN NOT NULL DEFAULT true,
          expira_en        TIMESTAMPTZ,
          revocado_en      TIMESTAMPTZ,
          ultimo_acceso_en TIMESTAMPTZ,
          creado_por       TEXT NOT NULL,
          creado_en        TIMESTAMPTZ NOT NULL DEFAULT now(),
          actualizado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await pool.query(
        `CREATE INDEX IF NOT EXISTS ix_carpeta_compartidos_proyecto
           ON carpeta_compartidos (proyecto_id, carpeta)`,
      );
      await pool.query(
        `CREATE INDEX IF NOT EXISTS ix_carpeta_compartidos_hash
           ON carpeta_compartidos (token_hash)`,
      );
      await pool.query(`
        CREATE TABLE IF NOT EXISTS carpeta_compartidos_accesos (
          id            BIGSERIAL PRIMARY KEY,
          compartido_id UUID NOT NULL REFERENCES carpeta_compartidos(id) ON DELETE CASCADE,
          accion        TEXT NOT NULL CHECK (accion IN ('Acceso', 'Descarga', 'Subida')),
          detalle       TEXT NOT NULL DEFAULT '',
          ip            TEXT NOT NULL DEFAULT '',
          agente        TEXT NOT NULL DEFAULT '',
          creado_en     TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await pool.query(
        `CREATE INDEX IF NOT EXISTS ix_carpeta_compartidos_accesos
           ON carpeta_compartidos_accesos (compartido_id, creado_en DESC)`,
      );
      await pool.query(`
        CREATE TABLE IF NOT EXISTS personal_carpetas (
          id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          usuario_id UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
          raiz       TEXT NOT NULL CHECK (raiz IN ('proyectos', 'documentacion')),
          nombre     TEXT NOT NULL DEFAULT '',
          ruta       TEXT NOT NULL DEFAULT '',
          creado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await pool.query(
        `CREATE UNIQUE INDEX IF NOT EXISTS ux_personal_carpetas
           ON personal_carpetas (usuario_id, raiz, ruta)`,
      );
      await pool.query(`
        CREATE TABLE IF NOT EXISTS personal_archivos (
          id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          usuario_id     UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
          carpeta_id     UUID NOT NULL REFERENCES personal_carpetas(id) ON DELETE CASCADE,
          nombre         TEXT NOT NULL,
          archivo_nombre TEXT,
          archivo_ruta   TEXT NOT NULL,
          archivo_mime   TEXT,
          archivo_tamano BIGINT,
          creado_en      TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await pool.query(
        `CREATE INDEX IF NOT EXISTS ix_personal_archivos_carpeta
           ON personal_archivos (carpeta_id)`,
      );
      await pool.query(
        `CREATE INDEX IF NOT EXISTS ix_personal_archivos_usuario
           ON personal_archivos (usuario_id)`,
      );
      // Sin default al agregarla: así las filas existentes no quedan marcadas como "actualizadas" hoy.
      await pool.query("ALTER TABLE valores_referencia ADD COLUMN IF NOT EXISTS actualizado_en TIMESTAMPTZ");
      await pool.query(
        "UPDATE valores_referencia SET actualizado_en = creado_en WHERE actualizado_en IS NULL",
      );
      await pool.query(
        "ALTER TABLE valores_referencia ALTER COLUMN actualizado_en SET DEFAULT now(), ALTER COLUMN actualizado_en SET NOT NULL",
      );
      await pool.query(
        "ALTER TABLE formatos ADD COLUMN IF NOT EXISTS es_referencia BOOLEAN NOT NULL DEFAULT false",
      );
      await pool.query("ALTER TABLE indicadores ADD COLUMN IF NOT EXISTS origen TEXT NOT NULL DEFAULT 'EDT'");
      await pool.query("ALTER TABLE indicadores ALTER COLUMN origen SET DEFAULT 'EDT'");
      await pool.query("ALTER TABLE indicadores ADD COLUMN IF NOT EXISTS edt_fase_id UUID");
      await pool.query("CREATE INDEX IF NOT EXISTS ix_indicadores_fase ON indicadores (edt_fase_id)");
      await pool.query(`
        CREATE TABLE IF NOT EXISTS indicadores_actividades (
          indicador_id TEXT NOT NULL REFERENCES indicadores(id) ON DELETE CASCADE,
          actividad_id UUID NOT NULL REFERENCES edt_actividades(id) ON DELETE CASCADE,
          PRIMARY KEY (indicador_id, actividad_id)
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS ix_indicadores_actividades_actividad ON indicadores_actividades (actividad_id)",
      );
      await pool.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
             WHERE conrelid = 'indicadores'::regclass
               AND conname = 'indicadores_origen_check'
          ) THEN
            ALTER TABLE indicadores ADD CONSTRAINT indicadores_origen_check
              CHECK (origen IN ('Manual', 'EDT'));
          END IF;
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
             WHERE conrelid = 'indicadores'::regclass
               AND conname = 'indicadores_edt_fase_fk'
          ) THEN
            ALTER TABLE indicadores ADD CONSTRAINT indicadores_edt_fase_fk
              FOREIGN KEY (edt_fase_id) REFERENCES edt_fases(id) ON DELETE SET NULL;
          END IF;
        END $$;
      `);
      await pool.query(
        `INSERT INTO formatos (id, nombre, descripcion, campos, valor_id, creado_por, es_referencia)
         VALUES (
           'formato-referencia-sac-pi031',
           'SAC-PI031 · EDT interventoría y consultoría',
           'Formato de referencia v1.0 (23/06/2022) del proceso Gestión de la calidad. Registra actividades y subproductos de las tres etapas del EDT; cada registro conserva su histórico.',
           $1::jsonb,
           (SELECT id FROM valores_referencia WHERE archivo_nombre ILIKE '%SAC-PI031%' ORDER BY creado_en LIMIT 1),
           'Sistema',
           true
         )
         ON CONFLICT (id) DO NOTHING`,
        [
          JSON.stringify([
            "Proyecto",
            "Etapa",
            "No.",
            "Actividad",
            "Responsable",
            "Fecha de cumplimiento",
            "Estado de cumplimiento",
            "Subproducto de",
            "Observaciones",
          ]),
        ],
      );
    })().catch((error) => {
      preparacion = null;
      throw error;
    });
  }
  return preparacion;
}
