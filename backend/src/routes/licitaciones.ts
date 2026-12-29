import crypto from "node:crypto";
import { esAdministrativo, requierePermiso } from "../auth/permisos.js";
import fs from "node:fs";
import path from "node:path";
import { Router, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";
import { EXTENSIONES } from "../archivos/modelos.js";
import type { UsuarioSesion } from "../auth/session.js";
import { pool } from "../db.js";
import { ah, HttpError } from "../http.js";
import {
  archivoDirectoSchema,
  eliminarArchivo,
  guardarArchivo,
  servirArchivo,
  verificarSubidaDirecta,
} from "../lib/almacen.js";
import { carpetaSubidas } from "../lib/carpetas.js";
import {
  archivoMetaSchema,
  cambiosCarpetaSchema,
  carpetaSchema,
  MODALIDADES,
  nombreConFecha,
  ROLES_PERSONAL,
  SECCIONES,
  SMMLV,
  smmlvDelAnio,
  TIPOS_CONTRATISTA,
  type Carpeta,
  type Seccion,
} from "../licitaciones/modelos.js";

/**
 * Carpetas y licitaciones: todo lo necesario para armar propuestas.
 * Dos raíces: "Documentos personales" (una carpeta por persona, con rol) y
 * "Experiencia de contratación" (una carpeta por contrato, por modalidad, con cuantía en SMMLV).
 */
export const licitaciones = Router();
// Armar propuestas es del permiso «licitar» (administrador y licitador).
licitaciones.use(requierePermiso("licitar"));

const CARPETA_ARCHIVOS = carpetaSubidas("licitaciones");
const idSchema = z.string().uuid("Identificador inválido");
const usuarioDe = (locals: Record<string, unknown>) => locals.usuario as UsuarioSesion;

const CAMPOS_CARPETA = `
  c.id, c.seccion, c.padre_id AS "padreId", c.numero, c.nombre,
  c.apellidos, c.nombres, c.rol, c.modalidad, c.tipo_contratista AS "tipoContratista",
  c.contratista, c.apodo, c.lugar, c.entidad, c.numero_contrato AS "numeroContrato", c.objeto,
  c.valor_contrato::float8 AS "valorContrato",
  to_char(c.fecha_terminacion, 'YYYY-MM-DD') AS "fechaTerminacion",
  c.smmlv::float8 AS smmlv,
  (SELECT COUNT(*)::int FROM licitacion_archivos a WHERE a.carpeta_id = c.id) AS archivos,
  c.creado_por AS "creadoPor", c.creado_en AS "creadoEn"
`;

const CAMPOS_ARCHIVO = `
  a.id, a.carpeta_id AS "carpetaId", a.nombre, a.nombre_original AS "nombreOriginal",
  to_char(a.fecha_documento, 'YYYY-MM-DD') AS "fechaDocumento", a.mime, a.tamano::float8 AS tamano,
  a.creado_en AS "creadoEn", u.nombre AS "subidoPor"
`;

/** Agrega la cuantía en SMMLV: valor del contrato ÷ SMMLV del año de terminación. */
function conCuantia(carpeta: Carpeta) {
  const anio = carpeta.fechaTerminacion ? Number(carpeta.fechaTerminacion.slice(0, 4)) : null;
  const smmlvAplicado = carpeta.smmlv ?? smmlvDelAnio(anio);
  const cuantiaSmmlv =
    carpeta.valorContrato != null && smmlvAplicado ? Math.round((carpeta.valorContrato / smmlvAplicado) * 100) / 100 : null;
  return { ...carpeta, anioTerminacion: anio, smmlvAplicado, cuantiaSmmlv };
}

/** Nombre visible: "Apellidos Nombres" para personas, "Apodo – Lugar" para experiencias. */
function nombreVisible(seccion: Seccion, esRaiz: boolean, datos: Record<string, unknown>) {
  const t = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  if (esRaiz && seccion === "personales") {
    return [t(datos.apellidos), t(datos.nombres)].filter(Boolean).join(" ") || t(datos.nombre);
  }
  if (esRaiz && seccion === "experiencia") {
    return [t(datos.apodo), t(datos.lugar)].filter(Boolean).join(" – ") || t(datos.nombre);
  }
  return t(datos.nombre);
}

/** Siguiente número de la secuencia: 0.1, 0.2… en la raíz; 0.1.1, 0.1.2… dentro de una carpeta. */
async function siguienteNumero(seccion: Seccion, padre: Carpeta | null, modalidad: string | null) {
  const { rows } = padre
    ? await pool.query<{ numero: string }>("SELECT numero FROM licitacion_carpetas WHERE padre_id = $1", [padre.id])
    : await pool.query<{ numero: string }>(
        `SELECT numero FROM licitacion_carpetas
          WHERE seccion = $1 AND padre_id IS NULL AND ($2::text IS NULL OR modalidad = $2)`,
        [seccion, seccion === "experiencia" ? modalidad : null],
      );
  const prefijo = padre ? `${padre.numero}.` : "0.";
  let mayor = 0;
  for (const { numero } of rows) {
    if (!numero.startsWith(prefijo)) continue;
    const resto = Number(numero.slice(prefijo.length).split(".")[0]);
    if (Number.isFinite(resto) && resto > mayor) mayor = resto;
  }
  return `${prefijo}${mayor + 1}`;
}

async function cargarCarpeta(id: string): Promise<Carpeta> {
  const { rows } = await pool.query<Carpeta>(`SELECT ${CAMPOS_CARPETA} FROM licitacion_carpetas c WHERE c.id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, "Carpeta no encontrada");
  return rows[0];
}

function exigirPermisoBorrar(usuario: UsuarioSesion, creadoPor: string | null) {
  if (!esAdministrativo(usuario) && creadoPor !== usuario.id) {
    throw new HttpError(403, "Solo quien lo creó o un administrador puede eliminarlo.");
  }
}

licitaciones.get("/catalogos", (_req, res) => {
  res.json({ roles: ROLES_PERSONAL, modalidades: MODALIDADES, tiposContratista: TIPOS_CONTRATISTA, smmlv: SMMLV });
});

licitaciones.get(
  "/carpetas",
  ah(async (req, res) => {
    const seccion = z.enum(SECCIONES).parse(req.query.seccion);
    const { rows } = await pool.query<Carpeta>(
      `SELECT ${CAMPOS_CARPETA} FROM licitacion_carpetas c WHERE c.seccion = $1
        ORDER BY string_to_array(c.numero, '.')::int[], c.nombre`,
      [seccion],
    );
    res.json({ carpetas: rows.map(conCuantia) });
  }),
);

licitaciones.post(
  "/carpetas",
  ah(async (req, res) => {
    const datos = carpetaSchema.parse(req.body);
    const padre = datos.padreId ? await cargarCarpeta(datos.padreId) : null;
    if (padre && padre.seccion !== datos.seccion) throw new HttpError(400, "La carpeta padre es de otra sección.");
    const esRaiz = !padre;

    if (esRaiz && datos.seccion === "personales" && (!datos.apellidos || !datos.nombres)) {
      throw new HttpError(400, "Escribe los apellidos y el nombre de la persona.");
    }
    if (esRaiz && datos.seccion === "experiencia") {
      if (!datos.modalidad) throw new HttpError(400, "Elige si la experiencia es de obra, interventoría o consultoría.");
      if (!datos.apodo) throw new HttpError(400, "Escribe el apodo de la experiencia.");
    }
    const nombre = nombreVisible(datos.seccion, esRaiz, datos);
    if (!nombre) throw new HttpError(400, "Escribe el nombre de la carpeta.");

    const modalidad = esRaiz ? datos.modalidad : padre?.modalidad ?? null;
    const numero = await siguienteNumero(datos.seccion, padre, modalidad);
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO licitacion_carpetas
         (seccion, padre_id, numero, nombre, apellidos, nombres, rol, modalidad, tipo_contratista,
          contratista, apodo, lugar, entidad, numero_contrato, objeto, valor_contrato, fecha_terminacion, smmlv, creado_por)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
       RETURNING id`,
      [
        datos.seccion, padre?.id ?? null, numero, nombre,
        esRaiz ? datos.apellidos : "", esRaiz ? datos.nombres : "", esRaiz ? datos.rol : "",
        modalidad, esRaiz ? datos.tipoContratista : null,
        esRaiz ? datos.contratista : "", esRaiz ? datos.apodo : "", esRaiz ? datos.lugar : "",
        esRaiz ? datos.entidad : "", esRaiz ? datos.numeroContrato : "", esRaiz ? datos.objeto : "",
        esRaiz ? datos.valorContrato : null, esRaiz ? datos.fechaTerminacion : null, esRaiz ? datos.smmlv : null,
        usuarioDe(res.locals).id,
      ],
    );
    res.status(201).json({ carpeta: conCuantia(await cargarCarpeta(rows[0].id)) });
  }),
);

licitaciones.patch(
  "/carpetas/:id",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const actual = await cargarCarpeta(id);
    const cambios = cambiosCarpetaSchema.parse(req.body);
    const esRaiz = !actual.padreId;
    const combinado = { ...actual, ...cambios };
    const nombre = nombreVisible(actual.seccion, esRaiz, combinado);
    if (!nombre) throw new HttpError(400, "La carpeta necesita un nombre.");

    const numeroNuevo = cambios.numero && cambios.numero !== actual.numero ? cambios.numero : null;
    await pool.query(
      `UPDATE licitacion_carpetas SET
         nombre=$2, apellidos=$3, nombres=$4, rol=$5, modalidad=$6, tipo_contratista=$7, contratista=$8,
         apodo=$9, lugar=$10, entidad=$11, numero_contrato=$12, objeto=$13, valor_contrato=$14,
         fecha_terminacion=$15, smmlv=$16, numero=COALESCE($17, numero), actualizado_en=now()
       WHERE id=$1`,
      [
        id, nombre, combinado.apellidos, combinado.nombres, combinado.rol, combinado.modalidad,
        combinado.tipoContratista, combinado.contratista, combinado.apodo, combinado.lugar, combinado.entidad,
        combinado.numeroContrato, combinado.objeto, combinado.valorContrato, combinado.fechaTerminacion,
        combinado.smmlv, numeroNuevo,
      ],
    );
    // Si cambia el número, las subcarpetas conservan su posición con el nuevo prefijo (0.1.x → 0.3.x).
    if (numeroNuevo) {
      await pool.query(
        `WITH RECURSIVE hijos AS (
           SELECT id FROM licitacion_carpetas WHERE padre_id = $1
           UNION ALL SELECT c.id FROM licitacion_carpetas c JOIN hijos h ON c.padre_id = h.id
         )
         UPDATE licitacion_carpetas SET numero = $3 || substr(numero, length($2) + 1)
          WHERE id IN (SELECT id FROM hijos) AND numero LIKE $2 || '.%'`,
        [id, actual.numero, numeroNuevo],
      );
    }
    res.json({ carpeta: conCuantia(await cargarCarpeta(id)) });
  }),
);

licitaciones.delete(
  "/carpetas/:id",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const actual = await cargarCarpeta(id);
    exigirPermisoBorrar(usuarioDe(res.locals), actual.creadoPor);
    const { rows } = await pool.query<{ ruta: string }>(
      `WITH RECURSIVE arbol AS (
         SELECT id FROM licitacion_carpetas WHERE id = $1
         UNION ALL SELECT c.id FROM licitacion_carpetas c JOIN arbol a ON c.padre_id = a.id
       )
       SELECT ruta FROM licitacion_archivos WHERE carpeta_id IN (SELECT id FROM arbol)`,
      [id],
    );
    await pool.query("DELETE FROM licitacion_carpetas WHERE id = $1", [id]);
    for (const { ruta } of rows) await eliminarArchivo(ruta, CARPETA_ARCHIVOS);
    res.json({ ok: true });
  }),
);

licitaciones.get(
  "/carpetas/:id/archivos",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const { rows } = await pool.query(
      `SELECT ${CAMPOS_ARCHIVO} FROM licitacion_archivos a LEFT JOIN usuarios u ON u.id = a.creado_por
        WHERE a.carpeta_id = $1 ORDER BY a.fecha_documento DESC, a.nombre`,
      [id],
    );
    res.json({ archivos: rows });
  }),
);

const subida = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, CARPETA_ARCHIVOS),
    filename: (_req, file, cb) => cb(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 50 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!EXTENSIONES.has(path.extname(file.originalname).toLowerCase())) {
      return cb(new HttpError(400, "Formato de archivo no permitido."));
    }
    cb(null, true);
  },
});
const recibirArchivo: RequestHandler = (req, res, next) => {
  if (!req.is("multipart/form-data")) return next();
  subida.single("archivo")(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
      return next(new HttpError(400, "El archivo supera el límite de 50 MB."));
    }
    return next(err instanceof HttpError ? err : new HttpError(400, "No se pudo procesar el archivo."));
  });
};

licitaciones.post(
  "/carpetas/:id/archivos",
  recibirArchivo,
  ah(async (req, res) => {
    const archivoLocal = req.file;
    try {
      const carpeta = await cargarCarpeta(idSchema.parse(req.params.id));
      const meta = archivoMetaSchema.parse(req.body);

      let ruta: string;
      let original: string;
      let mime: string | null;
      let tamano: number;
      if (archivoLocal) {
        ruta = await guardarArchivo(archivoLocal, "licitaciones");
        original = archivoLocal.originalname;
        mime = archivoLocal.mimetype || null;
        tamano = archivoLocal.size;
      } else {
        // Subida directa a Vercel Blob desde el navegador (evita el límite de cuerpo de Vercel).
        const directo = archivoDirectoSchema.parse(req.body.archivo);
        const info = await verificarSubidaDirecta(directo.ruta, "licitaciones");
        ruta = directo.ruta;
        original = directo.nombre;
        mime = directo.mime ?? info.mime;
        tamano = info.tamano;
      }

      const nombre = nombreConFecha(meta.nombre, original, meta.fechaDocumento);
      const { rows } = await pool.query<{ id: string }>(
        `INSERT INTO licitacion_archivos (carpeta_id, nombre, nombre_original, fecha_documento, ruta, mime, tamano, creado_por)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [carpeta.id, nombre, original.slice(0, 250), meta.fechaDocumento, ruta, mime, tamano, usuarioDe(res.locals).id],
      );
      const { rows: archivo } = await pool.query(
        `SELECT ${CAMPOS_ARCHIVO} FROM licitacion_archivos a LEFT JOIN usuarios u ON u.id = a.creado_por WHERE a.id = $1`,
        [rows[0].id],
      );
      res.status(201).json({ archivo: archivo[0] });
    } catch (e) {
      if (archivoLocal) await fs.promises.unlink(archivoLocal.path).catch(() => undefined);
      throw e;
    }
  }),
);

licitaciones.patch(
  "/archivos/:id",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const meta = archivoMetaSchema.parse(req.body);
    const { rows: actual } = await pool.query<{ nombre: string; original: string }>(
      "SELECT nombre, nombre_original AS original FROM licitacion_archivos WHERE id = $1",
      [id],
    );
    if (!actual[0]) throw new HttpError(404, "Archivo no encontrado");
    // La extensión sale del nombre original; el nombre nuevo siempre lleva la fecha adelante.
    const nombre = nombreConFecha(meta.nombre || actual[0].nombre, actual[0].original, meta.fechaDocumento);
    await pool.query("UPDATE licitacion_archivos SET nombre=$2, fecha_documento=$3 WHERE id=$1", [id, nombre, meta.fechaDocumento]);
    const { rows } = await pool.query(
      `SELECT ${CAMPOS_ARCHIVO} FROM licitacion_archivos a LEFT JOIN usuarios u ON u.id = a.creado_por WHERE a.id = $1`,
      [id],
    );
    res.json({ archivo: rows[0] });
  }),
);

licitaciones.get(
  "/archivos/:id",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const { rows } = await pool.query<{ ruta: string; nombre: string; mime: string | null }>(
      "SELECT ruta, nombre, mime FROM licitacion_archivos WHERE id = $1",
      [id],
    );
    if (!rows[0]) throw new HttpError(404, "Archivo no encontrado");
    await servirArchivo(res, {
      clave: rows[0].ruta,
      carpeta: CARPETA_ARCHIVOS,
      nombre: rows[0].nombre,
      mime: rows[0].mime,
      descargar: req.query.descargar === "1",
    });
  }),
);

licitaciones.delete(
  "/archivos/:id",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const { rows } = await pool.query<{ ruta: string; creadoPor: string | null }>(
      'SELECT ruta, creado_por AS "creadoPor" FROM licitacion_archivos WHERE id = $1',
      [id],
    );
    if (!rows[0]) throw new HttpError(404, "Archivo no encontrado");
    exigirPermisoBorrar(usuarioDe(res.locals), rows[0].creadoPor);
    await pool.query("DELETE FROM licitacion_archivos WHERE id = $1", [id]);
    await eliminarArchivo(rows[0].ruta, CARPETA_ARCHIVOS);
    res.json({ ok: true });
  }),
);
