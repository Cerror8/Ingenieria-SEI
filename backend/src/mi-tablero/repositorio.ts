import { pool, type Db } from "../db.js";
import { CAMPOS_TAREA, JOINS_TAREA, type Tarea } from "../tableros/modelos.js";
import {
  CAMPOS_PERSONAL,
  type CambiosTareaPersonal,
  type DatosTareaPersonal,
  type ProyectoOpcion,
  type TareaPersonal,
  type TareaPersonalActual,
} from "./modelos.js";

type Consulta = Db | typeof pool;

export class MiTableroRepositorio {
  constructor(private readonly db: Consulta = pool) {}

  async tareasProyecto(usuarioId: string): Promise<Tarea[]> {
    const { rows } = await this.db.query<Tarea>(
      `SELECT ${CAMPOS_TAREA}
         FROM tareas_tablero t
         ${JOINS_TAREA}
        WHERE t.responsable_id = $1
        ORDER BY array_position(ARRAY['por-hacer','en-curso','en-revision','completado']::text[], t.columna),
                 t.fecha_limite NULLS LAST, t.creado_en`,
      [usuarioId],
    );
    return rows;
  }

  async tareasPersonales(usuarioId: string): Promise<TareaPersonal[]> {
    const { rows } = await this.db.query<TareaPersonal>(
      `SELECT ${CAMPOS_PERSONAL}
         FROM tareas_personales
        WHERE usuario_id = $1
        ORDER BY array_position(ARRAY['por-hacer','en-curso','completado']::text[], columna),
                 fecha_limite NULLS LAST, orden, creado_en`,
      [usuarioId],
    );
    return rows;
  }

  async proyectos(usuarioId: string): Promise<ProyectoOpcion[]> {
    const { rows } = await this.db.query<ProyectoOpcion>(
      `SELECT DISTINCT p.id, p.nombre
         FROM proyectos p
        WHERE p.id IN (
          SELECT proyecto_id FROM tareas_personales
           WHERE usuario_id = $1 AND proyecto_id IS NOT NULL
          UNION
          SELECT proyecto_id FROM tareas_tablero
           WHERE responsable_id = $1 AND proyecto_id IS NOT NULL
        )
        ORDER BY p.nombre`,
      [usuarioId],
    );
    return rows;
  }

  async proyectoExiste(proyectoId: string): Promise<boolean> {
    const { rows } = await this.db.query("SELECT 1 FROM proyectos WHERE id = $1", [proyectoId]);
    return Boolean(rows[0]);
  }

  async crearPersonal(
    usuarioId: string,
    datos: DatosTareaPersonal,
    proyectoId: string | null,
    completadoEn: Date | null,
  ): Promise<TareaPersonal> {
    const { rows } = await this.db.query<TareaPersonal>(
      `INSERT INTO tareas_personales
         (usuario_id, proyecto_id, titulo, descripcion, columna, prioridad, fecha_limite,
          etiqueta, orden, completado_en)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
               COALESCE((SELECT MAX(orden) + 1 FROM tareas_personales WHERE usuario_id = $1 AND columna = $5), 1),
               $9)
       RETURNING ${CAMPOS_PERSONAL}`,
      [
        usuarioId,
        proyectoId,
        datos.titulo,
        datos.descripcion,
        datos.columna,
        datos.prioridad,
        datos.fechaLimite,
        datos.etiqueta || "Personal",
        completadoEn,
      ],
    );
    return rows[0];
  }

  async personalActual(id: string, usuarioId: string): Promise<TareaPersonalActual | null> {
    const { rows } = await this.db.query<TareaPersonalActual>(
      `SELECT titulo, columna
         FROM tareas_personales
        WHERE id = $1 AND usuario_id = $2`,
      [id, usuarioId],
    );
    return rows[0] ?? null;
  }

  async actualizarPersonal(
    id: string,
    usuarioId: string,
    datos: CambiosTareaPersonal,
    proyectoId: string | null,
  ): Promise<TareaPersonal> {
    const cambiaFecha = datos.fechaLimite !== undefined;
    const cambiaProyecto = datos.proyectoId !== undefined;

    const { rows } = await this.db.query<TareaPersonal>(
      `UPDATE tareas_personales
          SET titulo = COALESCE($3, titulo),
              descripcion = COALESCE($4, descripcion),
              prioridad = COALESCE($5, prioridad),
              etiqueta = COALESCE($6, etiqueta),
              fecha_limite = CASE WHEN $7 THEN $8::date ELSE fecha_limite END,
              columna = COALESCE($9, columna),
              proyecto_id = CASE WHEN $10 THEN $11 ELSE proyecto_id END,
              completado_en = CASE
                WHEN $9 = 'completado' THEN COALESCE(completado_en, now())
                WHEN $9 IS NOT NULL THEN NULL
                ELSE completado_en
              END
        WHERE id = $1 AND usuario_id = $2
        RETURNING ${CAMPOS_PERSONAL}`,
      [
        id,
        usuarioId,
        datos.titulo ?? null,
        datos.descripcion ?? null,
        datos.prioridad ?? null,
        datos.etiqueta ?? null,
        cambiaFecha,
        datos.fechaLimite || null,
        datos.columna ?? null,
        cambiaProyecto,
        proyectoId,
      ],
    );
    return rows[0];
  }

  async eliminarPersonal(id: string, usuarioId: string): Promise<{ titulo: string } | null> {
    const { rows } = await this.db.query<{ titulo: string }>(
      `DELETE FROM tareas_personales
        WHERE id = $1 AND usuario_id = $2
        RETURNING titulo`,
      [id, usuarioId],
    );
    return rows[0] ?? null;
  }
}
