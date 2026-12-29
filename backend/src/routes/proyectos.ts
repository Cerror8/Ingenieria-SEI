import { Router, type RequestHandler } from "express";
import multer from "multer";
import path from "node:path";
import { asegurarAccesoProyecto } from "../auth/permisos.js";
import { pool } from "../db.js";
import { eliminarArchivo, guardarBuffer, servirArchivo } from "../lib/almacen.js";
import { carpetaSubidas } from "../lib/carpetas.js";
import { z } from "zod";
import { requireAdmin, type UsuarioSesion } from "../auth/session.js";
import { ah, HttpError } from "../http.js";
import {
  actualizarActividadSchema,
  actualizarProyectoSchema,
  crearActividadSchema,
  desembolsoSchema,
  eliminacionProyectoSchema,
  proyectoSchema,
} from "../proyectos/modelos.js";
import { ProyectosServicio } from "../proyectos/servicio.js";

const servicio = (locals: { usuario?: unknown }) =>
  new ProyectosServicio(locals.usuario as UsuarioSesion);

const idSchema = z.string().trim().min(1);

export const proyectos = Router();

// Logo del proyecto (PNG, JPG, WEBP o SVG; máximo 2 MB).
const CARPETA_LOGOS = carpetaSubidas("logos");
const EXT_LOGO = new Set([".png", ".jpg", ".jpeg", ".webp", ".svg"]);
const subidaLogo = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!EXT_LOGO.has(path.extname(file.originalname).toLowerCase())) {
      return cb(new HttpError(400, "El logo debe ser PNG, JPG, WEBP o SVG."));
    }
    cb(null, true);
  },
});
const recibirLogo: RequestHandler = (req, res, next) =>
  subidaLogo.single("logo")(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
      return next(new HttpError(400, "El logo supera 2 MB."));
    }
    next(err instanceof HttpError ? err : new HttpError(400, "No se pudo procesar el logo."));
  });

proyectos.post(
  "/:id/logo",
  recibirLogo,
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    if (!req.file) throw new HttpError(400, "Adjunta el logo");
    const { rows } = await pool.query<{ logo: string | null }>("SELECT logo_ruta AS logo FROM proyectos WHERE id = $1", [id]);
    if (!rows[0]) throw new HttpError(404, "Proyecto no encontrado");
    const clave = await guardarBuffer(req.file.buffer, req.file.originalname, req.file.mimetype || null, "logos", CARPETA_LOGOS);
    await pool.query("UPDATE proyectos SET logo_ruta = $2, logo_mime = $3 WHERE id = $1", [id, clave, req.file.mimetype || null]);
    if (rows[0].logo) await eliminarArchivo(rows[0].logo, CARPETA_LOGOS);
    res.json({ ok: true });
  }),
);

proyectos.get(
  "/:id/logo",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    await asegurarAccesoProyecto(res.locals.usuario as UsuarioSesion, id);
    const { rows } = await pool.query<{ logo: string | null; mime: string | null }>(
      "SELECT logo_ruta AS logo, logo_mime AS mime FROM proyectos WHERE id = $1",
      [id],
    );
    if (!rows[0]?.logo) throw new HttpError(404, "El proyecto no tiene logo");
    res.setHeader("Cache-Control", "private, max-age=300");
    await servirArchivo(res, { clave: rows[0].logo, carpeta: CARPETA_LOGOS, nombre: `logo-${id}`, mime: rows[0].mime, descargar: false });
  }),
);

proyectos.delete(
  "/:id/logo",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const { rows } = await pool.query<{ logo: string | null }>("SELECT logo_ruta AS logo FROM proyectos WHERE id = $1", [id]);
    if (!rows[0]) throw new HttpError(404, "Proyecto no encontrado");
    await pool.query("UPDATE proyectos SET logo_ruta = NULL, logo_mime = NULL WHERE id = $1", [id]);
    if (rows[0].logo) await eliminarArchivo(rows[0].logo, CARPETA_LOGOS);
    res.json({ ok: true });
  }),
);

proyectos.get(
  "/",
  ah(async (_req, res) => {
    res.json(await servicio(res.locals).listar());
  }),
);

proyectos.get(
  "/:id/eliminacion",
  requireAdmin,
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    res.json(await servicio(res.locals).eliminacion(id));
  }),
);

proyectos.get(
  "/:id",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    res.json(await servicio(res.locals).ver(id));
  }),
);

proyectos.get(
  "/:id/curva-s",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    res.json(await servicio(res.locals).curva(id));
  }),
);

proyectos.post(
  "/",
  ah(async (req, res) => {
    const datos = proyectoSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crear(datos));
  }),
);

proyectos.post(
  "/ejemplo",
  requireAdmin,
  ah(async (_req, res) => {
    const resultado = await servicio(res.locals).crearEjemplo();
    res.status(resultado.creado ? 201 : 200).json(resultado);
  }),
);

proyectos.patch(
  "/:id",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const datos = actualizarProyectoSchema.parse(req.body);
    res.json(await servicio(res.locals).actualizar(id, datos));
  }),
);

proyectos.post(
  "/:id/actividades",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const datos = crearActividadSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crearActividad(id, datos));
  }),
);

proyectos.patch(
  "/:id/actividades/:actividadId",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const actividadId = idSchema.parse(req.params.actividadId);
    const datos = actualizarActividadSchema.parse(req.body);
    res.json(await servicio(res.locals).actualizarActividad(id, actividadId, datos));
  }),
);

proyectos.delete(
  "/:id/actividades/:actividadId",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const actividadId = idSchema.parse(req.params.actividadId);
    res.json(await servicio(res.locals).eliminarActividad(id, actividadId));
  }),
);

proyectos.post(
  "/:id/desembolsos",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const datos = desembolsoSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crearDesembolso(id, datos));
  }),
);

proyectos.delete(
  "/:id/desembolsos/:desembolsoId",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const desembolsoId = z.string().uuid("Desembolso inválido").parse(req.params.desembolsoId);
    res.json(await servicio(res.locals).eliminarDesembolso(id, desembolsoId));
  }),
);

proyectos.delete(
  "/:id",
  requireAdmin,
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const { confirmacion, forzar } = eliminacionProyectoSchema.parse(req.body);
    if (confirmacion !== id) {
      throw new HttpError(400, "Confirma la eliminación con el código exacto del proyecto.");
    }
    res.json(await servicio(res.locals).eliminar(id, { forzar }));
  }),
);
