import { pool, type Db } from "../db.js";
import {
  CAMPOS_FORMATO,
  type CambiosFormato,
  type FormatoEliminacion,
  type FormatoFila,
  type FormatoNuevo,
  type RegistroFila,
} from "./modelos.js";

type Consulta = Db | typeof pool;

export class FormatosRepositorio {
  constructor(private readonly db: Consulta = pool) {}

  async listar(): Promise<FormatoFila[]> {
    const { rows } = await this.db.query<FormatoFila>(
      `SELECT ${CAMPOS_FORMATO}
         FROM formatos f
         LEFT JOIN valores_referencia v ON v.id = f.valor_id
        WHERE f.activo
        ORDER BY f.creado_en DESC, f.id`,
    );
    return rows;
  }

  async valorExiste(valorId: string): Promise<boolean> {
    const { rows } = await this.db.query("SELECT 1 FROM valores_referencia WHERE id = $1", [valorId]);
    return Boolean(rows[0]);
  }

  async crear(fila: FormatoNuevo): Promise<FormatoFila> {
    const { rows } = await this.db.query(
      `INSERT INTO formatos (id, nombre, descripcion, campos, valor_id, creado_por)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6)
       RETURNING id, nombre, descripcion, campos, activo, valor_id AS "valorId",
                 creado_por AS "creadoPor", creado_en AS "creadoEn"`,
      [fila.id, fila.nombre, fila.descripcion, JSON.stringify(fila.campos), fila.valorId, fila.creadoPor],
    );
    return rows[0];
  }

  async actualizar(id: string, datos: CambiosFormato): Promise<FormatoFila | null> {
    const { rows } = await this.db.query<FormatoFila>(
      `WITH actualizado AS (
         UPDATE formatos
            SET nombre = COALESCE($2, nombre),
                descripcion = CASE WHEN $3 THEN $4 ELSE descripcion END,
                campos = COALESCE($5::jsonb, campos),
                valor_id = CASE WHEN $6 THEN $7 ELSE valor_id END
          WHERE id = $1
          RETURNING *
       )
       SELECT ${CAMPOS_FORMATO}
         FROM actualizado f
         LEFT JOIN valores_referencia v ON v.id = f.valor_id`,
      [
        id,
        datos.nombre ?? null,
        datos.descripcion !== undefined,
        datos.descripcion ?? null,
        datos.campos ? JSON.stringify(datos.campos) : null,
        datos.valorId !== undefined,
        datos.valorId ?? null,
      ],
    );
    return rows[0] ?? null;
  }

  async detalleEliminacion(id: string): Promise<FormatoEliminacion | null> {
    const { rows } = await this.db.query<FormatoEliminacion>(
      `SELECT nombre, es_referencia AS "esReferencia" FROM formatos WHERE id = $1`,
      [id],
    );
    return rows[0] ?? null;
  }

  async desactivar(id: string): Promise<void> {
    await this.db.query("UPDATE formatos SET activo = false WHERE id = $1", [id]);
  }

  async eliminar(id: string): Promise<void> {
    await this.db.query("DELETE FROM formatos WHERE id = $1", [id]);
  }

  async activo(id: string): Promise<boolean> {
    const { rows } = await this.db.query("SELECT id FROM formatos WHERE id = $1 AND activo", [id]);
    return Boolean(rows[0]);
  }

  async campos(id: string): Promise<string[] | null> {
    const { rows } = await this.db.query<{ campos: string[] }>(
      "SELECT campos FROM formatos WHERE id = $1 AND activo",
      [id],
    );
    return rows[0]?.campos ?? null;
  }

  async listarRegistros(formatoId: string): Promise<RegistroFila[]> {
    const { rows } = await this.db.query<RegistroFila>(
      `SELECT id, valores, diligenciado_por AS "diligenciadoPor", creado_en AS "creadoEn"
         FROM formatos_registros WHERE formato_id = $1
         ORDER BY creado_en DESC, id`,
      [formatoId],
    );
    return rows;
  }

  async crearRegistro(
    id: string,
    formatoId: string,
    valores: Record<string, string>,
    diligenciadoPor: string,
  ): Promise<RegistroFila> {
    const { rows } = await this.db.query(
      `INSERT INTO formatos_registros (id, formato_id, valores, diligenciado_por)
       VALUES ($1, $2, $3::jsonb, $4)
       RETURNING id, valores, diligenciado_por AS "diligenciadoPor", creado_en AS "creadoEn"`,
      [id, formatoId, JSON.stringify(valores), diligenciadoPor],
    );
    return rows[0];
  }
}
