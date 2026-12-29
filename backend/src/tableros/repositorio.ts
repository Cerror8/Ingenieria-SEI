import { pool, type Db } from "../db.js";
import { aprobarDocumentosDeTarea, registrarDocumentosDeAdjuntos } from "../lib/adjuntosEdt.js";
import { bloqueoParaCompletar, sincronizarEdtDesdeTareas } from "../lib/avance.js";
import {
  CAMPOS_TABLERO,
  CAMPOS_TAREA,
  JOINS_TABLERO,
  JOINS_TAREA,
  type TableroResumen,
  type Tarea,
} from "./modelos.js";
import { NOMBRE_TABLERO_LIBRE } from "./modelos.js";

type Consulta = Db | typeof pool;

export type FilaTareaNueva = {
  tableroId: string;
  proyectoId: string | null;
  titulo: string;
  descripcion: string;
  responsable: string;
  responsableId: string | null;
  edtActividadId: string | null;
  creadoPor: string;
  prioridad: string;
  fechaLimite: string | null;
  etiqueta: string;
};

export type FilaTareaActualizada = {
  tareaId: string;
  tableroId: string;
  titulo: string | null;
  descripcion: string | null;
  cambiaResponsable: boolean;
  responsable: string | null;
  responsableId: string | null;
  prioridad: string | null;
  cambiaFechaLimite: boolean;
  fechaLimite: string | null;
  etiqueta: string | null;
  vuelveAPorHacer: boolean;
  cambiaEdt: boolean;
  edtActividadId: string | null;
};

export class TablerosRepositorio {
  constructor(private readonly db: Consulta = pool) {}

  async listarTableros(): Promise<TableroResumen[]> {
    const { rows } = await this.db.query<TableroResumen>(
      `SELECT ${CAMPOS_TABLERO}
         FROM tableros t
         ${JOINS_TABLERO}
        GROUP BY t.id, p.nombre, f.nombre, f.orden
        ORDER BY p.nombre NULLS FIRST, f.orden NULLS FIRST, t.creado_en`,
    );
    return rows;
  }

  async listarGeneral(proyectoId: string | null, faseId: string | null) {
    const filtros: string[] = [];
    const valores: string[] = [];
    if (proyectoId === "libres") {
      filtros.push("t.proyecto_id IS NULL");
    } else if (proyectoId) {
      valores.push(proyectoId);
      filtros.push(`t.proyecto_id = $${valores.length}`);
    }
    if (faseId) {
      valores.push(faseId);
      filtros.push(`b.fase_id = $${valores.length}`);
    }
    const donde = filtros.length ? `WHERE ${filtros.join(" AND ")}` : "";

    const { rows: tareas } = await this.db.query<Tarea>(
      `SELECT ${CAMPOS_TAREA}
         FROM tareas_tablero t
         ${JOINS_TAREA}
         ${donde}
        ORDER BY p.nombre NULLS LAST, ef.orden NULLS LAST,
                 array_position(ARRAY['por-hacer','en-curso','en-revision','completado']::text[], t.columna),
                 t.orden, t.creado_en`,
      valores,
    );

    // Todos los proyectos con su avance y cuántas tareas tienen en cada columna (para "Por hacer").
    const { rows: proyectos } = await this.db.query<{
      id: string; nombre: string; avance: number; estado: string;
      porHacer: number; enCurso: number; enRevision: number; completadas: number; total: number;
    }>(
      `SELECT p.id, p.nombre, COALESCE(p.avance, 0)::int AS avance, p.estado,
              COUNT(t.id) FILTER (WHERE t.columna = 'por-hacer')::int AS "porHacer",
              COUNT(t.id) FILTER (WHERE t.columna = 'en-curso')::int AS "enCurso",
              COUNT(t.id) FILTER (WHERE t.columna = 'en-revision')::int AS "enRevision",
              COUNT(t.id) FILTER (WHERE t.columna = 'completado')::int AS completadas,
              COUNT(t.id)::int AS total
         FROM proyectos p
         LEFT JOIN tareas_tablero t ON t.proyecto_id = p.id
        GROUP BY p.id
        ORDER BY p.nombre`,
    );

    return { tareas, proyectos };
  }

  /** Tablero sin proyecto donde viven las tareas libres; se crea la primera vez que se necesita. */
  async tableroLibre(creadoPor: string): Promise<string> {
    const { rows } = await this.db.query<{ id: string }>(
      "SELECT id FROM tableros WHERE proyecto_id IS NULL AND tipo = 'Manual' AND nombre = $1 ORDER BY creado_en LIMIT 1",
      [NOMBRE_TABLERO_LIBRE],
    );
    if (rows[0]) return rows[0].id;
    const creado = await this.crearTablero({ nombre: NOMBRE_TABLERO_LIBRE, descripcion: "Tareas generales sin un proyecto específico", creadoPor });
    return creado.id;
  }

  async crearTablero(datos: { nombre: string; descripcion: string; creadoPor: string }) {
    const { rows } = await this.db.query<{ id: string; nombre: string; descripcion: string }>(
      `INSERT INTO tableros (nombre, descripcion, creado_por)
       VALUES ($1, $2, $3)
       RETURNING id, nombre, descripcion`,
      [datos.nombre, datos.descripcion, datos.creadoPor],
    );
    return rows[0];
  }

  async obtenerTablero(id: string): Promise<TableroResumen | null> {
    const { rows } = await this.db.query<TableroResumen>(
      `SELECT t.id, t.nombre, t.descripcion,
              t.proyecto_id AS "proyectoId", p.nombre AS "proyectoNombre",
              t.fase_id AS "faseId", f.nombre AS "faseNombre", f.orden AS "faseOrden",
              t.tipo,
              t.creado_por AS "creadoPor", u.nombre AS "creadoPorNombre"
         FROM tableros t
         LEFT JOIN proyectos p ON p.id = t.proyecto_id
         LEFT JOIN edt_fases f ON f.id = t.fase_id
         LEFT JOIN usuarios u ON u.id = t.creado_por
        WHERE t.id = $1`,
      [id],
    );
    return rows[0] ?? null;
  }

  async listarTareas(tableroId: string): Promise<Tarea[]> {
    const { rows } = await this.db.query<Tarea>(
      `SELECT ${CAMPOS_TAREA}
         FROM tareas_tablero t
         ${JOINS_TAREA}
        WHERE t.tablero_id = $1
        ORDER BY array_position(ARRAY['por-hacer','en-curso','en-revision','completado']::text[], t.columna),
                 t.orden, t.creado_en`,
      [tableroId],
    );
    return rows;
  }

  async cargarTarea(tableroId: string, tareaId: string): Promise<Tarea | null> {
    const { rows } = await this.db.query<Tarea>(
      `SELECT ${CAMPOS_TAREA}
         FROM tareas_tablero t
         ${JOINS_TAREA}
        WHERE t.id = $1 AND t.tablero_id = $2`,
      [tareaId, tableroId],
    );
    return rows[0] ?? null;
  }

  async proyectoDeTablero(tableroId: string): Promise<{ proyectoId: string | null } | null> {
    const { rows } = await this.db.query<{ proyectoId: string | null }>(
      `SELECT proyecto_id AS "proyectoId" FROM tableros WHERE id = $1`,
      [tableroId],
    );
    return rows[0] ?? null;
  }

  async proyecto(id: string): Promise<{ id: string; nombre: string } | null> {
    const { rows } = await this.db.query<{ id: string; nombre: string }>(
      "SELECT id, nombre FROM proyectos WHERE id = $1",
      [id],
    );
    return rows[0] ?? null;
  }

  async usuarioActivo(id: string): Promise<string | null> {
    const { rows } = await this.db.query<{ nombre: string }>(
      "SELECT nombre FROM usuarios WHERE id = $1 AND activo = true",
      [id],
    );
    return rows[0]?.nombre ?? null;
  }

  async edtActividadDelProyecto(actividadId: string, proyectoId: string): Promise<string | null> {
    const { rows } = await this.db.query<{ id: string }>(
      "SELECT id FROM edt_actividades WHERE id = $1 AND proyecto_id = $2",
      [actividadId, proyectoId],
    );
    return rows[0]?.id ?? null;
  }

  async crearTarea(fila: FilaTareaNueva): Promise<string> {
    const { rows } = await this.db.query<{ id: string }>(
      `INSERT INTO tareas_tablero
         (tablero_id, proyecto_id, titulo, descripcion, columna, responsable, responsable_id,
          edt_actividad_id, creado_por, prioridad, fecha_limite, etiqueta, orden)
       VALUES ($1, $2, $3, $4, 'por-hacer', $5, $6, $7, $8, $9, $10, $11,
               COALESCE((SELECT MAX(orden) + 1 FROM tareas_tablero WHERE tablero_id = $1 AND columna = 'por-hacer'), 1))
       RETURNING id`,
      [
        fila.tableroId,
        fila.proyectoId,
        fila.titulo,
        fila.descripcion,
        fila.responsable,
        fila.responsableId,
        fila.edtActividadId,
        fila.creadoPor,
        fila.prioridad,
        fila.fechaLimite,
        fila.etiqueta,
      ],
    );
    return rows[0].id;
  }

  async actualizarTarea(fila: FilaTareaActualizada): Promise<void> {
    await this.db.query(
      `UPDATE tareas_tablero
          SET titulo = COALESCE($3, titulo),
              descripcion = COALESCE($4, descripcion),
              responsable = CASE WHEN $5 THEN $6 ELSE responsable END,
              responsable_id = CASE WHEN $5 THEN $7 ELSE responsable_id END,
              prioridad = COALESCE($8, prioridad),
              fecha_limite = CASE WHEN $9 THEN $10 ELSE fecha_limite END,
              etiqueta = COALESCE($11, etiqueta),
              columna = CASE WHEN $12 THEN 'por-hacer' ELSE columna END,
              edt_actividad_id = CASE WHEN $13 THEN $14 ELSE edt_actividad_id END,
              ultima_devolucion_en = CASE WHEN $5 THEN now() ELSE ultima_devolucion_en END
        WHERE id = $1 AND tablero_id = $2`,
      [
        fila.tareaId,
        fila.tableroId,
        fila.titulo,
        fila.descripcion,
        fila.cambiaResponsable,
        fila.responsable,
        fila.responsableId,
        fila.prioridad,
        fila.cambiaFechaLimite,
        fila.fechaLimite,
        fila.etiqueta,
        fila.vuelveAPorHacer,
        fila.cambiaEdt,
        fila.edtActividadId,
      ],
    );
  }

  async moverColumna(tableroId: string, tareaId: string, columna: string): Promise<void> {
    await this.db.query(
      "UPDATE tareas_tablero SET columna = $3 WHERE id = $1 AND tablero_id = $2",
      [tareaId, tableroId, columna],
    );
  }

  async aprobarTarea(tableroId: string, tareaId: string): Promise<void> {
    await this.db.query(
      `UPDATE tareas_tablero
          SET columna = 'completado', completado_en = now()
        WHERE id = $1 AND tablero_id = $2`,
      [tareaId, tableroId],
    );
  }

  async devolverTareaEnTx(db: Db, tableroId: string, tareaId: string): Promise<void> {
    await db.query(
      "UPDATE tareas_tablero SET columna = 'en-curso', ultima_devolucion_en = now() WHERE id = $1 AND tablero_id = $2",
      [tareaId, tableroId],
    );
  }

  async insertarComentario(
    db: Db,
    datos: { tareaId: string; usuarioId: string; autor: string; contenido: string },
  ): Promise<void> {
    await db.query(
      `INSERT INTO comentarios_tarea (tarea_id, usuario_id, autor, contenido)
       VALUES ($1, $2, $3, $4)`,
      [datos.tareaId, datos.usuarioId, datos.autor, datos.contenido],
    );
  }

  async comentarioYAdjuntoRecientes(tareaId: string, usuarioId: string, desde: string | null) {
    const { rows } = await this.db.query<{ comentario: boolean; adjunto: boolean }>(
      `SELECT
         EXISTS(
           SELECT 1 FROM comentarios_tarea co
            WHERE co.tarea_id = $1 AND co.usuario_id = $2
              AND ($3::timestamptz IS NULL OR co.creado_en > $3)
         ) AS comentario,
         EXISTS(
           SELECT 1 FROM adjuntos_tarea a
            WHERE a.tarea_id = $1 AND a.usuario_id = $2
              AND ($3::timestamptz IS NULL OR a.creado_en > $3)
         ) AS adjunto`,
      [tareaId, usuarioId, desde],
    );
    return rows[0] ?? { comentario: false, adjunto: false };
  }

  async eliminarTarea(tableroId: string, tareaId: string) {
    const { rows } = await this.db.query<{ titulo: string; edtActividadId: string | null }>(
      `DELETE FROM tareas_tablero WHERE id = $1 AND tablero_id = $2
       RETURNING titulo, edt_actividad_id AS "edtActividadId"`,
      [tareaId, tableroId],
    );
    return rows[0] ?? null;
  }

  async sincronizarEdt(actividadId: string | null | undefined): Promise<void> {
    await sincronizarEdtDesdeTareas(this.db, actividadId);
  }

  async bloqueoEdt(actividadId: string): Promise<string | null> {
    return bloqueoParaCompletar(this.db, actividadId);
  }

  async sincronizarDocumentosAdjuntos(tareaId: string): Promise<void> {
    await registrarDocumentosDeAdjuntos(this.db, tareaId);
  }

  async aprobarDocumentosDeTarea(tareaId: string): Promise<void> {
    await aprobarDocumentosDeTarea(this.db, tareaId);
  }

  async actualizarResponsableEdt(
    actividadId: string | null,
    responsableId: string | null,
    responsable: string | null,
  ): Promise<void> {
    if (!actividadId) return;
    await this.db.query(
      `UPDATE edt_actividades
          SET responsable = COALESCE($2, responsable),
              responsable_id = $3
        WHERE id = $1`,
      [actividadId, responsable, responsableId],
    );
  }
}
