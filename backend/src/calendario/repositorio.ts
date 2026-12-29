import { pool, type Db } from "../db.js";
import {
  CAMPOS_EVENTO,
  type CambiosEvento,
  type EventoFila,
  type EventoNuevo,
  type TareaCalendario,
} from "./modelos.js";

type Consulta = Db | typeof pool;

export class CalendarioRepositorio {
  constructor(private readonly db: Consulta = pool) {}

  async tareasTablero(desde: string, hasta: string, responsableId: string | null = null): Promise<TareaCalendario[]> {
    const { rows } = await this.db.query<TareaCalendario>(
      `SELECT ta.id,
              ta.titulo,
              ta.descripcion,
              ta.prioridad,
              ta.columna,
              ta.fecha_limite AS "fechaLimite",
              tb.id AS "tableroId",
              tb.nombre AS tablero,
              u.nombre AS responsable
         FROM tareas_tablero ta
         JOIN tableros tb ON tb.id = ta.tablero_id
         LEFT JOIN usuarios u ON u.id = ta.responsable_id
        WHERE ta.fecha_limite BETWEEN $1::date AND $2::date
          AND ($3::uuid IS NULL OR ta.responsable_id = $3::uuid)
        ORDER BY ta.fecha_limite, ta.titulo`,
      [desde, hasta, responsableId],
    );
    return rows;
  }

  async tareasPersonales(usuarioId: string, desde: string, hasta: string): Promise<TareaCalendario[]> {
    const { rows } = await this.db.query<TareaCalendario>(
      `SELECT tp.id,
              tp.titulo,
              tp.descripcion,
              tp.prioridad,
              tp.columna,
              tp.fecha_limite AS "fechaLimite",
              'personal'::text AS "tableroId",
              'Mi tablero personal'::text AS tablero
         FROM tareas_personales tp
        WHERE tp.usuario_id = $1
          AND tp.fecha_limite BETWEEN $2::date AND $3::date
        ORDER BY tp.fecha_limite, tp.titulo`,
      [usuarioId, desde, hasta],
    );
    return rows;
  }

  async eventos(usuarioId: string, desde: string, hasta: string): Promise<EventoFila[]> {
    const { rows } = await this.db.query<EventoFila>(
      `SELECT ${CAMPOS_EVENTO}
         FROM eventos_calendario
        WHERE usuario_id = $1
          AND fecha_fin >= ($2::date - interval '1 day')
          AND fecha_inicio < ($3::date + interval '2 days')
        ORDER BY fecha_inicio`,
      [usuarioId, desde, hasta],
    );
    return rows;
  }

  async evento(id: string, usuarioId: string): Promise<EventoFila | null> {
    const { rows } = await this.db.query<EventoFila>(
      `SELECT ${CAMPOS_EVENTO}
         FROM eventos_calendario
        WHERE id = $1 AND usuario_id = $2`,
      [id, usuarioId],
    );
    return rows[0] ?? null;
  }

  async crearEvento(fila: EventoNuevo): Promise<EventoFila> {
    const { rows } = await this.db.query<EventoFila>(
      `INSERT INTO eventos_calendario
         (titulo, descripcion, fecha_inicio, fecha_fin, todo_el_dia, usuario_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING ${CAMPOS_EVENTO}`,
      [fila.titulo, fila.descripcion, fila.fechaInicio, fila.fechaFin, fila.todoElDia, fila.usuarioId],
    );
    return rows[0];
  }

  async actualizarEvento(id: string, usuarioId: string, datos: CambiosEvento): Promise<EventoFila> {
    const { rows } = await this.db.query<EventoFila>(
      `UPDATE eventos_calendario
          SET titulo = COALESCE($3, titulo),
              descripcion = COALESCE($4, descripcion),
              fecha_inicio = COALESCE($5, fecha_inicio),
              fecha_fin = COALESCE($6, fecha_fin),
              todo_el_dia = COALESCE($7, todo_el_dia)
        WHERE id = $1 AND usuario_id = $2
        RETURNING ${CAMPOS_EVENTO}`,
      [
        id,
        usuarioId,
        datos.titulo ?? null,
        datos.descripcion ?? null,
        datos.fechaInicio ?? null,
        datos.fechaFin ?? null,
        datos.todoElDia ?? null,
      ],
    );
    return rows[0];
  }

  async eliminarEvento(id: string, usuarioId: string): Promise<{ titulo: string } | null> {
    const { rows } = await this.db.query<{ titulo: string }>(
      `DELETE FROM eventos_calendario
        WHERE id = $1 AND usuario_id = $2
        RETURNING titulo`,
      [id, usuarioId],
    );
    return rows[0] ?? null;
  }
}
