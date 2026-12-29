import { pool, type Db } from "../db.js";
import {
  CAMPOS_DOCUMENTO,
  ORDEN_DOCUMENTOS,
  type DocumentoActual,
  type DocumentoExistente,
  type DocumentoParaZip,
  type ProyectoDocumental,
} from "./modelos.js";

type Consulta = Db | typeof pool;

export type FiltrosDocumento = {
  proyectoId: string | null;
  tipo: string | null;
  edtActividadId: string | null;
};

export type FilaDocumentoNuevo = {
  id: string;
  nombre: string;
  tipo: string;
  carpeta: string | null;
  version: string;
  usuario: string;
  estado: string;
  proyectoId: string;
  archivoNombre: string;
  clave: string;
  mime: string | null;
  tamano: number;
  fechaDocumento: string;
  numeroDocumento: string | null;
  edtActividadId: string | null;
};

export type FilaDocumentoActualizado = {
  id: string;
  proyectoId: string;
  nombre: string | null;
  tipo: string | null;
  tieneCarpeta: boolean;
  carpeta: string | null;
  estado: string | null;
  version: string;
  usuario: string;
  archivoNombre: string | null;
  claveNueva: string | null;
  reemplazaArchivo: boolean;
  mime: string | null;
  tamano: number | null;
  tieneFechaDocumento: boolean;
  fechaDocumento: string | null;
  tieneNumeroDocumento: boolean;
  numeroDocumento: string | null;
  tieneEdtActividad: boolean;
  edtActividadId: string | null;
};

export type FilaPaqueteActualizacion = {
  id: string;
  proyectoId: string;
  tipo: string;
  carpeta: string | null;
  version: string;
  estado: string;
  usuario: string;
  reutilizaArchivo: boolean;
  archivoNombre: string;
  clave: string;
  mime: string | null;
  tamano: number;
  fechaDocumento: string | null;
  numeroDocumento: string | null;
};

export type FilaPaqueteNueva = {
  id: string;
  proyectoId: string;
  nombre: string;
  tipo: string;
  carpeta: string | null;
  version: string;
  estado: string;
  usuario: string;
  archivoNombre: string;
  clave: string;
  mime: string | null;
  tamano: number;
  fechaDocumento: string | null;
  numeroDocumento: string | null;
};

export type ArchivoDocumento = {
  ruta: string | null;
  nombre: string;
  mime: string | null;
  proyectoId: string | null;
};

export class DocumentosRepositorio {
  constructor(private readonly db: Consulta = pool) {}

  async listar(filtros: FiltrosDocumento) {
    const condiciones: string[] = [];
    const valores: string[] = [];
    if (filtros.proyectoId) {
      valores.push(filtros.proyectoId);
      condiciones.push(`proyecto_id = $${valores.length}`);
    }
    if (filtros.tipo) {
      valores.push(filtros.tipo);
      condiciones.push(`tipo = $${valores.length}`);
    }
    if (filtros.edtActividadId) {
      valores.push(filtros.edtActividadId);
      condiciones.push(`edt_actividad_id = $${valores.length}`);
    }

    const donde = condiciones.length ? `WHERE ${condiciones.join(" AND ")}` : "";
    const { rows } = await this.db.query(
      `SELECT ${CAMPOS_DOCUMENTO} FROM documentos ${donde} ORDER BY ${ORDEN_DOCUMENTOS}`,
      valores,
    );
    return rows;
  }

  async proyecto(proyectoId: string): Promise<ProyectoDocumental | null> {
    const { rows } = await this.db.query<ProyectoDocumental>(
      "SELECT nombre, estructura FROM proyectos WHERE id = $1",
      [proyectoId],
    );
    return rows[0] ?? null;
  }

  async actividadValida(proyectoId: string, actividadId: string | null | undefined) {
    if (!actividadId) return null;
    const { rows } = await this.db.query<{ id: string }>(
      "SELECT id FROM edt_actividades WHERE id = $1 AND proyecto_id = $2",
      [actividadId, proyectoId],
    );
    return rows[0]?.id ?? null;
  }

  async crear(fila: FilaDocumentoNuevo) {
    const { rows } = await this.db.query(
      `INSERT INTO documentos
         (id, nombre, tipo, carpeta, version, fecha, usuario, estado, proyecto_id,
          archivo_nombre, archivo_ruta, archivo_mime, archivo_tamano, fecha_documento,
          numero_documento, edt_actividad_id)
       VALUES ($1, $2, $3, $4, $5, (now() AT TIME ZONE 'America/Bogota')::date,
               $6,
               CASE WHEN $7 = 'En revisión'
                         AND EXISTS (
                           SELECT 1 FROM edt_actividades a
                            WHERE a.id = $15 AND a.estado = 'Completado'
                         )
                    THEN 'Aprobado' ELSE $7 END,
               $8, $9, $10, $11, $12, $13, $14, $15)
       RETURNING ${CAMPOS_DOCUMENTO}`,
      [
        fila.id,
        fila.nombre,
        fila.tipo,
        fila.carpeta,
        fila.version,
        fila.usuario,
        fila.estado,
        fila.proyectoId,
        fila.archivoNombre,
        fila.clave,
        fila.mime,
        fila.tamano,
        fila.fechaDocumento,
        fila.numeroDocumento,
        fila.edtActividadId,
      ],
    );
    return rows[0];
  }

  async obtener(id: string): Promise<DocumentoActual | null> {
    const { rows } = await this.db.query<DocumentoActual>(
      `SELECT id, proyecto_id AS "proyectoId", version, nombre, archivo_ruta AS ruta,
              adjunto_tarea_id AS "adjuntoTareaId"
         FROM documentos WHERE id = $1`,
      [id],
    );
    return rows[0] ?? null;
  }

  async actualizar(fila: FilaDocumentoActualizado) {
    const { rows } = await this.db.query(
      `UPDATE documentos
          SET nombre = COALESCE($2, nombre),
              tipo = COALESCE($3, tipo),
              carpeta = CASE WHEN $4 THEN $5 ELSE carpeta END,
              estado = COALESCE($6, estado),
              version = $7,
              usuario = $8,
              archivo_nombre = COALESCE($9, archivo_nombre),
              archivo_ruta = COALESCE($10, archivo_ruta),
              archivo_mime = COALESCE($11, archivo_mime),
              archivo_tamano = COALESCE($12, archivo_tamano),
              fecha_documento = CASE WHEN $14 THEN $15::date ELSE fecha_documento END,
              numero_documento = CASE WHEN $16 THEN $17::text ELSE numero_documento END,
              edt_actividad_id = CASE WHEN $18 THEN $19::uuid ELSE edt_actividad_id END,
              adjunto_tarea_id = CASE WHEN $20 THEN NULL ELSE adjunto_tarea_id END
        WHERE id = $1 AND proyecto_id = $13
        RETURNING ${CAMPOS_DOCUMENTO}`,
      [
        fila.id,
        fila.nombre,
        fila.tipo,
        fila.tieneCarpeta,
        fila.carpeta,
        fila.estado,
        fila.version,
        fila.usuario,
        fila.archivoNombre,
        fila.claveNueva,
        fila.mime,
        fila.tamano,
        fila.proyectoId,
        fila.tieneFechaDocumento,
        fila.fechaDocumento,
        fila.tieneNumeroDocumento,
        fila.numeroDocumento,
        fila.tieneEdtActividad,
        fila.edtActividadId,
        fila.reemplazaArchivo,
      ],
    );
    return rows[0];
  }

  async listarParaZip(proyectoId: string): Promise<DocumentoParaZip[]> {
    const { rows } = await this.db.query<DocumentoParaZip>(
      `SELECT id, nombre, tipo, carpeta, version, to_char(fecha, 'YYYY-MM-DD') AS fecha,
              fecha_documento AS "fechaDocumento", numero_documento AS "numeroDocumento",
              usuario, estado, archivo_nombre AS "archivoNombre", archivo_ruta AS ruta
         FROM documentos WHERE proyecto_id = $1 ORDER BY ${ORDEN_DOCUMENTOS}`,
      [proyectoId],
    );
    return rows;
  }

  async existentes(proyectoId: string): Promise<DocumentoExistente[]> {
    const { rows } = await this.db.query<DocumentoExistente>(
      `SELECT id, nombre, tipo, carpeta, version, estado,
              fecha_documento AS "fechaDocumento", numero_documento AS "numeroDocumento",
              archivo_nombre AS "archivoNombre", archivo_ruta AS ruta
         FROM documentos WHERE proyecto_id = $1`,
      [proyectoId],
    );
    return rows;
  }

  async archivo(id: string): Promise<ArchivoDocumento | null> {
    const { rows } = await this.db.query<ArchivoDocumento>(
      `SELECT archivo_ruta AS ruta, archivo_nombre AS nombre, archivo_mime AS mime,
              proyecto_id AS "proyectoId"
         FROM documentos WHERE id = $1`,
      [id],
    );
    return rows[0] ?? null;
  }

  async actualizarDesdePaquete(db: Db, fila: FilaPaqueteActualizacion) {
    await db.query(
      `UPDATE documentos
          SET tipo = $2, carpeta = COALESCE($3, carpeta), version = $4, estado = $5,
              fecha = CASE WHEN $12 THEN (now() AT TIME ZONE 'America/Bogota')::date ELSE fecha END,
              usuario = $6, archivo_nombre = COALESCE($7, archivo_nombre),
              archivo_ruta = COALESCE($8, archivo_ruta), archivo_mime = COALESCE($9, archivo_mime),
              archivo_tamano = COALESCE($10, archivo_tamano),
              fecha_documento = COALESCE($13::date, fecha_documento),
              numero_documento = COALESCE($14::text, numero_documento)
        WHERE id = $1 AND proyecto_id = $11`,
      [
        fila.id,
        fila.tipo,
        fila.carpeta,
        fila.version,
        fila.estado,
        fila.usuario,
        fila.reutilizaArchivo ? null : fila.archivoNombre,
        fila.reutilizaArchivo ? null : fila.clave,
        fila.reutilizaArchivo ? null : fila.mime,
        fila.reutilizaArchivo ? null : fila.tamano,
        fila.proyectoId,
        !fila.reutilizaArchivo,
        fila.fechaDocumento,
        fila.numeroDocumento,
      ],
    );
  }

  async insertarDesdePaquete(db: Db, fila: FilaPaqueteNueva) {
    await db.query(
      `INSERT INTO documentos
         (id, nombre, tipo, carpeta, version, fecha, usuario, estado, proyecto_id,
          archivo_nombre, archivo_ruta, archivo_mime, archivo_tamano,
          fecha_documento, numero_documento)
       VALUES ($1, $2, $3, $4, $5, (now() AT TIME ZONE 'America/Bogota')::date,
          $6, $7, $8, $9, $10, $11, $12, $13::date, $14::text)`,
      [
        fila.id,
        fila.nombre,
        fila.tipo,
        fila.carpeta,
        fila.version,
        fila.usuario,
        fila.estado,
        fila.proyectoId,
        fila.archivoNombre,
        fila.clave,
        fila.mime,
        fila.tamano,
        fila.fechaDocumento,
        fila.numeroDocumento,
      ],
    );
  }
}
