import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Router, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";
import type { UsuarioSesion } from "../auth/session.js";
import { EXTENSIONES } from "../documentos/modelos.js";
import { ah, HttpError } from "../http.js";
import { servirArchivo } from "../lib/almacen.js";
import { carpetaSubidas } from "../lib/carpetas.js";
import { carpetaNuevaSchema } from "../personal/modelos.js";
import { PersonalServicio } from "../personal/servicio.js";

const CARPETA = carpetaSubidas();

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
    if (!EXTENSIONES.has(extension)) {
      cb(new HttpError(400, `Formato no permitido. Usa: ${[...EXTENSIONES].join(", ")}`));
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

const archivoSchema = z.object({
  carpetaId: z.string().uuid("Carpeta inválida"),
  fechaDocumento: z.string({ required_error: "Indica la fecha del documento" }).regex(/^\d{4}-\d{2}-\d{2}$/, "Indica la fecha del documento"),
});

const servicio = (locals: { usuario?: unknown }) => {
  const usuario = locals.usuario as UsuarioSesion;
  return new PersonalServicio(usuario.id, usuario.nombre);
};

export const personal = Router();

personal.get(
  "/",
  ah(async (_req, res) => {
    res.json(await servicio(res.locals).arbol());
  }),
);

personal.post(
  "/carpetas",
  ah(async (req, res) => {
    const datos = carpetaNuevaSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crearCarpeta(datos));
  }),
);

personal.delete(
  "/carpetas/:id",
  ah(async (req, res) => {
    res.json(await servicio(res.locals).eliminarCarpeta(req.params.id));
  }),
);

personal.post(
  "/archivos",
  recibirArchivo,
  ah(async (req, res) => {
    const archivo = req.file;
    try {
      const directo = Boolean(req.is("application/json"));
      if (!directo && !archivo) throw new HttpError(400, "Adjunta un archivo");
      const datos = archivoSchema.parse(req.body);
      const resultado = await servicio(res.locals).subir(datos.carpetaId, {
        archivo,
        directo,
        archivoDirecto: (req.body as { archivo?: unknown }).archivo,
        fechaDocumento: datos.fechaDocumento,
      });
      res.status(201).json(resultado);
    } catch (e) {
      if (archivo) await fs.promises.unlink(archivo.path).catch(() => undefined);
      throw e;
    }
  }),
);

personal.get(
  "/archivos/:id/archivo",
  ah(async (req, res) => {
    const archivo = await servicio(res.locals).descargar(req.params.id);
    await servirArchivo(res, {
      clave: archivo.archivoRuta,
      carpeta: CARPETA,
      nombre: archivo.archivoNombre ?? archivo.nombre,
      mime: archivo.archivoMime,
      descargar: true,
    });
  }),
);

personal.delete(
  "/archivos/:id",
  ah(async (req, res) => {
    res.json(await servicio(res.locals).eliminarArchivo(req.params.id));
  }),
);
