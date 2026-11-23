import { pool, type Db } from "../db.js";
import type { NotificacionFila } from "./modelos.js";

type Consulta = Db | typeof pool;

export class NotificacionesRepositorio {
  constructor(private readonly db: Consulta = pool) {}

  async listar(usuarioId: string, verTodas: boolean): Promise<NotificacionFila[]> {
    const { rows } = await this.db.query<NotificacionFila>(
      `SELECT ta.id,
              ta.titulo,
              ta.prioridad,
              ta.columna,
              ta.responsable,
              ta.fecha_limite AS "fechaLimite",
              tb.id AS "tableroId",
              tb.nombre AS tablero,
              (ta.fecha_limite - (now() AT TIME ZONE 'America/Bogota')::date) AS "diasRestantes"
         FROM tareas_tablero ta
         JOIN tableros tb ON tb.id = ta.tablero_id
        WHERE ta.fecha_limite IS NOT NULL
          AND ta.columna <> 'completado'
          AND ta.fecha_limite <= (now() AT TIME ZONE 'America/Bogota')::date + 7
          AND ($1 OR ta.responsable_id = $2)
        ORDER BY ta.fecha_limite,
                 CASE ta.prioridad WHEN 'Alta' THEN 1 WHEN 'Media' THEN 2 ELSE 3 END`,
      [verTodas, usuarioId],
    );
    return rows;
  }
}
