import { Router } from "express";
import { z } from "zod";
import { pool } from "../db.js";
import { ah } from "../http.js";

/**
 * Contabilidad general (sección del contador): toda la contabilidad de obra de todos los
 * proyectos en un solo lugar. Solo lectura: los movimientos se registran en cada proyecto.
 * Se monta con requierePermiso("finanzas").
 */
export const contabilidad = Router();

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();
const filtrosSchema = z.object({ desde: fecha, hasta: fecha, proyectoId: z.string().trim().max(80).optional() });

contabilidad.get(
  "/resumen",
  ah(async (req, res) => {
    const { desde, hasta, proyectoId } = filtrosSchema.parse(req.query);
    const valores: unknown[] = [];
    const filtros: string[] = [];
    if (desde) {
      valores.push(desde);
      filtros.push(`m.fecha >= $${valores.length}::date`);
    }
    if (hasta) {
      valores.push(hasta);
      filtros.push(`m.fecha <= $${valores.length}::date`);
    }
    if (proyectoId) {
      valores.push(proyectoId);
      filtros.push(`m.proyecto_id = $${valores.length}`);
    }
    const donde = filtros.length ? `WHERE ${filtros.join(" AND ")}` : "";

    const { rows: movimientos } = await pool.query(
      `SELECT m.id, m.proyecto_id AS "proyectoId", p.nombre AS "proyectoNombre", m.fecha::text AS fecha,
              m.clasificacion, m.tercero, m.actividad, m.descripcion,
              m.ingresos::float AS ingresos, m.egresos::float AS egresos, m.deudas::float AS deudas,
              m.es_prestamo AS "esPrestamo", m.grupo_apu AS "grupoApu", m.insumo_apu AS "insumoApu",
              m.codigo_factura AS "codigoFactura", m.numero_soporte AS "numeroSoporte",
              m.tipo_soporte AS "tipoSoporte", m.factura_nombre AS "facturaNombre", m.observaciones,
              l.clase AS "claseLinea", l.codigo AS "lineaCodigo", l.descripcion AS "lineaDescripcion"
         FROM proyecto_presupuesto_movimientos m
         JOIN proyectos p ON p.id = m.proyecto_id
         LEFT JOIN proyecto_presupuesto_lineas l ON l.id = m.linea_presupuesto_id
         ${donde}
        ORDER BY m.fecha DESC, m.creado_en DESC`,
      valores,
    );

    const filtroDesembolsos = filtros.map((f) => f.replace(/\bm\./g, "d."));
    const { rows: desembolsos } = await pool.query(
      `SELECT d.id, d.proyecto_id AS "proyectoId", p.nombre AS "proyectoNombre", d.fecha::text AS fecha,
              d.concepto, d.valor::float AS valor, d.clase, d.numero_acta AS "numeroActa"
         FROM desembolsos d JOIN proyectos p ON p.id = d.proyecto_id
         ${filtroDesembolsos.length ? `WHERE ${filtroDesembolsos.join(" AND ")}` : ""}
        ORDER BY d.fecha DESC`,
      valores,
    );

    const { rows: proyectos } = await pool.query(
      `SELECT id, nombre, tipo_contrato AS "tipoContrato", estado, presupuesto::float AS presupuesto
         FROM proyectos ${proyectoId ? "WHERE id = $1" : ""} ORDER BY nombre`,
      proyectoId ? [proyectoId] : [],
    );

    // Totales por proyecto: los desembolsos de la entidad entran como ingreso (igual que en cada proyecto).
    const porProyecto = new Map(
      proyectos.map((p) => [
        p.id as string,
        { ...p, ingresos: 0, egresos: 0, deudas: 0, desembolsado: 0, movimientos: 0, sinSoporte: 0 },
      ]),
    );
    for (const m of movimientos) {
      const fila = porProyecto.get(m.proyectoId);
      if (!fila) continue;
      fila.ingresos += m.ingresos;
      fila.egresos += m.egresos;
      fila.deudas += m.deudas;
      fila.movimientos += 1;
      if (m.egresos > 0 && !m.facturaNombre && !m.tipoSoporte) fila.sinSoporte += 1;
    }
    for (const d of desembolsos) {
      const fila = porProyecto.get(d.proyectoId);
      if (fila && d.clase === "Desembolso") fila.desembolsado += d.valor;
    }
    const resumen = [...porProyecto.values()].map((p) => ({
      ...p,
      saldo: p.ingresos + p.desembolsado - p.egresos,
    }));

    res.json({ proyectos: resumen, movimientos, desembolsos });
  }),
);
