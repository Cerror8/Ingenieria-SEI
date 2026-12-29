import crypto from "node:crypto";
import { esAdministrativo } from "../auth/permisos.js";
import fs from "node:fs";
import path from "node:path";
import { Router, type RequestHandler } from "express";
import multer from "multer";
import type { UsuarioSesion } from "../auth/session.js";
import { ah, HttpError } from "../http.js";
import { servirArchivo } from "../lib/almacen.js";
import { carpetaSubidas } from "../lib/carpetas.js";
import {
  EXTENSIONES_VALORES,
  actualizarValorSchema,
  tablaSchema,
  valorSchema,
} from "../valores/modelos.js";
import { ValoresServicio } from "../valores/servicio.js";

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
  limits: { fileSize: 30 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase();
    if (!EXTENSIONES_VALORES.has(extension)) {
      cb(new HttpError(400, `Formato no permitido. Usa: ${[...EXTENSIONES_VALORES].join(", ")}`));
      return;
    }
    cb(null, true);
  },
});

const recibirArchivo: RequestHandler = (req, res, next) => {
  subida.single("archivo")(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
      return next(new HttpError(400, "El archivo supera el límite de 30 MB"));
    }
    return next(err instanceof HttpError ? err : new HttpError(400, "No se pudo procesar el archivo"));
  });
};

const requiereAdmin: RequestHandler = (_req, res, next) => {
  const usuario = res.locals.usuario as UsuarioSesion;
  if (!esAdministrativo(usuario)) {
    next(new HttpError(403, "Solo un administrador puede gestionar los valores de referencia"));
    return;
  }
  next();
};

const servicio = (locals: { usuario?: unknown }) =>
  new ValoresServicio(locals.usuario as UsuarioSesion);

export const valores = Router();

valores.get(
  "/",
  ah(async (_req, res) => {
    res.json(await servicio(res.locals).listar());
  }),
);

valores.post(
  "/",
  requiereAdmin,
  recibirArchivo,
  ah(async (req, res) => {
    const directo = Boolean(req.is("application/json"));
    const archivo = req.file;
    try {
      if (!directo && !archivo) throw new HttpError(400, "Adjunta un archivo");
      const datos = valorSchema.parse(req.body);
      const resultado = await servicio(res.locals).crear(datos, {
        archivo,
        directo,
        archivoDirecto: (req.body as { archivo?: unknown }).archivo,
      });
      res.status(201).json(resultado);
    } catch (e) {
      if (archivo) await fs.promises.unlink(archivo.path).catch(() => undefined);
      throw e;
    }
  }),
);

valores.patch(
  "/:id",
  requiereAdmin,
  ah(async (req, res) => {
    const datos = actualizarValorSchema.parse(req.body);
    res.json(await servicio(res.locals).actualizar(req.params.id, datos));
  }),
);

valores.post(
  "/:id/archivo",
  requiereAdmin,
  recibirArchivo,
  ah(async (req, res) => {
    const directo = Boolean(req.is("application/json"));
    const archivo = req.file;
    try {
      if (!directo && !archivo) throw new HttpError(400, "Adjunta un archivo");
      res.json(
        await servicio(res.locals).reemplazarArchivo(req.params.id, {
          archivo,
          directo,
          archivoDirecto: (req.body as { archivo?: unknown }).archivo,
        }),
      );
    } catch (e) {
      if (archivo) await fs.promises.unlink(archivo.path).catch(() => undefined);
      throw e;
    }
  }),
);

valores.delete(
  "/:id",
  requiereAdmin,
  ah(async (req, res) => {
    res.json(await servicio(res.locals).eliminar(req.params.id));
  }),
);

valores.get(
  "/:id/tablas",
  ah(async (req, res) => {
    res.json(await servicio(res.locals).tablas(req.params.id));
  }),
);

valores.get(
  "/:id/tablas/:tablaId/filas",
  ah(async (req, res) => {
    res.json(await servicio(res.locals).tabla(req.params.id, req.params.tablaId));
  }),
);

valores.post(
  "/:id/tablas",
  requiereAdmin,
  ah(async (req, res) => {
    const datos = tablaSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crearTabla(req.params.id, datos));
  }),
);

valores.delete(
  "/:id/tablas/:tablaId",
  requiereAdmin,
  ah(async (req, res) => {
    res.json(await servicio(res.locals).eliminarTabla(req.params.id, req.params.tablaId));
  }),
);

valores.get(
  "/:id/estilos",
  ah(async (req, res) => {
    const hoja = typeof req.query.hoja === "string" ? req.query.hoja : "";
    res.json(await servicio(res.locals).estilos(req.params.id, hoja));
  }),
);

valores.get(
  "/:id/archivo",
  ah(async (req, res) => {
    const valor = await servicio(res.locals).archivo(req.params.id);
    await servirArchivo(res, {
      clave: valor.ruta,
      carpeta: CARPETA,
      nombre: valor.nombre,
      mime: valor.mime,
      descargar: req.query.descargar === "1",
    });
  }),
);
