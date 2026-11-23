import { pool, type Db } from "../db.js";
import {
  CAMPOS_TABLA,
  CAMPOS_VALOR,
  type CambiosValor,
  type TablaFila,
  type ValorArchivo,
  type ValorDescarga,
  type ValorFila,
} from "./modelos.js";

type Consulta = Db | typeof pool;

export type FilaValorNueva = {
  id: string;
  nombre: string;
  tipo: string;
  descripcion: string | null;
  archivoNombre: string;
  ruta: string;
  mime: string | null;
  tamano: number;
  subidoPor: string;
};

export type FilaArchivoValor = {
  nombreArchivo: string;
  ruta: string;
  mime: string | null;
  tamano: number;
  subidoPor: string;
};

export type FilaTablaNueva = {
  id: string;
  valorId: string;
  hoja: string;
  filaCabecera: number;
  columnas: unknown;
  filas: string[][];
  totalFilas: number;
  truncada: boolean;
  analizadaPor: string;
};

export class ValoresRepositorio {
  constructor(private readonly db: Consulta = pool) {}

  async listar(): Promise<ValorFila[]> {
    const { rows } = await this.db.query<ValorFila>(
      `SELECT ${CAMPOS_VALOR},
              (SELECT count(*)::int FROM valores_tablas t WHERE t.valor_id = valores_referencia.id) AS "totalTablas"
         FROM valores_referencia ORDER BY creado_en DESC, id`,
    );
    return rows;
  }

  async crear(fila: FilaValorNueva): Promise<ValorFila> {
    const { rows } = await this.db.query<ValorFila>(
      `INSERT INTO valores_referencia
         (id, nombre, tipo, descripcion, archivo_nombre, archivo_ruta, archivo_mime, archivo_tamano, subido_por)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING ${CAMPOS_VALOR}, 0 AS "totalTablas"`,
      [
        fila.id,
        fila.nombre,
        fila.tipo,
        fila.descripcion,
        fila.archivoNombre,
        fila.ruta,
        fila.mime,
        fila.tamano,
        fila.subidoPor,
      ],
    );
    return rows[0];
  }

  async actualizar(id: string, datos: CambiosValor): Promise<ValorFila | null> {
    const { rows } = await this.db.query<ValorFila>(
      `WITH actualizado AS (
         UPDATE valores_referencia
            SET nombre = COALESCE($2, nombre),
                tipo = COALESCE($3, tipo),
                descripcion = CASE WHEN $4 THEN $5 ELSE descripcion END,
                actualizado_en = now()
          WHERE id = $1
          RETURNING *
       )
       SELECT ${CAMPOS_VALOR},
              (SELECT count(*)::int FROM valores_tablas t WHERE t.valor_id = actualizado.id) AS "totalTablas"
         FROM actualizado`,
      [
        id,
        datos.nombre ?? null,
        datos.tipo ?? null,
        datos.descripcion !== undefined,
        datos.descripcion ?? null,
      ],
    );
    return rows[0] ?? null;
  }

  async archivoActual(id: string): Promise<ValorArchivo | null> {
    const { rows } = await this.db.query<ValorArchivo>(
      "SELECT nombre, archivo_ruta AS ruta FROM valores_referencia WHERE id = $1",
      [id],
    );
    return rows[0] ?? null;
  }

  async actualizarArchivo(id: string, fila: FilaArchivoValor): Promise<ValorFila | null> {
    const { rows } = await this.db.query<ValorFila>(
      `WITH actualizado AS (
         UPDATE valores_referencia
            SET archivo_nombre = $2, archivo_ruta = $3, archivo_mime = $4,
                archivo_tamano = $5, subido_por = $6, actualizado_en = now()
          WHERE id = $1
          RETURNING *
       )
       SELECT ${CAMPOS_VALOR},
              (SELECT count(*)::int FROM valores_tablas t WHERE t.valor_id = actualizado.id) AS "totalTablas"
         FROM actualizado`,
      [id, fila.nombreArchivo, fila.ruta, fila.mime, fila.tamano, fila.subidoPor],
    );
    return rows[0] ?? null;
  }

  async eliminar(id: string): Promise<ValorArchivo | null> {
    const { rows } = await this.db.query<ValorArchivo>(
      "DELETE FROM valores_referencia WHERE id = $1 RETURNING archivo_ruta AS ruta, nombre",
      [id],
    );
    return rows[0] ?? null;
  }

  async existe(id: string): Promise<boolean> {
    const { rows } = await this.db.query("SELECT 1 FROM valores_referencia WHERE id = $1", [id]);
    return Boolean(rows[0]);
  }

  async nombre(id: string): Promise<string | null> {
    const { rows } = await this.db.query<{ nombre: string }>(
      "SELECT nombre FROM valores_referencia WHERE id = $1",
      [id],
    );
    return rows[0]?.nombre ?? null;
  }

  async listarTablas(valorId: string): Promise<TablaFila[]> {
    const { rows } = await this.db.query<TablaFila>(
      `SELECT ${CAMPOS_TABLA} FROM valores_tablas WHERE valor_id = $1 ORDER BY hoja`,
      [valorId],
    );
    return rows;
  }

  async tablaConFilas(valorId: string, tablaId: string): Promise<TablaFila | null> {
    const { rows } = await this.db.query<TablaFila>(
      `SELECT ${CAMPOS_TABLA}, filas FROM valores_tablas WHERE id = $1 AND valor_id = $2`,
      [tablaId, valorId],
    );
    return rows[0] ?? null;
  }

  async guardarTabla(fila: FilaTablaNueva): Promise<TablaFila> {
    const { rows } = await this.db.query<TablaFila>(
      `INSERT INTO valores_tablas
         (id, valor_id, hoja, fila_cabecera, columnas, filas, total_filas, truncada, analizada_por)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9)
       ON CONFLICT (valor_id, hoja) DO UPDATE SET
         fila_cabecera = EXCLUDED.fila_cabecera,
         columnas = EXCLUDED.columnas,
         filas = EXCLUDED.filas,
         total_filas = EXCLUDED.total_filas,
         truncada = EXCLUDED.truncada,
         analizada_por = EXCLUDED.analizada_por,
         actualizado_en = now()
       RETURNING ${CAMPOS_TABLA}`,
      [
        fila.id,
        fila.valorId,
        fila.hoja,
        fila.filaCabecera,
        JSON.stringify(fila.columnas),
        JSON.stringify(fila.filas),
        fila.totalFilas,
        fila.truncada,
        fila.analizadaPor,
      ],
    );
    return rows[0];
  }

  async eliminarTabla(valorId: string, tablaId: string): Promise<{ hoja: string; nombre: string } | null> {
    const { rows } = await this.db.query<{ hoja: string; nombre: string }>(
      `DELETE FROM valores_tablas t
        USING valores_referencia v
        WHERE t.id = $1 AND t.valor_id = $2 AND v.id = t.valor_id
        RETURNING t.hoja, v.nombre`,
      [tablaId, valorId],
    );
    return rows[0] ?? null;
  }

  async archivo(id: string): Promise<ValorDescarga | null> {
    const { rows } = await this.db.query<ValorDescarga>(
      `SELECT archivo_ruta AS ruta, archivo_nombre AS nombre, archivo_mime AS mime
         FROM valores_referencia WHERE id = $1`,
      [id],
    );
    return rows[0] ?? null;
  }
}
