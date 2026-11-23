import { pool, type Db } from "../db.js";
import { HttpError } from "../http.js";
import {
  CAMPOS_VALOR_PROYECTO,
  type CambiosValorProyecto,
  type ItemValorProyecto,
  type ProyectoRef,
} from "./modelos.js";

type Consulta = Db | typeof pool;

export type ValorProyectoFila = {
  id: string;
  proyectoId: string;
  nombre: string;
  categoria: string;
  unidad: string;
  cantidad: number;
  valorUnitario: number;
  valorTotal: number;
  tipoProyecto: string;
  origen: string;
};

export type ResumenValores = {
  total: number;
  porCategoria: Record<string, { items: number; total: number }>;
  presupuesto: number;
  diferencia: number;
};

export class ProyectoValoresRepositorio {
  constructor(private readonly db: Consulta = pool) {}

  async proyecto(id: string): Promise<ProyectoRef | null> {
    const { rows } = await this.db.query<ProyectoRef>(
      "SELECT id, nombre, linea FROM proyectos WHERE id = $1",
      [id],
    );
    return rows[0] ?? null;
  }

  async listar(proyecto: ProyectoRef): Promise<ValorProyectoFila[]> {
    const { rows } = await this.db.query<ValorProyectoFila>(
      `SELECT ${CAMPOS_VALOR_PROYECTO}
         FROM proyecto_valores
        WHERE proyecto_id = $1
          AND (tipo_proyecto = '' OR lower(btrim(tipo_proyecto)) = lower(btrim($2)))
        ORDER BY categoria, nombre, creado_en`,
      [proyecto.id, proyecto.linea],
    );
    return rows;
  }

  async resumen(proyecto: ProyectoRef): Promise<ResumenValores> {
    const { rows } = await this.db.query<{ categoria: string; items: number; total: number }>(
      `SELECT categoria, count(*)::int AS items, COALESCE(sum(valor_total), 0)::bigint AS total
         FROM proyecto_valores
        WHERE proyecto_id = $1
          AND (tipo_proyecto = '' OR lower(btrim(tipo_proyecto)) = lower(btrim($2)))
        GROUP BY categoria`,
      [proyecto.id, proyecto.linea],
    );

    const porCategoria: Record<string, { items: number; total: number }> = {
      Material: { items: 0, total: 0 },
      Instrumento: { items: 0, total: 0 },
      Otro: { items: 0, total: 0 },
    };
    let total = 0;
    for (const fila of rows) {
      porCategoria[fila.categoria] = { items: fila.items, total: fila.total };
      total += fila.total;
    }

    const { rows: proyectoRows } = await this.db.query<{ presupuesto: number }>(
      "SELECT presupuesto FROM proyectos WHERE id = $1",
      [proyecto.id],
    );
    const presupuesto = proyectoRows[0]?.presupuesto ?? 0;

    return { total, porCategoria, presupuesto, diferencia: presupuesto - total };
  }

  async validarReferencias(items: ItemValorProyecto[]): Promise<void> {
    const valorIds = [...new Set(items.map((item) => item.valorId).filter(Boolean))] as string[];
    const tablaIds = [...new Set(items.map((item) => item.tablaId).filter(Boolean))] as string[];

    if (valorIds.length) {
      const { rows } = await this.db.query<{ total: number }>(
        "SELECT count(*)::int AS total FROM valores_referencia WHERE id = ANY($1::text[])",
        [valorIds],
      );
      if (rows[0].total !== valorIds.length) {
        throw new HttpError(400, "Alguno de los valores de referencia ya no existe.");
      }
    }
    if (tablaIds.length) {
      const { rows } = await this.db.query<{ total: number }>(
        "SELECT count(*)::int AS total FROM valores_tablas WHERE id = ANY($1::text[])",
        [tablaIds],
      );
      if (rows[0].total !== tablaIds.length) {
        throw new HttpError(400, "Alguna de las tablas analizadas ya no existe.");
      }
    }
  }

  async crearItems(
    db: Db,
    proyectoId: string,
    items: ItemValorProyecto[],
    tipos: string[],
    usuario: string,
  ): Promise<void> {
    for (const [indice, item] of items.entries()) {
      await db.query(
        `INSERT INTO proyecto_valores
           (proyecto_id, valor_id, tabla_id, fila_indice, nombre, categoria, unidad,
            cantidad, valor_unitario, tipo_proyecto, origen, creado_por)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          proyectoId,
          item.valorId ?? null,
          item.tablaId ?? null,
          item.filaIndice ?? null,
          item.nombre,
          item.categoria,
          item.unidad,
          item.cantidad,
          item.valorUnitario,
          tipos[indice],
          item.tablaId ? "Tabla" : "Manual",
          usuario,
        ],
      );
    }
  }

  async valor(id: string, proyectoId: string): Promise<{ nombre: string } | null> {
    const { rows } = await this.db.query<{ nombre: string }>(
      "SELECT nombre FROM proyecto_valores WHERE id = $1 AND proyecto_id = $2",
      [id, proyectoId],
    );
    return rows[0] ?? null;
  }

  async actualizar(
    id: string,
    proyectoId: string,
    datos: CambiosValorProyecto,
    tipoProyecto: string | undefined,
  ): Promise<ValorProyectoFila | null> {
    const { rows } = await this.db.query<ValorProyectoFila>(
      `UPDATE proyecto_valores SET
         nombre = COALESCE($3, nombre),
         categoria = COALESCE($4, categoria),
         unidad = COALESCE($5, unidad),
         cantidad = COALESCE($6, cantidad),
         valor_unitario = COALESCE($7, valor_unitario),
         tipo_proyecto = COALESCE($8, tipo_proyecto)
       WHERE id = $1 AND proyecto_id = $2
       RETURNING ${CAMPOS_VALOR_PROYECTO}`,
      [
        id,
        proyectoId,
        datos.nombre ?? null,
        datos.categoria ?? null,
        datos.unidad ?? null,
        datos.cantidad ?? null,
        datos.valorUnitario ?? null,
        tipoProyecto ?? null,
      ],
    );
    return rows[0] ?? null;
  }

  async eliminar(id: string, proyectoId: string): Promise<{ nombre: string } | null> {
    const { rows } = await this.db.query<{ nombre: string }>(
      "DELETE FROM proyecto_valores WHERE id = $1 AND proyecto_id = $2 RETURNING nombre",
      [id, proyectoId],
    );
    return rows[0] ?? null;
  }
}
