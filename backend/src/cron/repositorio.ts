import { pool, type Db } from "../db.js";
import type { FilaRecordatorio } from "./modelos.js";

type Consulta = Db | typeof pool;

export class CronRepositorio {
  constructor(private readonly db: Consulta = pool) {}

  /** Tareas activas con fecha límite dentro de los próximos 7 días, por responsable. */
  async tareasParaRecordatorio(): Promise<FilaRecordatorio[]> {
    const { rows } = await this.db.query<FilaRecordatorio>(
      `SELECT t.responsable_id AS "usuarioId",
              lower(u.email) AS email,
              u.nombre,
              u.telefono,
              u.whatsapp_opt_in AS "whatsappOptIn",
              t.titulo,
              b.nombre AS tablero,
              p.nombre AS proyecto,
              t.fecha_limite AS "fechaLimite",
              (t.fecha_limite - (now() AT TIME ZONE 'America/Bogota')::date)::int AS "diasRestantes",
              t.prioridad
         FROM tareas_tablero t
         JOIN usuarios u ON u.id = t.responsable_id
         JOIN tableros b ON b.id = t.tablero_id
         LEFT JOIN proyectos p ON p.id = t.proyecto_id
        WHERE t.responsable_id IS NOT NULL
          AND t.fecha_limite IS NOT NULL
          AND t.columna <> 'completado'
          AND u.activo = true
          AND t.fecha_limite <= (now() AT TIME ZONE 'America/Bogota')::date + 7
        ORDER BY u.nombre, t.fecha_limite, t.titulo`,
    );
    return rows;
  }
}
