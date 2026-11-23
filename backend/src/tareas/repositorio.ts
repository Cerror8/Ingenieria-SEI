import { pool, type Db } from "../db.js";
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
    const { rows } = await this.db.query(
      `INSERT INTO adjuntos_tarea (tarea_id, usuario_id, nombre, ruta, mime, tamano)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, nombre, mime, tamano, creado_en AS "creadoEn"`,
      [fila.tareaId, fila.usuarioId, fila.nombre, fila.ruta, fila.mime, fila.tamano],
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
}
