import { pool, type Db } from "../db.js";
import { HttpError } from "../http.js";
import { recalcularAvanceProyecto } from "../lib/avance.js";
import {
  asegurarFasesProyecto,
  crearTableroFase,
  crearTareaActividad,
  sembrarChecklist,
  sincronizarHitoDeActividad,
  sincronizarTareasDeActividad,
  type FaseEdt,
  type TipoContrato,
} from "../lib/edtFases.js";
import type {
  ActividadEdtFila,
  ContactoExternoEdt,
  EstadoEdt,
  PrioridadEdt,
  ProyectoEdt,
  TipoActividadEdt,
} from "./modelos.js";

type Consulta = Db | typeof pool;

const CAMPOS = `
  a.id, a.proyecto_id AS "proyectoId", a.fase_id AS "faseId", a.etapa,
  a.padre_id AS "padreId", a.actividad AS "nombre", a.descripcion,
  a.tipo, a.plantilla_clave AS "plantillaClave", a.prioridad,
  a.requiere_documento AS "requiereDocumento", a.no_aplica AS "noAplica", a.carpeta,
  a.responsable, a.responsable_id AS "responsableId",
  a.contacto_externo_id AS "contactoExternoId", a.correo_enviado_en AS "correoEnviadoEn",
  (SELECT json_build_object(
            'id', c.id, 'nombre', c.nombre, 'email', c.email, 'organizacion', c.organizacion
          )
     FROM contactos_externos c
    WHERE c.id = a.contacto_externo_id) AS "contactoExterno",
  a.fecha_cumplimiento AS "fechaCumplimiento", a.estado, a.orden,
  (SELECT COUNT(*)::int FROM documentos d WHERE d.edt_actividad_id = a.id) AS documentos,
  (SELECT COUNT(*)::int FROM tareas_tablero t WHERE t.edt_actividad_id = a.id) AS tareas
`;

const CAMPOS_REQUISITOS = `
  COALESCE((
    SELECT json_agg(json_build_object(
             'id', r.id,
             'nombre', r.actividad,
             'estado', r.estado,
             'tipo', r.tipo,
             'noAplica', r.no_aplica,
             'tieneDocumento', EXISTS(
               SELECT 1 FROM documentos d WHERE d.edt_actividad_id = r.id
             ),
             'requiereDocumento', r.requiere_documento
           ) ORDER BY r.orden)
      FROM edt_requisitos q
      JOIN edt_actividades r ON r.id = q.requisito_id
     WHERE q.actividad_id = a.id
  ), '[]'::json) AS requisitos
`;

const CAMPOS_FORMATOS = `
  COALESCE((
    SELECT json_agg(json_build_object('id', f.id, 'nombre', f.nombre) ORDER BY f.nombre)
      FROM edt_actividad_formatos ef
      JOIN formatos f ON f.id = ef.formato_id
     WHERE ef.actividad_id = a.id
  ), '[]'::json) AS formatos
`;

const CAMPOS_INDICADORES = `
  COALESCE((
    SELECT json_agg(json_build_object('id', i.id, 'nombre', i.nombre) ORDER BY i.nombre)
      FROM indicadores_actividades ia
      JOIN indicadores i ON i.id = ia.indicador_id
     WHERE ia.actividad_id = a.id
  ), '[]'::json) AS indicadores
`;

const SELECT_ACTIVIDAD = `SELECT ${CAMPOS}, ${CAMPOS_REQUISITOS}, ${CAMPOS_FORMATOS}, ${CAMPOS_INDICADORES}`;

export type NuevaFilaActividad = {
  proyectoId: string;
  faseId: string;
  etapa: number;
  nombre: string;
  descripcion: string;
  tipo: TipoActividadEdt;
  prioridad: PrioridadEdt;
  requiereDocumento: boolean;
  noAplica: boolean;
  carpeta: string | null;
  responsableNombre: string | null;
  responsableId: string | null;
  contactoExternoId: string | null;
  fechaCumplimiento: string | null;
  estado: EstadoEdt;
};

export type ActualizacionActividad = {
  id: string;
  faseId: string;
  etapa: number;
  padreId: string | null;
  nombre?: string;
  descripcion?: string;
  tipo?: TipoActividadEdt;
  prioridad?: PrioridadEdt;
  requiereDocumento?: boolean;
  carpeta?: string | null;
  responsable?: { nombre: string | null; id: string | null };
  fechaCumplimiento?: string | null;
  estado: EstadoEdt | null;
  noAplica: boolean;
  contactoExternoId?: string | null;
};

export type DocumentoCorreo = {
  nombre: string;
  carpeta: string | null;
  usuario: string;
  proyectoId: string;
  archivoNombre: string;
  archivoRuta: string;
  tamano: number;
  actividadId: string;
};

export class EdtRepositorio {
  constructor(private readonly db: Consulta = pool) {}

  async proyecto(id: string): Promise<ProyectoEdt> {
    const { rows } = await this.db.query<ProyectoEdt>(
      `SELECT id, nombre, lider_id AS "liderId", estructura,
              COALESCE(tipo_contrato, 'Interventoría') AS "tipoContrato"
         FROM proyectos WHERE id = $1`,
      [id],
    );
    if (!rows[0]) throw new HttpError(404, "Proyecto no encontrado");
    return rows[0];
  }

  async fase(id: string): Promise<FaseEdt> {
    const { rows } = await this.db.query<FaseEdt>(
      `SELECT id, proyecto_id AS "proyectoId", nombre, descripcion, clave, orden,
              es_principal AS "esPrincipal", depende_de_fase_id AS "dependeDeFaseId"
         FROM edt_fases WHERE id = $1`,
      [id],
    );
    if (!rows[0]) throw new HttpError(404, "Fase del EDT no encontrada");
    return rows[0];
  }

  async faseResumen(id: string): Promise<{ clave: string | null; orden: number; nombre: string } | null> {
    const { rows } = await this.db.query<{ clave: string | null; orden: number; nombre: string }>(
      "SELECT clave, orden, nombre FROM edt_fases WHERE id = $1",
      [id],
    );
    return rows[0] ?? null;
  }

  async actividad(id: string): Promise<ActividadEdtFila> {
    const { rows } = await this.db.query<ActividadEdtFila>(
      `${SELECT_ACTIVIDAD} FROM edt_actividades a WHERE a.id = $1`,
      [id],
    );
    if (!rows[0]) throw new HttpError(404, "Actividad del EDT no encontrada");
    return rows[0];
  }

  async contactoActivo(id: string): Promise<ContactoExternoEdt> {
    const { rows } = await this.db.query<ContactoExternoEdt>(
      "SELECT id, nombre, email, organizacion, activo FROM contactos_externos WHERE id = $1",
      [id],
    );
    if (!rows[0]) throw new HttpError(404, "Contacto externo no encontrado");
    if (!rows[0].activo) throw new HttpError(400, "El contacto externo está inactivo.");
    return rows[0];
  }

  async usuarioActivo(id: string): Promise<string | null> {
    const { rows } = await this.db.query<{ nombre: string }>(
      "SELECT nombre FROM usuarios WHERE id = $1 AND activo = true",
      [id],
    );
    return rows[0]?.nombre ?? null;
  }

  async asegurarFases(proyecto: ProyectoEdt): Promise<FaseEdt[]> {
    return asegurarFasesProyecto(this.db, proyecto.id, proyecto.tipoContrato);
  }

  async listarActividades(proyectoId: string): Promise<ActividadEdtFila[]> {
    const { rows } = await this.db.query<ActividadEdtFila>(
      `${SELECT_ACTIVIDAD}
         FROM edt_actividades a
        WHERE a.proyecto_id = $1
        ORDER BY a.etapa, a.orden, a.creado_en`,
      [proyectoId],
    );
    return rows;
  }

  async crearFase(proyectoId: string, nombre: string, descripcion: string, anteriorId: string | null): Promise<FaseEdt> {
    const { rows } = await this.db.query<FaseEdt>(
      `INSERT INTO edt_fases
         (proyecto_id, nombre, descripcion, orden, es_principal, depende_de_fase_id)
       VALUES ($1, $2, $3,
         COALESCE((SELECT MAX(orden) + 1 FROM edt_fases WHERE proyecto_id = $1), 1),
         false, $4)
       RETURNING id, proyecto_id AS "proyectoId", nombre, descripcion, clave, orden,
                 es_principal AS "esPrincipal", depende_de_fase_id AS "dependeDeFaseId"`,
      [proyectoId, nombre, descripcion, anteriorId],
    );
    return rows[0];
  }

  async actualizarFase(
    id: string,
    datos: { nombre?: string; descripcion?: string; dependeDeFaseId?: string | null },
  ): Promise<FaseEdt> {
    const { rows } = await this.db.query<FaseEdt>(
      `UPDATE edt_fases
          SET nombre = COALESCE($2, nombre),
              descripcion = COALESCE($3, descripcion),
              depende_de_fase_id = CASE WHEN $4 THEN $5 ELSE depende_de_fase_id END
        WHERE id = $1
        RETURNING id, proyecto_id AS "proyectoId", nombre, descripcion, clave, orden,
                  es_principal AS "esPrincipal", depende_de_fase_id AS "dependeDeFaseId"`,
      [
        id,
        datos.nombre ?? null,
        datos.descripcion ?? null,
        datos.dependeDeFaseId !== undefined,
        datos.dependeDeFaseId ?? null,
      ],
    );
    return rows[0];
  }

  async renombrarTableroDeFase(faseId: string, nombre: string): Promise<void> {
    await this.db.query("UPDATE tableros SET nombre = $2 WHERE fase_id = $1", [faseId, nombre]);
  }

  async eliminarFase(id: string): Promise<void> {
    await this.db.query("DELETE FROM edt_fases WHERE id = $1", [id]);
  }

  async crearTableroDeFase(proyecto: ProyectoEdt, fase: FaseEdt): Promise<string> {
    return crearTableroFase(this.db, proyecto, fase);
  }

  async crearActividad(fila: NuevaFilaActividad): Promise<string> {
    const { rows } = await this.db.query<{ id: string }>(
      `INSERT INTO edt_actividades
         (proyecto_id, fase_id, etapa, actividad, descripcion, tipo, prioridad,
          requiere_documento, no_aplica, carpeta, responsable, responsable_id, contacto_externo_id,
          fecha_cumplimiento, estado, orden)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::date, $15,
         COALESCE((SELECT MAX(orden) + 1 FROM edt_actividades WHERE fase_id = $2), 1))
       RETURNING id`,
      [
        fila.proyectoId,
        fila.faseId,
        fila.etapa,
        fila.nombre,
        fila.descripcion,
        fila.tipo,
        fila.prioridad,
        fila.requiereDocumento,
        fila.noAplica,
        fila.carpeta,
        fila.responsableNombre,
        fila.responsableId,
        fila.contactoExternoId,
        fila.fechaCumplimiento,
        fila.estado,
      ],
    );
    return rows[0].id;
  }

  async actualizarActividad(cambios: ActualizacionActividad): Promise<void> {
    await this.db.query(
      `UPDATE edt_actividades
          SET fase_id = $2,
              etapa = $3,
              padre_id = $4,
              actividad = COALESCE($5, actividad),
              descripcion = COALESCE($6, descripcion),
              tipo = COALESCE($7, tipo),
              prioridad = COALESCE($8, prioridad),
              requiere_documento = CASE WHEN $9 THEN $10 ELSE requiere_documento END,
              carpeta = CASE WHEN $11 THEN $12 ELSE carpeta END,
              responsable = CASE WHEN $13 THEN $14 ELSE responsable END,
              responsable_id = CASE WHEN $13 THEN $15 ELSE responsable_id END,
              contacto_externo_id = CASE WHEN $13 THEN $20::uuid ELSE contacto_externo_id END,
              fecha_cumplimiento = CASE WHEN $16 THEN $17::date ELSE fecha_cumplimiento END,
              estado = COALESCE($18, estado),
              no_aplica = $19
        WHERE id = $1`,
      [
        cambios.id,
        cambios.faseId,
        cambios.etapa,
        cambios.padreId,
        cambios.nombre,
        cambios.descripcion,
        cambios.tipo,
        cambios.prioridad,
        cambios.requiereDocumento !== undefined,
        cambios.requiereDocumento,
        cambios.carpeta !== undefined,
        cambios.carpeta ?? null,
        cambios.responsable !== undefined,
        cambios.responsable?.nombre ?? null,
        cambios.responsable?.id ?? null,
        cambios.fechaCumplimiento !== undefined,
        cambios.fechaCumplimiento ?? null,
        cambios.estado,
        cambios.noAplica,
        cambios.contactoExternoId ?? null,
      ],
    );
  }

  async guardarRequisitos(actividadId: string, proyectoId: string, requisitoIds: string[]): Promise<void> {
    const unicos = [...new Set(requisitoIds)].filter((id) => id !== actividadId);
    if (unicos.length) {
      const { rows } = await this.db.query<{ total: number }>(
        "SELECT COUNT(*)::int AS total FROM edt_actividades WHERE proyecto_id = $1 AND id = ANY($2::uuid[])",
        [proyectoId, unicos],
      );
      if (rows[0].total !== unicos.length) {
        throw new HttpError(400, "Alguno de los requisitos no pertenece al proyecto.");
      }
    }
    await this.db.query("DELETE FROM edt_requisitos WHERE actividad_id = $1", [actividadId]);
    for (const requisitoId of unicos) {
      await this.db.query(
        "INSERT INTO edt_requisitos (actividad_id, requisito_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [actividadId, requisitoId],
      );
    }
  }

  async guardarFormatos(actividadId: string, formatoIds: string[]): Promise<void> {
    const unicos = [...new Set(formatoIds)];
    if (unicos.length) {
      const { rows } = await this.db.query<{ id: string }>(
        "SELECT id FROM formatos WHERE id = ANY($1::text[]) AND activo = true",
        [unicos],
      );
      if (rows.length !== unicos.length) {
        throw new HttpError(400, "Alguno de los formatos no existe o está inactivo.");
      }
    }
    await this.db.query("DELETE FROM edt_actividad_formatos WHERE actividad_id = $1", [actividadId]);
    for (const formatoId of unicos) {
      await this.db.query(
        "INSERT INTO edt_actividad_formatos (actividad_id, formato_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [actividadId, formatoId],
      );
    }
  }

  async crearTareaDeActividad(proyecto: ProyectoEdt, fase: FaseEdt, actividad: ActividadEdtFila): Promise<void> {
    await crearTareaActividad(this.db, proyecto, fase, actividad);
  }

  async sincronizarTareas(actividadId: string): Promise<void> {
    await sincronizarTareasDeActividad(this.db, actividadId);
  }

  async sincronizarHito(actividadId: string): Promise<void> {
    await sincronizarHitoDeActividad(this.db, actividadId);
  }

  async eliminarTareasDeActividad(actividadId: string): Promise<void> {
    await this.db.query("DELETE FROM tareas_tablero WHERE edt_actividad_id = $1", [actividadId]);
  }

  async eliminarActividad(id: string): Promise<void> {
    await this.db.query("DELETE FROM edt_actividades WHERE id = $1", [id]);
  }

  async sembrarPlantilla(proyectoId: string, tipo: TipoContrato) {
    return sembrarChecklist(this.db, proyectoId, tipo);
  }

  async recalcularAvance(proyectoId: string): Promise<void> {
    await recalcularAvanceProyecto(this.db, proyectoId);
  }

  async subproductosPendientes(actividadId: string): Promise<string[]> {
    const { rows } = await this.db.query<{ nombre: string }>(
      `SELECT COALESCE(NULLIF(actividad, ''), 'Sin nombre') AS nombre
         FROM edt_actividades
        WHERE padre_id = $1 AND no_aplica = false AND estado <> 'Completado'
        ORDER BY orden`,
      [actividadId],
    );
    return rows.map((fila) => fila.nombre);
  }

  async padreCompletado(padreId: string): Promise<string | null> {
    const { rows } = await this.db.query<{ estado: string; nombre: string }>(
      `SELECT estado, COALESCE(NULLIF(actividad, ''), 'Sin nombre') AS nombre
         FROM edt_actividades WHERE id = $1`,
      [padreId],
    );
    return rows[0]?.estado === "Completado" ? rows[0].nombre : null;
  }

  async padreParaValidar(
    padreId: string,
    proyectoId: string,
  ): Promise<{ etapa: number; padreId: string | null } | null> {
    const { rows } = await this.db.query<{ etapa: number; padreId: string | null }>(
      `SELECT etapa, padre_id AS "padreId" FROM edt_actividades
        WHERE id = $1 AND proyecto_id = $2`,
      [padreId, proyectoId],
    );
    return rows[0] ?? null;
  }

  async tieneHijos(actividadId: string): Promise<boolean> {
    const { rows } = await this.db.query(
      "SELECT 1 FROM edt_actividades WHERE padre_id = $1 LIMIT 1",
      [actividadId],
    );
    return Boolean(rows[0]);
  }

  async totalDocumentos(actividadId: string): Promise<number> {
    const { rows } = await this.db.query<{ total: number }>(
      "SELECT COUNT(*)::int AS total FROM documentos WHERE edt_actividad_id = $1",
      [actividadId],
    );
    return rows[0]?.total ?? 0;
  }

  async proyectoParaCorreo(
    proyectoId: string,
  ): Promise<{ nombre: string; nombreCorto: string | null; numeroContrato: string | null } | null> {
    const { rows } = await this.db.query<{
      nombre: string;
      nombreCorto: string | null;
      numeroContrato: string | null;
    }>(
      `SELECT nombre, nombre_corto AS "nombreCorto", numero_contrato AS "numeroContrato"
         FROM proyectos WHERE id = $1`,
      [proyectoId],
    );
    return rows[0] ?? null;
  }

  async guardarDocumentoCorreo(documento: DocumentoCorreo): Promise<string | null> {
    const { rows } = await this.db.query<{ id: string }>(
      `INSERT INTO documentos
         (id, nombre, tipo, carpeta, version, fecha, usuario, estado, proyecto_id,
          archivo_nombre, archivo_ruta, archivo_mime, archivo_tamano, fecha_documento,
          edt_actividad_id)
       VALUES (gen_random_uuid(), $1, 'Comunicaciones', $2, 'v1.0',
               (now() AT TIME ZONE 'America/Bogota')::date, $3, 'Aprobado', $4,
               $5, $6, 'text/html', $7, (now() AT TIME ZONE 'America/Bogota')::date, $8)
       RETURNING id`,
      [
        documento.nombre,
        documento.carpeta,
        documento.usuario,
        documento.proyectoId,
        documento.archivoNombre,
        documento.archivoRuta,
        documento.tamano,
        documento.actividadId,
      ],
    );
    return rows[0]?.id ?? null;
  }

  async marcarCorreoEnviado(actividadId: string): Promise<string | null> {
    const { rows } = await this.db.query<{ correoEnviadoEn: string }>(
      `UPDATE edt_actividades
          SET correo_enviado_en = now(),
              estado = CASE WHEN estado = 'No realizado' THEN 'En ejecución' ELSE estado END
        WHERE id = $1
        RETURNING correo_enviado_en AS "correoEnviadoEn"`,
      [actividadId],
    );
    return rows[0]?.correoEnviadoEn ?? null;
  }
}
