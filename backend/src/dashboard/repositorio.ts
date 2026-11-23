import { pool, type Db } from "../db.js";
import { CAMPOS_INDICADOR, type FilaIndicador } from "../indicadores/modelos.js";
import {
  CAMPOS_PROYECTO,
  ESTADOS_EN_EJECUCION,
  ESTADOS_PROYECTO,
  type ProyectoFila,
} from "../proyectos/modelos.js";
import type {
  AvanceProyecto,
  ConteoNombre,
  KpisDashboard,
  PeriodoProyectos,
  PresupuestoProyecto,
} from "./modelos.js";

type Consulta = Db | typeof pool;

export class DashboardRepositorio {
  constructor(private readonly db: Consulta = pool) {}

  async kpis(linea: string | null): Promise<KpisDashboard> {
    const { rows } = await this.db.query<KpisDashboard>(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE estado = ANY($2::text[]))::int AS activos,
         COUNT(*) FILTER (WHERE estado = 'Finalizado')::int AS finalizados,
         COUNT(*) FILTER (WHERE estado NOT IN ('Finalizado', 'Cerrado') AND dias_restantes <= 30)::int AS retrasados,
         COALESCE(ROUND(AVG(avance)), 0)::int AS "avancePromedio",
         COALESCE(ROUND(AVG(ejecucion_pct)), 0)::int AS "ejecucionPromedio",
         COUNT(DISTINCT linea) FILTER (WHERE estado = ANY($2::text[]) OR estado = 'En formulación')::int AS "lineasActivas"
       FROM proyectos
      WHERE ($1::text IS NULL OR linea = $1)`,
      [linea, [...ESTADOS_EN_EJECUCION]],
    );
    return rows[0];
  }

  async estados(linea: string | null): Promise<ConteoNombre[]> {
    const { rows } = await this.db.query<ConteoNombre>(
      `SELECT e.estado AS nombre, COALESCE(c.total, 0)::int AS total
         FROM unnest($2::text[]) WITH ORDINALITY AS e(estado, orden)
         LEFT JOIN (
           SELECT estado, COUNT(*) AS total
             FROM proyectos
            WHERE ($1::text IS NULL OR linea = $1)
            GROUP BY estado
         ) c USING (estado)
        ORDER BY e.orden`,
      [linea, [...ESTADOS_PROYECTO]],
    );
    return rows;
  }

  async avances(linea: string | null): Promise<AvanceProyecto[]> {
    const { rows } = await this.db.query<AvanceProyecto>(
      `SELECT id, nombre, avance
         FROM proyectos
        WHERE (estado = ANY($2::text[]) OR estado = 'En formulación')
          AND ($1::text IS NULL OR linea = $1)
        ORDER BY dias_restantes, id
        LIMIT 6`,
      [linea, [...ESTADOS_EN_EJECUCION]],
    );
    return rows;
  }

  async lineas(linea: string | null): Promise<ConteoNombre[]> {
    const { rows } = await this.db.query<ConteoNombre>(
      `SELECT linea AS nombre, COUNT(*)::int AS total
         FROM proyectos
        WHERE ($1::text IS NULL OR linea = $1)
        GROUP BY linea
        ORDER BY total DESC, linea`,
      [linea],
    );
    return rows;
  }

  async lineasDisponibles(): Promise<{ nombre: string }[]> {
    const { rows } = await this.db.query<{ nombre: string }>(
      `SELECT DISTINCT linea AS nombre FROM proyectos ORDER BY linea`,
    );
    return rows;
  }

  async proximos(linea: string | null): Promise<ProyectoFila[]> {
    const { rows } = await this.db.query<ProyectoFila>(
      `SELECT ${CAMPOS_PROYECTO}
         FROM proyectos
        WHERE estado = 'En ejecución'
          AND ($1::text IS NULL OR linea = $1)
        ORDER BY dias_restantes, id
        LIMIT 3`,
      [linea],
    );
    return rows;
  }

  async alertas(linea: string | null): Promise<FilaIndicador[]> {
    const { rows } = await this.db.query<FilaIndicador>(
      `SELECT ${CAMPOS_INDICADOR}
         FROM indicadores
        WHERE estado NOT IN ('Cumplido', 'Pendiente')
          AND (
            $1::text IS NULL OR EXISTS (
              SELECT 1 FROM proyectos p
               WHERE p.id = indicadores.proyecto_id AND p.linea = $1
            )
          )
        ORDER BY cumplimiento, id`,
      [linea],
    );
    return rows;
  }

  async periodo(linea: string | null): Promise<PeriodoProyectos> {
    const { rows } = await this.db.query<PeriodoProyectos>(
      `SELECT COALESCE(EXTRACT(YEAR FROM MIN(fecha_inicio))::int, EXTRACT(YEAR FROM (now() AT TIME ZONE 'America/Bogota'))::int) AS desde,
              COALESCE(EXTRACT(YEAR FROM MAX(fecha_fin))::int, EXTRACT(YEAR FROM (now() AT TIME ZONE 'America/Bogota'))::int) AS hasta
         FROM proyectos
        WHERE ($1::text IS NULL OR linea = $1)`,
      [linea],
    );
    return rows[0];
  }

  async presupuestos(linea: string | null): Promise<PresupuestoProyecto[]> {
    const { rows } = await this.db.query<PresupuestoProyecto>(
      `SELECT id, nombre, presupuesto, ejecucion_pct AS "ejecucionPct"
         FROM proyectos
        WHERE ($1::text IS NULL OR linea = $1)
        ORDER BY presupuesto DESC, id
        LIMIT 8`,
      [linea],
    );
    return rows;
  }
}
