import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Router, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";
import type { UsuarioSesion } from "../auth/session.js";
import { ah, HttpError } from "../http.js";
import { servirArchivo } from "../lib/almacen.js";
import { carpetaSubidas } from "../lib/carpetas.js";
import { comentarioSchema, EXTENSIONES_ADJUNTOS } from "../tareas/modelos.js";
import { TareasServicio } from "../tareas/servicio.js";

const CARPETA = carpetaSubidas("tareas");

const almacenamiento = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, CARPETA),
  filename: (_req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase();
    cb(null, `${crypto.randomUUID()}${extension}`);
  },
});

const subida = multer({
  storage: almacenamiento,
  limits: { fileSize: 20 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase();
    if (!EXTENSIONES_ADJUNTOS.has(extension)) {
      cb(new HttpError(400, `Formato no permitido. Usa: ${[...EXTENSIONES_ADJUNTOS].join(", ")}`));
      return;
    }
    cb(null, true);
  },
});

const recibirArchivo: RequestHandler = (req, res, next) => {
  subida.single("archivo")(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
      return next(new HttpError(400, "El archivo supera el límite de 20 MB"));
    }
    return next(err instanceof HttpError ? err : new HttpError(400, "No se pudo procesar el archivo"));
  });
};

function idsDeRuta(params: Record<string, string | undefined>) {
  return {
    tableroId: z.string().uuid().parse(params.id),
    tareaId: z.string().uuid().parse(params.tareaId),
  };
}

const servicio = (locals: Record<string, unknown>) =>
  new TareasServicio(locals.usuario as UsuarioSesion);

export const tareas = Router();

tareas.get(
  "/:id/tareas/:tareaId/comentarios",
  ah(async (req, res) => {
    const { tableroId, tareaId } = idsDeRuta(req.params);
    res.json(await servicio(res.locals).comentarios(tableroId, tareaId));
  }),
);

tareas.post(
  "/:id/tareas/:tareaId/comentarios",
  ah(async (req, res) => {
    const { tableroId, tareaId } = idsDeRuta(req.params);
    const datos = comentarioSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).agregarComentario(tableroId, tareaId, datos.contenido));
  }),
);

tareas.delete(
  "/:id/tareas/:tareaId/comentarios/:comentarioId",
  ah(async (req, res) => {
    const { tableroId, tareaId } = idsDeRuta(req.params);
    const comentarioId = z.string().uuid().parse(req.params.comentarioId);
    res.json(await servicio(res.locals).eliminarComentario(tableroId, tareaId, comentarioId));
  }),
);

tareas.get(
  "/:id/tareas/:tareaId/adjuntos",
  ah(async (req, res) => {
    const { tableroId, tareaId } = idsDeRuta(req.params);
    res.json(await servicio(res.locals).adjuntos(tableroId, tareaId));
  }),
);

tareas.post(
  "/:id/tareas/:tareaId/adjuntos",
  recibirArchivo,
  ah(async (req, res) => {
    const directo = Boolean(req.is("application/json"));
    const archivo = req.file;
    if (!directo && !archivo) throw new HttpError(400, "Adjunta un archivo");

    try {
      const { tableroId, tareaId } = idsDeRuta(req.params);
      const resultado = await servicio(res.locals).agregarAdjunto(tableroId, tareaId, {
        archivo,
        directo,
        archivoDirecto: (req.body as { archivo?: unknown }).archivo,
        fechaDocumento: (req.body as { fechaDocumento?: string }).fechaDocumento ?? null,
      });
      res.status(201).json(resultado);
    } catch (e) {
      if (archivo) await fs.promises.unlink(archivo.path).catch(() => undefined);
      throw e;
    }
  }),
);

tareas.get(
  "/:id/tareas/:tareaId/adjuntos/:adjuntoId/archivo",
  ah(async (req, res) => {
    const { tableroId, tareaId } = idsDeRuta(req.params);
    const adjuntoId = z.string().uuid().parse(req.params.adjuntoId);
    const { adjunto } = await servicio(res.locals).archivo(tableroId, tareaId, adjuntoId);

    await servirArchivo(res, {
      clave: adjunto.ruta,
      carpeta: CARPETA,
      nombre: adjunto.nombre,
      mime: adjunto.mime,
      descargar: req.query.descargar === "1",
    });
  }),
);

tareas.delete(
  "/:id/tareas/:tareaId/adjuntos/:adjuntoId",
  ah(async (req, res) => {
    const { tableroId, tareaId } = idsDeRuta(req.params);
    const adjuntoId = z.string().uuid().parse(req.params.adjuntoId);
    res.json(await servicio(res.locals).eliminarAdjunto(tableroId, tareaId, adjuntoId));
  }),
);
