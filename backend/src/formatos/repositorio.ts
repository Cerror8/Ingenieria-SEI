import { pool, withTx, type Db } from "../db.js";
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
      `SELECT id, valores, orden, diligenciado_por AS "diligenciadoPor", creado_en AS "creadoEn"
         FROM formatos_registros WHERE formato_id = $1
         ORDER BY orden NULLS LAST, creado_en, id`,
      [formatoId],
    );
    return rows;
  }

  /** Aplica en una transacción los cambios del modo tabla (crear, editar y eliminar filas). */
  async sincronizarRegistros(
    formatoId: string,
    cambios: { crear: Array<{ id: string; valores: Record<string, string>; orden: number }>; actualizar: Array<{ id: string; valores: Record<string, string>; orden: number }>; eliminar: string[] },
    usuario: string,
  ): Promise<{ creados: number; actualizados: number; eliminados: number }> {
    return withTx(async (db) => {
      let eliminados = 0;
      if (cambios.eliminar.length) {
        const r = await db.query("DELETE FROM formatos_registros WHERE formato_id = $1 AND id = ANY($2::text[])", [formatoId, cambios.eliminar]);
        eliminados = r.rowCount ?? 0;
      }
      let actualizados = 0;
      for (const fila of cambios.actualizar) {
        const r = await db.query(
          `UPDATE formatos_registros SET valores = $3::jsonb, orden = $4, actualizado_en = now()
            WHERE formato_id = $1 AND id = $2`,
          [formatoId, fila.id, JSON.stringify(fila.valores), fila.orden],
        );
        actualizados += r.rowCount ?? 0;
      }
      for (const fila of cambios.crear) {
        await db.query(
          `INSERT INTO formatos_registros (id, formato_id, valores, diligenciado_por, orden)
           VALUES ($1, $2, $3::jsonb, $4, $5)`,
          [fila.id, formatoId, JSON.stringify(fila.valores), usuario, fila.orden],
        );
      }
      return { creados: cambios.crear.length, actualizados, eliminados };
    });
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
