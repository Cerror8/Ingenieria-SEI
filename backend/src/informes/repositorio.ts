import { pool, type Db } from "../db.js";
import { CAMPOS_INFORME, type InformeFila, type InformeNuevo, type OrigenInforme } from "./modelos.js";

type Consulta = Db | typeof pool;

export class InformesRepositorio {
  constructor(private readonly db: Consulta = pool) {}

  async listar(proyecto?: string): Promise<InformeFila[]> {
    const { rows } = proyecto
      ? await this.db.query<InformeFila>(
          `SELECT ${CAMPOS_INFORME} FROM informes
            WHERE proyecto = $1
            ORDER BY fecha DESC, id DESC`,
          [proyecto],
        )
      : await this.db.query<InformeFila>(
          `SELECT ${CAMPOS_INFORME} FROM informes ORDER BY fecha DESC, id DESC`,
        );
    return rows;
  }

  async proyectoExiste(proyecto: string): Promise<boolean> {
    const { rows } = await this.db.query("SELECT 1 FROM proyectos WHERE id = $1", [proyecto]);
    return Boolean(rows[0]);
  }

  async origen(proyecto: string, tipo: string, inicio: string, fin: string): Promise<OrigenInforme[]> {
    const { rows } = await this.db.query<OrigenInforme>(
      `SELECT periodo, periodo_inicio AS "periodoInicio", periodo_fin AS "periodoFin", contenido
         FROM informes
        WHERE proyecto = $1 AND tipo = $2 AND periodo_inicio IS NOT NULL
          AND periodo_inicio >= $3::date AND periodo_inicio <= $4::date
        ORDER BY periodo_inicio, id`,
      [proyecto, tipo, inicio, fin],
    );
    return rows;
  }

  async existente(tipo: string, proyecto: string, inicio: string, fin: string): Promise<string | null> {
    const { rows } = await this.db.query<{ id: string }>(
      `SELECT id FROM informes
        WHERE tipo = $1 AND proyecto = $2 AND periodo_inicio = $3::date AND periodo_fin = $4::date
        LIMIT 1`,
      [tipo, proyecto, inicio, fin],
    );
    return rows[0]?.id ?? null;
  }

  async siguienteId(): Promise<string> {
    const { rows } = await this.db.query<{ id: string }>(
      `SELECT 'RPT-' || lpad(
          (COALESCE(MAX((regexp_replace(id, '\\D', '', 'g'))::bigint), 0) + 1)::text, 4, '0'
       ) AS id
         FROM informes`,
    );
    return rows[0].id;
  }

  async insertar(datos: InformeNuevo & { id: string; periodo: string }): Promise<InformeFila> {
    const { rows } = await this.db.query<InformeFila>(
      `INSERT INTO informes
         (id, fecha, tipo, periodo, proyecto, generado_por, formato,
          periodo_inicio, periodo_fin, contenido, consolidado)
       VALUES ($1, (now() AT TIME ZONE 'America/Bogota')::date, $2, $3, $4, $5, 'PDF',
          $6::date, $7::date, $8, $9)
       RETURNING ${CAMPOS_INFORME}`,
      [
        datos.id,
        datos.tipo,
        datos.periodo,
        datos.proyecto,
        datos.generadoPor,
        datos.periodoInicio,
        datos.periodoFin,
        datos.contenido,
        datos.consolidado,
      ],
    );
    return rows[0];
  }

  async actualizarConsolidado(
    id: string,
    etiqueta: string,
    contenido: string,
    generadoPor: string,
  ): Promise<InformeFila> {
    const { rows } = await this.db.query<InformeFila>(
      `UPDATE informes SET
         fecha = (now() AT TIME ZONE 'America/Bogota')::date,
         periodo = $2, contenido = $3, generado_por = $4, consolidado = true
       WHERE id = $1
       RETURNING ${CAMPOS_INFORME}`,
      [id, etiqueta, contenido, generadoPor],
    );
    return rows[0];
  }
}
