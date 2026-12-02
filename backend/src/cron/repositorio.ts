import { pool, type Db } from "../db.js";
import type { FilaRecordatorio, FilaRecordatorioEdt } from "./modelos.js";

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
              t.prioridad,
              t.edt_actividad_id AS "edtActividadId"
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

  /** Actividades EDT activas con fecha de cumplimiento dentro de los próximos 7 días o vencidas. */
  async actividadesEdtParaRecordatorio(): Promise<FilaRecordatorioEdt[]> {
    const { rows } = await this.db.query<FilaRecordatorioEdt>(
      `SELECT COALESCE(NULLIF(a.actividad, ''), 'Sin nombre') AS actividad,
              p.nombre AS proyecto,
              COALESCE(f.nombre, 'Etapa ' || a.etapa) AS fase,
              COALESCE(u.nombre, NULLIF(btrim(a.responsable), ''), c.nombre, 'Sin asignar') AS responsable,
              a.responsable_id AS "responsableId",
              lower(u.email) AS email,
              u.nombre AS nombre,
              a.estado,
              a.fecha_cumplimiento AS fecha,
              (a.fecha_cumplimiento - (now() AT TIME ZONE 'America/Bogota')::date)::int AS "diasRestantes",
              a.prioridad
         FROM edt_actividades a
         JOIN proyectos p ON p.id = a.proyecto_id
         LEFT JOIN edt_fases f ON f.id = a.fase_id
         LEFT JOIN usuarios u ON u.id = a.responsable_id AND u.activo = true
         LEFT JOIN contactos_externos c ON c.id = a.contacto_externo_id
        WHERE a.estado <> 'Completado'
          AND a.no_aplica = false
          AND a.fecha_cumplimiento IS NOT NULL
          AND a.fecha_cumplimiento <= (now() AT TIME ZONE 'America/Bogota')::date + 7
        ORDER BY responsable, a.fecha_cumplimiento, actividad`,
    );
    return rows;
  }
}
