import { pool, type Db } from "../db.js";
import type { EntradaAuditoria } from "./modelos.js";

type Consulta = Db | typeof pool;

export class AuditoriaRepositorio {
  constructor(private readonly db: Consulta = pool) {}

  async listar(registro: string | null, limite: number): Promise<EntradaAuditoria[]> {
    const { rows } = await this.db.query<EntradaAuditoria>(
      `SELECT to_char(fecha, 'DD/MM/YYYY HH24:MI') AS fecha, usuario, accion, entidad, registro,
              valor_previo AS "previo", valor_nuevo AS "nuevo"
         FROM auditoria
        ${registro ? "WHERE registro = $1" : ""}
        ORDER BY fecha DESC, id DESC
        LIMIT $${registro ? 2 : 1}`,
      registro ? [registro, limite] : [limite],
    );
    return rows;
  }
}
