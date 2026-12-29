import { pool, type Db } from "../db.js";
import { registrarDocumentosDeAdjuntos } from "../lib/adjuntosEdt.js";
import type {
  AdjuntoArchivo,
  AdjuntoFila,
  AdjuntoNuevo,
  ComentarioAutor,
  ComentarioFila,
  TareaRef,
} from "./modelos.js";

type Consulta = Db | typeof pool;

export class TareasRepositorio {
  constructor(private readonly db: Consulta = pool) {}

  async tarea(tableroId: string, tareaId: string): Promise<TareaRef | null> {
    const { rows } = await this.db.query<TareaRef>(
      "SELECT id, titulo FROM tareas_tablero WHERE id = $1 AND tablero_id = $2",
      [tareaId, tableroId],
    );
    return rows[0] ?? null;
  }

  async listarComentarios(tareaId: string): Promise<ComentarioFila[]> {
    const { rows } = await this.db.query<ComentarioFila>(
      `SELECT c.id, c.contenido, c.autor, c.usuario_id AS "usuarioId",
              u.foto_url AS "autorFoto", c.creado_en AS "creadoEn"
         FROM comentarios_tarea c
         LEFT JOIN usuarios u ON u.id = c.usuario_id
        WHERE c.tarea_id = $1
        ORDER BY c.creado_en`,
      [tareaId],
    );
    return rows;
  }

  async crearComentario(tareaId: string, usuarioId: string, autor: string, contenido: string): Promise<ComentarioFila> {
    const { rows } = await this.db.query<ComentarioFila>(
      `WITH nuevo AS (
         INSERT INTO comentarios_tarea (tarea_id, usuario_id, autor, contenido)
         VALUES ($1, $2, $3, $4)
         RETURNING *
       )
       SELECT n.id, n.contenido, n.autor, n.usuario_id AS "usuarioId",
              u.foto_url AS "autorFoto", n.creado_en AS "creadoEn"
         FROM nuevo n
         LEFT JOIN usuarios u ON u.id = n.usuario_id`,
      [tareaId, usuarioId, autor, contenido],
    );
    return rows[0];
  }

  async comentario(comentarioId: string, tareaId: string): Promise<ComentarioAutor | null> {
    const { rows } = await this.db.query<ComentarioAutor>(
      `SELECT usuario_id AS "usuarioId" FROM comentarios_tarea
        WHERE id = $1 AND tarea_id = $2`,
      [comentarioId, tareaId],
    );
    return rows[0] ?? null;
  }

  async eliminarComentario(comentarioId: string): Promise<void> {
    await this.db.query("DELETE FROM comentarios_tarea WHERE id = $1", [comentarioId]);
  }

  async listarAdjuntos(tareaId: string): Promise<AdjuntoFila[]> {
    const { rows } = await this.db.query<AdjuntoFila>(
      `SELECT a.id, a.nombre, a.mime, a.tamano, a.usuario_id AS "usuarioId",
              COALESCE(u.nombre, 'Usuario eliminado') AS "subidoPor",
              u.foto_url AS "autorFoto", a.creado_en AS "creadoEn"
         FROM adjuntos_tarea a
         LEFT JOIN usuarios u ON u.id = a.usuario_id
        WHERE a.tarea_id = $1
        ORDER BY a.creado_en DESC`,
      [tareaId],
    );
    return rows;
  }

  async crearAdjunto(fila: AdjuntoNuevo): Promise<Omit<AdjuntoFila, "usuarioId" | "subidoPor" | "autorFoto">> {
    // Si la tarea pertenece a una actividad EDT, el adjunto nace también como
    // documento espejo de esa actividad en la misma sentencia (atómico).
    const { rows } = await this.db.query(
      `WITH nuevo AS (
         INSERT INTO adjuntos_tarea (tarea_id, usuario_id, nombre, ruta, mime, tamano, fecha_documento)
         VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7::date, (now() AT TIME ZONE 'America/Bogota')::date))
         RETURNING id, nombre, ruta, mime, tamano, creado_en, fecha_documento
       ), evidencia AS (
         INSERT INTO documentos
           (id, nombre, tipo, carpeta, version, fecha, usuario, estado, proyecto_id,
            archivo_nombre, archivo_ruta, archivo_mime, archivo_tamano, fecha_documento,
            edt_actividad_id, adjunto_tarea_id)
         SELECT gen_random_uuid()::text, n.nombre, 'Evidencias', NULL, 'v1.0',
                (now() AT TIME ZONE 'America/Bogota')::date,
                COALESCE(u.nombre, 'Sistema'), 'En revisión', t.proyecto_id,
                n.nombre,
                CASE WHEN n.ruta LIKE 'blob:%' THEN n.ruta ELSE 'tareas/' || n.ruta END,
                n.mime, n.tamano, n.fecha_documento,
                t.edt_actividad_id, n.id
           FROM nuevo n
           JOIN tareas_tablero t ON t.id = $1
           LEFT JOIN usuarios u ON u.id = $2
          WHERE t.edt_actividad_id IS NOT NULL AND t.proyecto_id IS NOT NULL
       )
       SELECT id, nombre, mime, tamano, creado_en AS "creadoEn" FROM nuevo`,
      [fila.tareaId, fila.usuarioId, fila.nombre, fila.ruta, fila.mime, fila.tamano, fila.fechaDocumento],
    );
    return rows[0];
  }

  async adjunto(adjuntoId: string, tareaId: string): Promise<AdjuntoArchivo | null> {
    const { rows } = await this.db.query<AdjuntoArchivo>(
      `SELECT usuario_id AS "usuarioId", ruta, nombre, mime FROM adjuntos_tarea
        WHERE id = $1 AND tarea_id = $2`,
      [adjuntoId, tareaId],
    );
    return rows[0] ?? null;
  }

  async eliminarAdjunto(adjuntoId: string): Promise<void> {
    await this.db.query("DELETE FROM adjuntos_tarea WHERE id = $1", [adjuntoId]);
  }

  async sincronizarDocumentosAdjuntos(tareaId: string): Promise<void> {
    await registrarDocumentosDeAdjuntos(this.db, tareaId);
  }
}
