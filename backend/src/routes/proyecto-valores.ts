import { clasesPermitidas } from "../proyectos/tipoContrato.js";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Router, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";
import { requierePermiso } from "../auth/permisos.js";
import type { UsuarioSesion } from "../auth/session.js";
import { pool, withTx, type Db } from "../db.js";
import { ah, HttpError } from "../http.js";
import { eliminarArchivo, guardarArchivo, servirArchivo } from "../lib/almacen.js";
import { carpetaSubidas } from "../lib/carpetas.js";
import { TASA_ADMINISTRACION_OBRA } from "../presupuesto/reglas.js";
import {
  actualizarValorProyectoSchema,
  crearValoresProyectoSchema,
} from "../proyecto-valores/modelos.js";
import { ProyectoValoresServicio } from "../proyecto-valores/servicio.js";

const servicio = (locals: { usuario?: unknown }) =>
  new ProyectoValoresServicio(locals.usuario as UsuarioSesion);

const proyectoIdSchema = z.string().trim().min(1);
const valorIdSchema = z.string().uuid("Valor inválido");

export const proyectoValores = Router();

// Contabilidad de obra, caja menor, soportes y Sociedad: solo administrador, licitador y contador.
proyectoValores.use("/:proyectoId/contabilidad-obra", requierePermiso("finanzas"));

const movimientoContableSchema = z.object({
  fecha: z.string().date(),
  clasificacion: z.string().trim().min(1).max(120),
  tercero: z.string().trim().max(240).default(""),
  actividad: z.string().trim().max(240).default(""),
  descripcion: z.string().trim().max(1000).default(""),
  ingresos: z.coerce.number().int().min(0).max(9_000_000_000).default(0),
  egresos: z.coerce.number().int().min(0).max(9_000_000_000).default(0),
  deudas: z.coerce.number().int().min(0).max(9_000_000_000).default(0),
  facturaElectronica: z.boolean().default(false),
  codigoFactura: z.string().trim().max(120).default(""),
  observaciones: z.string().trim().max(2000).default(""),
  esPrestamo: z.boolean().default(false),
  cargo: z.string().trim().max(240).default(""),
  periodo: z.string().trim().max(240).default(""),
  descripcionLaboral: z.string().trim().max(1000).default(""),
  fechaInicio: z.string().date().nullable().default(null),
  fechaFin: z.string().date().nullable().default(null),
  pagoExtra: z.coerce.number().int().min(0).max(9_000_000_000).default(0),
  lineaPresupuestoId: z.string().uuid().nullable().default(null),
  grupoApu: z.enum(["Material", "Equipo", "Mano de obra", "Transporte"]).nullable().default(null),
  insumoApu: z.string().trim().max(300).default(""),
  // Tipo de soporte del movimiento (además del PDF): factura electrónica, cuenta de cobro o recibo de caja menor.
  tipoSoporte: z.enum(["", "Factura electrónica", "Cuenta de cobro", "Recibo de caja menor"]).default(""),
}).strip().refine((m) => m.ingresos > 0 || m.egresos > 0 || m.deudas > 0, "Registra un ingreso, egreso o deuda mayor que cero.");

const nombreClase = (clase: string) => (clase === "Item" ? "Ítem APU" : clase === "Indirecto" ? "Indirecto" : "Otro");

proyectoValores.get(
  "/:proyectoId/contabilidad-obra",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const { rows: proyectos } = await pool.query("SELECT id, nombre FROM proyectos WHERE id = $1", [proyectoId]);
    if (!proyectos[0]) throw new HttpError(404, "Proyecto no encontrado");
    const { rows } = await pool.query(
      `SELECT m.id, m.fecha::text AS fecha, m.clasificacion, m.tercero, m.actividad, m.descripcion,
              m.ingresos::float AS ingresos, m.egresos::float AS egresos,
              m.deudas::float AS deudas, m.factura_electronica AS "facturaElectronica", m.codigo_factura AS "codigoFactura",
              m.observaciones, m.es_prestamo AS "esPrestamo", m.cargo, m.periodo,
              m.descripcion_laboral AS "descripcionLaboral", m.fecha_inicio::text AS "fechaInicio",
              m.fecha_fin::text AS "fechaFin", m.pago_extra::float AS "pagoExtra",
              m.linea_presupuesto_id AS "lineaPresupuestoId", m.grupo_apu AS "grupoApu", m.insumo_apu AS "insumoApu",
              m.numero_soporte AS "numeroSoporte", m.factura_nombre AS "facturaNombre", m.tipo_soporte AS "tipoSoporte",
              l.codigo AS "lineaPresupuestoCodigo", l.descripcion AS "lineaPresupuestoDescripcion"
         FROM proyecto_presupuesto_movimientos m
         LEFT JOIN proyecto_presupuesto_lineas l ON l.id=m.linea_presupuesto_id
        WHERE m.proyecto_id = $1 ORDER BY m.fecha, m.creado_en, m.id`,
      [proyectoId],
    );
    res.json({ proyecto: proyectos[0], movimientos: rows });
  }),
);

proyectoValores.post(
  "/:proyectoId/contabilidad-obra",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const datos = movimientoContableSchema.parse(req.body);
    if (datos.lineaPresupuestoId) {
      const { rows: lineas } = await pool.query(
        "SELECT id FROM proyecto_presupuesto_lineas WHERE id=$1 AND proyecto_id=$2",
        [datos.lineaPresupuestoId, proyectoId],
      );
      if (!lineas[0]) throw new HttpError(400, "La partida elegida no pertenece al presupuesto de este proyecto.");
    }
    const tipo = datos.ingresos > 0 && datos.egresos === 0 ? "Ingreso" : "Egreso";
    const valor = tipo === "Ingreso" ? datos.ingresos : datos.egresos;
    const { rows } = await pool.query(
      `INSERT INTO proyecto_presupuesto_movimientos
        (proyecto_id, fecha, clasificacion, tercero, actividad, descripcion, tipo, valor,
         factura_electronica, codigo_factura, observaciones, deudas, es_prestamo, cargo, periodo,
         descripcion_laboral, fecha_inicio, fecha_fin, pago_extra, ingresos, egresos, linea_presupuesto_id, grupo_apu, insumo_apu,
         tipo_soporte, numero_soporte)
       SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,
         COALESCE((SELECT MAX(numero_soporte) FROM proyecto_presupuesto_movimientos WHERE proyecto_id=$1), 0) + 1
        WHERE EXISTS (SELECT 1 FROM proyectos WHERE id=$1)
       RETURNING id, fecha::text AS fecha, clasificacion, tercero, actividad, descripcion,
         ingresos::float AS ingresos, egresos::float AS egresos,
         deudas::float AS deudas, factura_electronica AS "facturaElectronica", codigo_factura AS "codigoFactura",
         observaciones, es_prestamo AS "esPrestamo", cargo, periodo,
         descripcion_laboral AS "descripcionLaboral", fecha_inicio::text AS "fechaInicio",
         fecha_fin::text AS "fechaFin", pago_extra::float AS "pagoExtra",
         linea_presupuesto_id AS "lineaPresupuestoId", grupo_apu AS "grupoApu", insumo_apu AS "insumoApu",
         numero_soporte AS "numeroSoporte", factura_nombre AS "facturaNombre", tipo_soporte AS "tipoSoporte"`,
      [proyectoId, datos.fecha, datos.clasificacion, datos.tercero, datos.actividad, datos.descripcion,
        tipo, valor, datos.facturaElectronica || datos.tipoSoporte === "Factura electrónica", datos.codigoFactura, datos.observaciones, datos.deudas,
        datos.esPrestamo, datos.cargo, datos.periodo, datos.descripcionLaboral, datos.fechaInicio,
        datos.fechaFin, datos.pagoExtra, datos.ingresos, datos.egresos, datos.lineaPresupuestoId,
        datos.grupoApu, datos.lineaPresupuestoId ? datos.insumoApu : "", datos.tipoSoporte],
    );
    if (!rows[0]) throw new HttpError(404, "Proyecto no encontrado");
    res.status(201).json({ movimiento: rows[0] });
  }),
);

// Editar un movimiento ya registrado (mismos campos que al crearlo).
proyectoValores.patch(
  "/:proyectoId/contabilidad-obra/:movimientoId",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const movimientoId = valorIdSchema.parse(req.params.movimientoId);
    const datos = movimientoContableSchema.parse(req.body);
    if (datos.lineaPresupuestoId) {
      const { rows: lineas } = await pool.query(
        "SELECT id FROM proyecto_presupuesto_lineas WHERE id=$1 AND proyecto_id=$2",
        [datos.lineaPresupuestoId, proyectoId],
      );
      if (!lineas[0]) throw new HttpError(400, "La partida elegida no pertenece al presupuesto de este proyecto.");
    }
    const tipo = datos.ingresos > 0 && datos.egresos === 0 ? "Ingreso" : "Egreso";
    const valor = tipo === "Ingreso" ? datos.ingresos : datos.egresos;
    const { rows } = await pool.query(
      `UPDATE proyecto_presupuesto_movimientos SET
         fecha=$3, clasificacion=$4, tercero=$5, actividad=$6, descripcion=$7, tipo=$8, valor=$9,
         factura_electronica=$10, codigo_factura=$11, observaciones=$12, deudas=$13, es_prestamo=$14, cargo=$15,
         periodo=$16, descripcion_laboral=$17, fecha_inicio=$18, fecha_fin=$19, pago_extra=$20, ingresos=$21,
         egresos=$22, linea_presupuesto_id=$23, grupo_apu=$24, insumo_apu=$25, tipo_soporte=$26
       WHERE id=$1 AND proyecto_id=$2
       RETURNING id, fecha::text AS fecha, clasificacion, tercero, actividad, descripcion,
         ingresos::float AS ingresos, egresos::float AS egresos,
         deudas::float AS deudas, factura_electronica AS "facturaElectronica", codigo_factura AS "codigoFactura",
         observaciones, es_prestamo AS "esPrestamo", cargo, periodo,
         descripcion_laboral AS "descripcionLaboral", fecha_inicio::text AS "fechaInicio",
         fecha_fin::text AS "fechaFin", pago_extra::float AS "pagoExtra",
         linea_presupuesto_id AS "lineaPresupuestoId", grupo_apu AS "grupoApu", insumo_apu AS "insumoApu",
         numero_soporte AS "numeroSoporte", factura_nombre AS "facturaNombre", tipo_soporte AS "tipoSoporte"`,
      [movimientoId, proyectoId, datos.fecha, datos.clasificacion, datos.tercero, datos.actividad, datos.descripcion,
        tipo, valor, datos.facturaElectronica || datos.tipoSoporte === "Factura electrónica", datos.codigoFactura, datos.observaciones, datos.deudas,
        datos.esPrestamo, datos.cargo, datos.periodo, datos.descripcionLaboral, datos.fechaInicio,
        datos.fechaFin, datos.pagoExtra, datos.ingresos, datos.egresos, datos.lineaPresupuestoId,
        datos.grupoApu, datos.lineaPresupuestoId ? datos.insumoApu : "", datos.tipoSoporte],
    );
    if (!rows[0]) throw new HttpError(404, "Movimiento contable no encontrado");
    res.json({ movimiento: rows[0] });
  }),
);

proyectoValores.delete(
  "/:proyectoId/contabilidad-obra/:movimientoId",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const movimientoId = valorIdSchema.parse(req.params.movimientoId);
    const { rows } = await pool.query(
      "DELETE FROM proyecto_presupuesto_movimientos WHERE id=$1 AND proyecto_id=$2 RETURNING factura_ruta AS ruta",
      [movimientoId, proyectoId],
    );
    if (!rows[0]) throw new HttpError(404, "Movimiento contable no encontrado");
    await eliminarArchivo(rows[0].ruta, CARPETA_FACTURAS);
    res.json({ ok: true });
  }),
);

// PDF de la factura de un movimiento: subir (reemplaza la anterior), ver/descargar y quitar.
const CARPETA_FACTURAS = carpetaSubidas("facturas");
const subidaFactura = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, CARPETA_FACTURAS),
    filename: (_req, _file, cb) => cb(null, `${crypto.randomUUID()}.pdf`),
  }),
  limits: { fileSize: 4 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (path.extname(file.originalname).toLowerCase() !== ".pdf") return cb(new HttpError(400, "La factura debe ser un archivo PDF."));
    cb(null, true);
  },
});
const recibirFactura: RequestHandler = (req, res, next) => {
  subidaFactura.single("archivo")(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") return next(new HttpError(400, "El PDF supera el límite de 4 MB."));
    return next(err instanceof HttpError ? err : new HttpError(400, "No se pudo procesar el PDF."));
  });
};

proyectoValores.post(
  "/:proyectoId/contabilidad-obra/:movimientoId/factura",
  recibirFactura,
  ah(async (req, res) => {
    const archivo = req.file;
    try {
      const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
      const movimientoId = valorIdSchema.parse(req.params.movimientoId);
      if (!archivo) throw new HttpError(400, "Adjunta el PDF de la factura.");
      const { rows: actual } = await pool.query(
        "SELECT factura_ruta AS ruta FROM proyecto_presupuesto_movimientos WHERE id=$1 AND proyecto_id=$2",
        [movimientoId, proyectoId],
      );
      if (!actual[0]) throw new HttpError(404, "Movimiento contable no encontrado");
      const clave = await guardarArchivo(archivo, "facturas");
      await pool.query(
        "UPDATE proyecto_presupuesto_movimientos SET factura_ruta=$3, factura_nombre=$4, factura_mime='application/pdf' WHERE id=$1 AND proyecto_id=$2",
        [movimientoId, proyectoId, clave, archivo.originalname.slice(0, 250)],
      );
      if (actual[0].ruta && actual[0].ruta !== clave) await eliminarArchivo(actual[0].ruta, CARPETA_FACTURAS);
      res.status(201).json({ facturaNombre: archivo.originalname.slice(0, 250) });
    } catch (e) {
      if (archivo) await fs.promises.unlink(archivo.path).catch(() => undefined);
      throw e;
    }
  }),
);

proyectoValores.get(
  "/:proyectoId/contabilidad-obra/:movimientoId/factura",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const movimientoId = valorIdSchema.parse(req.params.movimientoId);
    const { rows } = await pool.query(
      `SELECT factura_ruta AS ruta, factura_nombre AS nombre, factura_mime AS mime
         FROM proyecto_presupuesto_movimientos WHERE id=$1 AND proyecto_id=$2`,
      [movimientoId, proyectoId],
    );
    if (!rows[0]?.ruta) throw new HttpError(404, "Este movimiento no tiene factura adjunta");
    await servirArchivo(res, {
      clave: rows[0].ruta,
      carpeta: CARPETA_FACTURAS,
      nombre: rows[0].nombre ?? "factura.pdf",
      mime: rows[0].mime ?? "application/pdf",
      descargar: req.query.descargar === "1",
    });
  }),
);

proyectoValores.delete(
  "/:proyectoId/contabilidad-obra/:movimientoId/factura",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const movimientoId = valorIdSchema.parse(req.params.movimientoId);
    const { rows } = await pool.query(
      `UPDATE proyecto_presupuesto_movimientos m SET factura_ruta=NULL, factura_nombre=NULL, factura_mime=NULL
         FROM (SELECT id, factura_ruta FROM proyecto_presupuesto_movimientos WHERE id=$1 AND proyecto_id=$2) anterior
        WHERE m.id = anterior.id
        RETURNING anterior.factura_ruta AS ruta`,
      [movimientoId, proyectoId],
    );
    if (!rows[0]) throw new HttpError(404, "Movimiento contable no encontrado");
    await eliminarArchivo(rows[0].ruta, CARPETA_FACTURAS);
    res.json({ ok: true });
  }),
);

const lineaPresupuestoSchema = z.object({
  codigo: z.string().trim().max(80).optional().default(""),
  codigoEdt: z.string().trim().max(80).optional().default(""),
  descripcion: z.string().trim().min(1).max(500),
  unidad: z.string().trim().max(40).optional().default(""),
  cantidad: z.coerce.number().min(0).max(1_000_000),
  valorUnitario: z.coerce.number().int().min(0).max(9_000_000_000),
  clase: z.enum(["Item", "Indirecto", "Otro"]),
  categoria: z.string().trim().max(120).optional().default(""),
  codigoApu: z.string().trim().max(80).optional().default(""),
  regionApu: z.string().trim().max(100).optional().default(""),
  actividadEdtId: z.string().uuid().nullable().optional(),
  apuIds: z.array(z.string().uuid()).max(1).optional().default([]),
  tiposRecursoApu: z.array(z.enum(["Equipo", "Mano de obra", "Material", "Transporte"])).max(4).optional().default([]),
}).strict();

const importarPresupuestoContractualSchema = z.object({
  fuente: z.string().trim().min(1).max(500),
  lineas: z.array(z.object({
    codigo: z.string().trim().max(80).default(""),
    sector: z.string().trim().max(80).default(""),
    clase: z.enum(["Item", "Otro"]).default("Item"),
    categoria: z.string().trim().max(120).default("Presupuesto contractual"),
    descripcion: z.string().trim().min(1).max(500),
    unidad: z.string().trim().max(40).default(""),
    cantidad: z.coerce.number().positive().max(1_000_000),
    valorUnitario: z.coerce.number().int().positive().max(9_000_000_000),
  })).min(1).max(1000),
}).strict();

const recursoApuImportSchema = z.object({
  tipo: z.enum(["Equipo", "Mano de obra", "Material", "Transporte"]),
  codigo: z.string().trim().max(100).default(""),
  descripcion: z.string().trim().min(1).max(1500),
  unidad: z.string().trim().max(40).default(""),
  rendimiento: z.coerce.number().min(0).max(1_000_000),
  valorUnitario: z.coerce.number().int().min(0).max(9_000_000_000),
  categoria: z.string().trim().max(160).default(""),
});

const apuImportSchema = z.object({
  codigo: z.string().trim().min(1).max(80),
  descripcion: z.string().trim().min(1).max(4000),
  unidad: z.string().trim().max(40).default(""),
  valorUnitario: z.coerce.number().int().min(0).max(9_000_000_000),
  hojaFuente: z.string().trim().max(120).default(""),
  recursos: z.array(recursoApuImportSchema).max(100).default([]),
});

const importarApuSchema = z.object({
  region: z.string().trim().min(1).max(100),
  // APU subidos desde un proyecto quedan ligados a él; sin proyecto van al catálogo general.
  proyectoId: z.string().trim().min(1).max(60).nullable().optional().default(null),
  publicacion: z.string().trim().min(1).max(200),
  archivoFuente: z.string().trim().min(1).max(500),
  apus: z.array(apuImportSchema).min(1).max(50),
}).strict().refine((datos) => datos.publicacion !== "2026-I", "No se puede sobrescribir la publicación INVIAS oficial.");

export const cargarLineasPresupuesto = async (proyectoId: string) => {
  const { rows } = await pool.query(
    `SELECT l.id, l.proyecto_id AS "proyectoId", l.codigo, l.edt_actividad_id AS "actividadEdtId",
            COALESCE(e.actividad, l.codigo_edt) AS "codigoEdt", e.actividad AS "actividadEdtNombre", l.descripcion,
            l.unidad, l.cantidad::float AS cantidad, l.valor_unitario AS "valorUnitario",
            l.valor_total AS "valorTotal", l.clase, l.categoria, l.codigo_apu AS "codigoApu",
            l.region_apu AS "regionApu", l.fuente,
            COALESCE(apus.items, '[]'::json) AS apus
       FROM proyecto_presupuesto_lineas l
       LEFT JOIN edt_actividades e ON e.id = l.edt_actividad_id
       LEFT JOIN LATERAL (
         SELECT json_agg(json_build_object('id',x.id,'codigo',x.codigo,'region',x.region,
                    'publicacion',x.publicacion,'descripcion',x.descripcion,'unidad',x.unidad,
                    'valorUnitario',x.valor_unitario) ORDER BY x.secuencia) AS items
           FROM proyecto_presupuesto_linea_apus x WHERE x.linea_id = l.id
       ) apus ON true
      WHERE l.proyecto_id = $1 AND l.clase <> 'Actividad EDT'
      ORDER BY l.posicion, l.codigo, l.descripcion`,
    [proyectoId],
  );
  return rows;
};

export const sincronizarPresupuestoProyecto = async (proyectoId: string, db: Db | typeof pool = pool) => {
  await db.query(`
    UPDATE proyectos p
       SET presupuesto = COALESCE((
         SELECT SUM(l.valor_total)
           FROM proyecto_presupuesto_lineas l
          WHERE l.proyecto_id = p.id
            AND l.clase <> 'Actividad EDT'
            AND (p.tipo_contrato = 'Obra' OR l.clase IN ('Indirecto', 'Otro'))
       ), 0) + CASE WHEN p.tipo_contrato = 'Obra' THEN COALESCE((
         SELECT ROUND(SUM(l.valor_total) * $2 / 100.0)::bigint
           FROM proyecto_presupuesto_lineas l
          WHERE l.proyecto_id = p.id AND l.clase = 'Item'
       ), 0) ELSE 0 END
     WHERE p.id = $1
  `, [proyectoId, TASA_ADMINISTRACION_OBRA]);
};

proyectoValores.get(
  "/catalogo/apu",
  ah(async (req, res) => {
    const region = z.string().trim().max(100).parse(String(req.query.region ?? ""));
    const busqueda = z.string().trim().max(100).parse(String(req.query.q ?? ""));
    const proyectoId = z.string().trim().max(60).parse(String(req.query.proyectoId ?? ""));
    // Catálogo general de la región + APU propios del proyecto (cualquier región).
    // Los APU de otros proyectos no se mezclan: se consultan en "APU previas".
    const { rows } = await pool.query(
      `SELECT a.id, a.region, a.codigo, a.descripcion, a.unidad,
              a.valor_unitario AS "valorUnitario", a.publicacion,
              a.proyecto_id AS "proyectoId",
              count(r.id)::int AS "totalRecursos",
              (a.valor_unitario > 0 AND count(r.id) > 0) AS disponible
         FROM catalogo_apu a
         LEFT JOIN catalogo_apu_recursos r ON r.apu_id = a.id
        WHERE ((a.proyecto_id IS NULL AND ($1 = '' OR a.region = $1))
               OR ($3 <> '' AND a.proyecto_id = $3))
          AND ($2 = '' OR a.codigo ILIKE '%' || $2 || '%' OR a.descripcion ILIKE '%' || $2 || '%')
        GROUP BY a.id
        ORDER BY (a.proyecto_id IS NULL), a.codigo
        LIMIT 1500`,
      [region, busqueda, proyectoId],
    );
    res.json({ apus: rows });
  }),
);

proyectoValores.get(
  "/catalogo/apu/:apuId",
  ah(async (req, res) => {
    const apuId = valorIdSchema.parse(req.params.apuId);
    const { rows: apus } = await pool.query(
      `SELECT id, region, codigo, descripcion, unidad, valor_unitario AS "valorUnitario", publicacion
         FROM catalogo_apu WHERE id = $1`,
      [apuId],
    );
    if (!apus[0]) throw new HttpError(404, "APU no encontrado");
    const { rows: recursos } = await pool.query(
      `SELECT id, tipo, codigo, descripcion, unidad, rendimiento::float AS rendimiento,
              valor_unitario AS "valorUnitario", valor_total AS "valorTotal", categoria
         FROM catalogo_apu_recursos WHERE apu_id = $1 ORDER BY tipo, posicion`,
      [apuId],
    );
    res.json({ apu: apus[0], recursos });
  }),
);

proyectoValores.post(
  "/catalogo/apu/importar",
  ah(async (req, res) => {
    const datos = importarApuSchema.parse(req.body);
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      if (datos.proyectoId) {
        const { rows: existe } = await db.query("SELECT id FROM proyectos WHERE id = $1", [datos.proyectoId]);
        if (!existe.length) throw new HttpError(404, "Proyecto no encontrado");
      }
      const params: unknown[] = [];
      const values = datos.apus.map((apu) => {
        const offset = params.length;
        params.push(datos.region, apu.codigo, apu.descripcion, apu.unidad, apu.valorUnitario,
          datos.publicacion, datos.archivoFuente, apu.hojaFuente, datos.proyectoId);
        return `($${offset+1},$${offset+2},$${offset+3},$${offset+4},$${offset+5},$${offset+6},$${offset+7},$${offset+8},$${offset+9})`;
      });
      const { rows } = await db.query(
        `INSERT INTO catalogo_apu (region,codigo,descripcion,unidad,valor_unitario,publicacion,archivo_fuente,hoja_fuente,proyecto_id)
         VALUES ${values.join(",")}
         ON CONFLICT (region,codigo,publicacion) DO UPDATE SET descripcion=EXCLUDED.descripcion,
           unidad=EXCLUDED.unidad,valor_unitario=EXCLUDED.valor_unitario,archivo_fuente=EXCLUDED.archivo_fuente,
           hoja_fuente=EXCLUDED.hoja_fuente,actualizado_en=now()
         RETURNING id,codigo`,
        params,
      );
      const apuIds = rows.map((row) => row.id);
      const idPorCodigo = new Map(rows.map((row) => [row.codigo, row.id]));
      await db.query("DELETE FROM catalogo_apu_recursos WHERE apu_id = ANY($1::uuid[])", [apuIds]);
      const recursos = datos.apus.flatMap((apu) => apu.recursos.map((recurso, indice) => ({
        ...recurso, apuId: idPorCodigo.get(apu.codigo), posicion: indice + 1,
      })));
      for (let inicio = 0; inicio < recursos.length; inicio += 1000) {
        const lote = recursos.slice(inicio, inicio + 1000);
        const recursoParams: unknown[] = [];
        const tuples = lote.map((recurso) => {
          const offset = recursoParams.length;
          recursoParams.push(recurso.apuId, recurso.tipo, recurso.codigo, recurso.descripcion,
            recurso.unidad, recurso.rendimiento, recurso.valorUnitario, recurso.categoria, recurso.posicion);
          return `($${offset+1},$${offset+2},$${offset+3},$${offset+4},$${offset+5},$${offset+6},$${offset+7},$${offset+8},$${offset+9})`;
        });
        await db.query(
          `INSERT INTO catalogo_apu_recursos (apu_id,tipo,codigo,descripcion,unidad,rendimiento,valor_unitario,categoria,posicion)
           VALUES ${tuples.join(",")}`,
          recursoParams,
        );
      }
      await db.query("COMMIT");
      res.status(201).json({ importados: datos.apus.length, recursos: recursos.length, region: datos.region, publicacion: datos.publicacion });
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
  }),
);

proyectoValores.get(
  "/:proyectoId/presupuesto-contractual",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const { rows: proyectos } = await pool.query(
      "SELECT id, nombre, tipo_contrato AS \"tipoContrato\" FROM proyectos WHERE id = $1",
      [proyectoId],
    );
    const proyecto = proyectos[0];
    if (!proyecto) throw new HttpError(404, "Proyecto no encontrado");
    const lineas = await cargarLineasPresupuesto(proyectoId);
    const totalPorClase = lineas.reduce<Record<string, number>>((suma, linea) => {
      suma[linea.clase] = (suma[linea.clase] ?? 0) + Number(linea.valorTotal);
      return suma;
    }, {});
    const costoDirecto = totalPorClase.Item ?? 0;
    const administracion = proyecto.tipoContrato === "Obra"
      ? Math.round((costoDirecto * TASA_ADMINISTRACION_OBRA) / 100)
      : 0;
    const total = proyecto.tipoContrato === "Obra"
      ? costoDirecto + administracion + (totalPorClase.Indirecto ?? 0) + (totalPorClase.Otro ?? 0)
      : (totalPorClase.Indirecto ?? 0) + (totalPorClase.Otro ?? 0);
    res.json({ proyecto, lineas, totalPorClase, tasaAdministracion: TASA_ADMINISTRACION_OBRA, administracion, total });
  }),
);

proyectoValores.get(
  "/:proyectoId/presupuesto-contractual/:lineaId/recursos",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const lineaId = valorIdSchema.parse(req.params.lineaId);
    const { rows } = await pool.query(
      `SELECT r.id, r.tipo, r.codigo, r.descripcion, r.unidad,
              r.rendimiento::float AS rendimiento, r.valor_unitario AS "valorUnitario",
              r.valor_total AS "valorTotal", r.categoria,
              c.codigo AS "apuCodigo", c.region AS "apuRegion", c.publicacion AS "apuPublicacion"
         FROM proyecto_presupuesto_recursos r
         JOIN proyecto_presupuesto_lineas l ON l.id = r.linea_id
         LEFT JOIN proyecto_presupuesto_linea_apus c ON c.id = r.componente_apu_id
        WHERE l.id = $1 AND l.proyecto_id = $2
        ORDER BY r.tipo, r.codigo`,
      [lineaId, proyectoId],
    );
    res.json({ recursos: rows });
  }),
);

proyectoValores.post(
  "/:proyectoId/presupuesto-contractual/importar",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const datos = importarPresupuestoContractualSchema.parse(req.body);
    await withTx(async (db) => {
      const { rows: proyectos } = await db.query("SELECT id, tipo_contrato AS \"tipoContrato\" FROM proyectos WHERE id=$1", [proyectoId]);
      if (!proyectos.length) throw new HttpError(404, "Proyecto no encontrado");
      const permitidas = clasesPermitidas(proyectos[0].tipoContrato);
      const ajena = datos.lineas.find((linea) => !permitidas.includes(linea.clase));
      if (ajena) throw new HttpError(400, `Un contrato de ${proyectos[0].tipoContrato} solo admite líneas ${permitidas.map(nombreClase).join(" e ")}.`);
      const { rows: existentes } = await db.query(
        "SELECT id FROM proyecto_presupuesto_lineas WHERE proyecto_id=$1 AND fuente=$2 LIMIT 1",
        [proyectoId, datos.fuente],
      );
      if (existentes.length) throw new HttpError(409, "Este archivo ya se importó a este presupuesto.");
      for (const linea of datos.lineas) {
        await db.query(
          `INSERT INTO proyecto_presupuesto_lineas
            (proyecto_id,codigo,codigo_edt,descripcion,unidad,cantidad,valor_unitario,
            clase,categoria,fuente,posicion)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
             (SELECT COALESCE(MAX(posicion),0)+1 FROM proyecto_presupuesto_lineas WHERE proyecto_id=$1))`,
          [proyectoId, linea.codigo, linea.sector, linea.descripcion, linea.unidad,
            linea.cantidad, Math.round(linea.valorUnitario), linea.clase, linea.categoria, datos.fuente],
        );
      }
      await sincronizarPresupuestoProyecto(proyectoId, db);
    });
    res.status(201).json({ importadas: datos.lineas.length, lineas: await cargarLineasPresupuesto(proyectoId) });
  }),
);

proyectoValores.post(
  "/:proyectoId/presupuesto-contractual",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const datos = lineaPresupuestoSchema.parse(req.body);
    const { rows: existe } = await pool.query("SELECT id, tipo_contrato AS \"tipoContrato\" FROM proyectos WHERE id = $1", [proyectoId]);
    if (!existe.length) throw new HttpError(404, "Proyecto no encontrado");
    const permitidas = clasesPermitidas(existe[0].tipoContrato);
    if (!permitidas.includes(datos.clase)) {
      throw new HttpError(400, `Un contrato de ${existe[0].tipoContrato} solo admite líneas ${permitidas.map(nombreClase).join(" e ")}.`);
    }
    const lineaId = await withTx(async (db) => {
      const actividad = datos.actividadEdtId
        ? (await db.query<{ id: string; nombre: string }>(
            "SELECT id, actividad AS nombre FROM edt_actividades WHERE id = $1 AND proyecto_id = $2",
            [datos.actividadEdtId, proyectoId],
          )).rows[0]
        : null;
      if (datos.actividadEdtId && !actividad) throw new HttpError(400, "La actividad EDT elegida no pertenece a este proyecto.");

      const apus: Array<{ id: string; codigo: string; region: string; publicacion: string; descripcion: string; unidad: string; valorUnitario: number }> = [];
      if (datos.apuIds.length) {
        if (datos.clase !== "Item") throw new HttpError(400, "Solo los items pueden llevar analisis APU.");
        if (datos.apuIds.length !== 1) throw new HttpError(400, "Selecciona un solo APU para el item.");
        if (!datos.tiposRecursoApu.length) throw new HttpError(400, "Selecciona al menos un grupo de recursos del APU.");
        if (new Set(datos.tiposRecursoApu).size !== datos.tiposRecursoApu.length) throw new HttpError(400, "Hay grupos de recursos repetidos.");
        const { rows } = await db.query(
          `SELECT id, codigo, region, publicacion, descripcion, unidad,
                  valor_unitario AS "valorUnitario"
             FROM catalogo_apu WHERE id = ANY($1::uuid[])`,
          [datos.apuIds],
        );
        const apu = rows[0];
        if (!apu) throw new HttpError(400, "El APU seleccionado ya no esta en el catalogo.");
        apus.push(apu);
      } else if (datos.tiposRecursoApu.length) {
        throw new HttpError(400, "Selecciona un APU antes de elegir sus grupos de recursos.");
      }
      let precioUnitario = datos.valorUnitario;
      if (apus[0]) {
        const todosLosRecursos = ["Equipo", "Mano de obra", "Material", "Transporte"];
        const gruposCompletos = todosLosRecursos.every((tipo) => datos.tiposRecursoApu.includes(tipo as typeof datos.tiposRecursoApu[number]));
        const { rows: subtotales } = await db.query<{ tipo: string; valor: string | number }>(
          `SELECT tipo, COALESCE(SUM(valor_total), 0)::bigint AS valor
             FROM catalogo_apu_recursos WHERE apu_id=$1 AND tipo=ANY($2::text[]) GROUP BY tipo`,
          [apus[0].id, datos.tiposRecursoApu],
        );
        const sumaRecursos = subtotales.reduce((suma, fila) => suma + Number(fila.valor), 0);
        precioUnitario = gruposCompletos && Number(apus[0].valorUnitario) > 0 ? Number(apus[0].valorUnitario) : sumaRecursos;
        if (precioUnitario <= 0) throw new HttpError(400, "Los grupos seleccionados no tienen recursos con precio en este APU.");
      }
      const { rows } = await db.query(
        `INSERT INTO proyecto_presupuesto_lineas
          (proyecto_id, edt_actividad_id, codigo, codigo_edt, descripcion, unidad, cantidad, valor_unitario,
           clase, categoria, codigo_apu, region_apu, fuente, posicion)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,
           (SELECT COALESCE(MAX(posicion), 0) + 1 FROM proyecto_presupuesto_lineas WHERE proyecto_id=$1))
         RETURNING id`,
        [proyectoId, actividad?.id ?? null, datos.codigo, actividad?.nombre ?? datos.codigoEdt,
          datos.descripcion, datos.unidad, datos.cantidad, precioUnitario, datos.clase, datos.categoria,
          apus[0]?.codigo ?? datos.codigoApu, apus[0]?.region ?? datos.regionApu,
          apus.length ? apus[0].publicacion : "Manual"],
      );
      for (const [indice, apu] of apus.entries()) {
        const { rows: componenteRows } = await db.query(
          `INSERT INTO proyecto_presupuesto_linea_apus
            (linea_id, apu_id, secuencia, codigo, region, publicacion, descripcion, unidad, valor_unitario)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
          [rows[0].id, apu.id, indice + 1, apu.codigo, apu.region, apu.publicacion,
            apu.descripcion, apu.unidad, apu.valorUnitario],
        );
        await db.query(
          `INSERT INTO proyecto_presupuesto_recursos
            (linea_id, componente_apu_id, tipo, codigo, descripcion, unidad, rendimiento, valor_unitario, categoria)
           SELECT $1, $2, tipo, codigo, descripcion, unidad, rendimiento, valor_unitario, categoria
             FROM catalogo_apu_recursos WHERE apu_id = $3 AND tipo=ANY($4::text[])`,
          [rows[0].id, componenteRows[0].id, apu.id, datos.tiposRecursoApu],
        );
      }
      await sincronizarPresupuestoProyecto(proyectoId, db);
      return rows[0].id as string;
    });
    res.status(201).json({ linea: (await cargarLineasPresupuesto(proyectoId)).find((linea) => linea.id === lineaId) });
  }),
);

proyectoValores.delete(
  "/:proyectoId/presupuesto-contractual/:lineaId",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const lineaId = valorIdSchema.parse(req.params.lineaId);
    await withTx(async (db) => {
      const { rowCount } = await db.query(
        "DELETE FROM proyecto_presupuesto_lineas WHERE id = $1 AND proyecto_id = $2",
        [lineaId, proyectoId],
      );
      if (!rowCount) throw new HttpError(404, "Línea presupuestal no encontrada");
      await sincronizarPresupuestoProyecto(proyectoId, db);
    });
    const lineas = await cargarLineasPresupuesto(proyectoId);
    res.json({ ok: true, lineas });
  }),
);

proyectoValores.get(
  "/:proyectoId/valores",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    res.json(await servicio(res.locals).listar(proyectoId));
  }),
);

proyectoValores.post(
  "/:proyectoId/valores",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const datos = crearValoresProyectoSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crear(proyectoId, datos));
  }),
);

proyectoValores.patch(
  "/:proyectoId/valores/:valorId",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const valorId = valorIdSchema.parse(req.params.valorId);
    const datos = actualizarValorProyectoSchema.parse(req.body);
    res.json(await servicio(res.locals).actualizar(proyectoId, valorId, datos));
  }),
);

proyectoValores.delete(
  "/:proyectoId/valores/:valorId",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const valorId = valorIdSchema.parse(req.params.valorId);
    res.json(await servicio(res.locals).eliminar(proyectoId, valorId));
  }),
);
