import { Router } from "express";
import { z } from "zod";
import type { UsuarioSesion } from "../auth/session.js";
import { pool, withTx, type Db } from "../db.js";
import { ah, HttpError } from "../http.js";
import { cargarLineasPresupuesto, sincronizarPresupuestoProyecto } from "./proyecto-valores.js";

/**
 * Presupuesto por APU de cada proyecto:
 * - "APU previas": insumos de APU de otros proyectos y cargas propias, para pedirlos uno a uno.
 * - Insumos de una línea: agregar o quitar; el valor unitario del ítem se recalcula con sus insumos.
 * - Ejecución por ítems: cantidades ejecutadas en cada corte semanal (base de la curva S).
 */

const proyectoIdSchema = z.string().trim().min(1).max(60);
const uuidSchema = z.string().uuid("Identificador inválido");
const TIPOS = ["Equipo", "Mano de obra", "Material", "Transporte"] as const;

const insumoSchema = z.object({
  tipo: z.enum(TIPOS),
  codigo: z.string().trim().max(100).default(""),
  descripcion: z.string().trim().min(1).max(1500),
  unidad: z.string().trim().max(40).default(""),
  rendimiento: z.coerce.number().positive().max(1_000_000),
  valorUnitario: z.coerce.number().int().min(0).max(9_000_000_000),
  categoria: z.string().trim().max(160).default(""),
});

const agregarInsumosSchema = z.object({
  recursos: z.array(insumoSchema).min(1).max(100),
}).strict();

const ejecucionSchema = z.object({
  fecha: z.string().date(),
  observaciones: z.string().trim().max(1000).default(""),
  cantidades: z.array(z.object({
    lineaId: z.string().uuid(),
    cantidad: z.coerce.number().min(0).max(10_000_000),
  })).min(1).max(1000),
}).strict();

const SELECT_RECURSOS = `
  SELECT r.id, r.tipo, r.codigo, r.descripcion, r.unidad,
         r.rendimiento::float AS rendimiento, r.valor_unitario AS "valorUnitario",
         r.valor_total AS "valorTotal", r.categoria,
         c.codigo AS "apuCodigo", c.region AS "apuRegion", c.publicacion AS "apuPublicacion"
    FROM proyecto_presupuesto_recursos r
    LEFT JOIN proyecto_presupuesto_linea_apus c ON c.id = r.componente_apu_id
   WHERE r.linea_id = $1
   ORDER BY r.tipo, r.codigo, r.descripcion`;

async function lineaDelProyecto(db: Db | typeof pool, proyectoId: string, lineaId: string) {
  const { rows } = await db.query<{ id: string; clase: string }>(
    "SELECT id, clase FROM proyecto_presupuesto_lineas WHERE id = $1 AND proyecto_id = $2",
    [lineaId, proyectoId],
  );
  if (!rows[0]) throw new HttpError(404, "Línea presupuestal no encontrada en este proyecto");
  return rows[0];
}

/** El valor unitario del ítem pasa a ser la suma de sus insumos (costo directo). */
async function repreciarLinea(db: Db, proyectoId: string, lineaId: string) {
  await db.query(
    `UPDATE proyecto_presupuesto_lineas l
        SET valor_unitario = s.total, actualizado_en = now()
       FROM (SELECT COALESCE(SUM(valor_total), 0)::bigint AS total
               FROM proyecto_presupuesto_recursos WHERE linea_id = $1) s
      WHERE l.id = $1 AND s.total > 0`,
    [lineaId],
  );
  await sincronizarPresupuestoProyecto(proyectoId, db);
}

export const presupuestoApu = Router();

presupuestoApu.get(
  "/:proyectoId/apu-previas/insumos",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const q = z.string().trim().max(100).parse(String(req.query.q ?? ""));
    const tipo = z.enum(["", ...TIPOS]).parse(String(req.query.tipo ?? ""));
    // Dos fuentes: APU cargados en otros proyectos (o cargas personalizadas antiguas)
    // e insumos ya usados en ítems de otros proyectos. La publicación oficial INVIAS se
    // consulta aparte desde el selector de APU, por eso no se repite aquí.
    const { rows } = await pool.query(
      `WITH fuentes AS (
         SELECT r.tipo, r.codigo, r.descripcion, r.unidad, r.rendimiento::float AS rendimiento,
                r.valor_unitario AS "valorUnitario", r.categoria,
                a.codigo AS "apuCodigo", a.descripcion AS "apuDescripcion", a.unidad AS "apuUnidad",
                COALESCE(p.id, '') AS "proyectoId", COALESCE(p.nombre, a.publicacion) AS origen,
                a.actualizado_en AS fecha
           FROM catalogo_apu_recursos r
           JOIN catalogo_apu a ON a.id = r.apu_id
           LEFT JOIN proyectos p ON p.id = a.proyecto_id
          WHERE (a.proyecto_id IS NOT NULL AND a.proyecto_id <> $1)
             OR (a.proyecto_id IS NULL AND a.publicacion ILIKE 'Personalizado%')
         UNION ALL
         SELECT r.tipo, r.codigo, r.descripcion, r.unidad, r.rendimiento::float,
                r.valor_unitario, r.categoria,
                l.codigo, l.descripcion, l.unidad,
                p.id, p.nombre, r.creado_en
           FROM proyecto_presupuesto_recursos r
           JOIN proyecto_presupuesto_lineas l ON l.id = r.linea_id
           JOIN proyectos p ON p.id = l.proyecto_id
          WHERE l.proyecto_id <> $1
       )
       SELECT DISTINCT ON (tipo, lower(descripcion), lower(unidad), "valorUnitario") *
         FROM fuentes
        WHERE ($2 = '' OR tipo = $2)
          AND ($3 = '' OR descripcion ILIKE '%' || $3 || '%' OR codigo ILIKE '%' || $3 || '%'
               OR "apuDescripcion" ILIKE '%' || $3 || '%')
        ORDER BY tipo, lower(descripcion), lower(unidad), "valorUnitario", fecha DESC
        LIMIT 400`,
      [proyectoId, tipo, q],
    );
    res.json({ insumos: rows });
  }),
);

presupuestoApu.post(
  "/:proyectoId/presupuesto-contractual/:lineaId/insumos",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const lineaId = uuidSchema.parse(req.params.lineaId);
    const datos = agregarInsumosSchema.parse(req.body);
    await withTx(async (db) => {
      const linea = await lineaDelProyecto(db, proyectoId, lineaId);
      if (linea.clase !== "Item") throw new HttpError(400, "Solo los ítems llevan análisis de precio unitario.");
      for (const recurso of datos.recursos) {
        await db.query(
          `INSERT INTO proyecto_presupuesto_recursos
             (linea_id, componente_apu_id, tipo, codigo, descripcion, unidad, rendimiento, valor_unitario, categoria)
           VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, $8)`,
          [lineaId, recurso.tipo, recurso.codigo, recurso.descripcion, recurso.unidad,
            recurso.rendimiento, recurso.valorUnitario, recurso.categoria || "APU previas"],
        );
      }
      await repreciarLinea(db, proyectoId, lineaId);
    });
    const { rows: recursos } = await pool.query(SELECT_RECURSOS, [lineaId]);
    const lineas = await cargarLineasPresupuesto(proyectoId);
    res.status(201).json({ recursos, lineas });
  }),
);

presupuestoApu.delete(
  "/:proyectoId/presupuesto-contractual/:lineaId/insumos/:recursoId",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const lineaId = uuidSchema.parse(req.params.lineaId);
    const recursoId = uuidSchema.parse(req.params.recursoId);
    await withTx(async (db) => {
      await lineaDelProyecto(db, proyectoId, lineaId);
      const { rows: restantes } = await db.query<{ total: number }>(
        "SELECT count(*)::int AS total FROM proyecto_presupuesto_recursos WHERE linea_id = $1",
        [lineaId],
      );
      if ((restantes[0]?.total ?? 0) <= 1) {
        throw new HttpError(400, "El ítem debe conservar al menos un insumo. Elimina la línea si ya no aplica.");
      }
      const { rowCount } = await db.query(
        "DELETE FROM proyecto_presupuesto_recursos WHERE id = $1 AND linea_id = $2",
        [recursoId, lineaId],
      );
      if (!rowCount) throw new HttpError(404, "Insumo no encontrado");
      await repreciarLinea(db, proyectoId, lineaId);
    });
    const { rows: recursos } = await pool.query(SELECT_RECURSOS, [lineaId]);
    const lineas = await cargarLineasPresupuesto(proyectoId);
    res.json({ recursos, lineas });
  }),
);

/** Todos los insumos del proyecto con la cantidad total de cada uno (para la hoja "Presupuesto APU"). */
presupuestoApu.get(
  "/:proyectoId/presupuesto-apu/insumos",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const { rows } = await pool.query(
      `SELECT l.id AS "lineaId", l.codigo AS "itemCodigo", l.descripcion AS "itemDescripcion", l.unidad AS "itemUnidad",
              l.cantidad::float AS "itemCantidad",
              r.tipo, r.codigo, r.descripcion, r.unidad, r.rendimiento::float AS rendimiento,
              r.valor_unitario AS "valorUnitario", r.categoria
         FROM proyecto_presupuesto_recursos r
         JOIN proyecto_presupuesto_lineas l ON l.id = r.linea_id
        WHERE l.proyecto_id = $1
        ORDER BY l.posicion, l.codigo, r.tipo, r.descripcion`,
      [proyectoId],
    );
    res.json({ insumos: rows });
  }),
);

presupuestoApu.get(
  "/:proyectoId/presupuesto-ejecucion",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const { rows } = await pool.query(
      `SELECT e.linea_id AS "lineaId", e.fecha::text AS fecha, e.cantidad::float AS cantidad,
              e.observaciones, e.creado_por AS "creadoPor"
         FROM proyecto_presupuesto_ejecucion e
        WHERE e.proyecto_id = $1
        ORDER BY e.fecha, e.linea_id`,
      [proyectoId],
    );
    res.json({ cortes: rows });
  }),
);

presupuestoApu.post(
  "/:proyectoId/presupuesto-ejecucion",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const datos = ejecucionSchema.parse(req.body);
    const usuario = res.locals.usuario as UsuarioSesion | undefined;
    await withTx(async (db) => {
      const ids = datos.cantidades.map((c) => c.lineaId);
      const { rows } = await db.query<{ id: string }>(
        "SELECT id FROM proyecto_presupuesto_lineas WHERE proyecto_id = $1 AND id = ANY($2::uuid[])",
        [proyectoId, ids],
      );
      if (rows.length !== new Set(ids).size) {
        throw new HttpError(400, "Alguna partida no pertenece al presupuesto de este proyecto.");
      }
      for (const { lineaId, cantidad } of datos.cantidades) {
        if (cantidad === 0) {
          await db.query("DELETE FROM proyecto_presupuesto_ejecucion WHERE linea_id = $1 AND fecha = $2", [lineaId, datos.fecha]);
          continue;
        }
        await db.query(
          `INSERT INTO proyecto_presupuesto_ejecucion (proyecto_id, linea_id, fecha, cantidad, observaciones, creado_por)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (linea_id, fecha) DO UPDATE
             SET cantidad = EXCLUDED.cantidad, observaciones = EXCLUDED.observaciones,
                 creado_por = EXCLUDED.creado_por, creado_en = now()`,
          [proyectoId, lineaId, datos.fecha, cantidad, datos.observaciones, usuario?.nombre ?? ""],
        );
      }
    });
    res.status(201).json({ ok: true });
  }),
);
