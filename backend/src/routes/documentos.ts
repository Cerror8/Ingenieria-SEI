import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Router, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";
import type { UsuarioSesion } from "../auth/session.js";
import { DocumentosServicio } from "../documentos/servicio.js";
import {
  EXTENSIONES,
  fechaDocumentoActualizacionSchema,
  fechaDocumentoSchema,
  numeroDocumentoSchema,
} from "../documentos/modelos.js";
import { ah, HttpError } from "../http.js";
import { archivoDirectoSchema, servirArchivo } from "../lib/almacen.js";
import { carpetaSubidas } from "../lib/carpetas.js";

const CARPETA = carpetaSubidas();
const LIMITE_PAQUETE = 100 * 1024 * 1024;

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

const subidaPaquete = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, os.tmpdir()),
    filename: (_req, _file, cb) => cb(null, `sei-paquete-${crypto.randomUUID()}.zip`),
  }),
  limits: { fileSize: LIMITE_PAQUETE, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (path.extname(file.originalname).toLowerCase() !== ".zip") {
      cb(new HttpError(400, "El paquete debe ser un archivo .zip"));
      return;
    }
    cb(null, true);
  },
});

const recibirPaquete: RequestHandler = (req, res, next) => {
  if (req.is("application/json")) return next();
  subidaPaquete.single("archivo")(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
      return next(new HttpError(400, "El paquete supera el límite de 100 MB"));
    }
    return next(err instanceof HttpError ? err : new HttpError(400, "No se pudo procesar el paquete"));
  });
};

const documentoSchema = z.object({
  proyectoId: z.string().trim().min(1, "El proyecto es obligatorio"),
  tipo: z.string().trim().min(1, "El tipo es obligatorio").max(60),
  carpeta: z.string().trim().max(300).nullable().optional(),
  nombre: z.string().trim().max(200).optional(),
  version: z.string().trim().max(20).optional().default("v1.0"),
  estado: z.enum(["Aprobado", "En revisión", "Borrador", "Rechazado"]).optional().default("En revisión"),
  fechaDocumento: fechaDocumentoSchema,
  numeroDocumento: numeroDocumentoSchema.optional(),
  edtActividadId: z.string().uuid("Actividad EDT inválida").nullable().optional(),
});

const documentoActualizacionSchema = z.object({
  tipo: z.string().trim().max(60).optional(),
  carpeta: z.string().trim().max(300).nullable().optional(),
  nombre: z.string().trim().max(200).optional(),
  version: z.string().trim().max(20).optional(),
  estado: z.enum(["Aprobado", "En revisión", "Borrador", "Rechazado"]).optional(),
  fechaDocumento: fechaDocumentoActualizacionSchema.optional(),
  numeroDocumento: numeroDocumentoSchema.optional(),
  edtActividadId: z.string().uuid("Actividad EDT inválida").nullable().optional(),
});

const servicio = (locals: { usuario?: unknown }) =>
  new DocumentosServicio((locals.usuario as UsuarioSesion).nombre);

export const documentos = Router();

documentos.get(
  "/",
  ah(async (req, res) => {
    const filtros = {
      proyectoId: typeof req.query.proyectoId === "string" ? req.query.proyectoId : null,
      tipo: typeof req.query.tipo === "string" ? req.query.tipo : null,
      edtActividadId:
        typeof req.query.edtActividadId === "string" ? req.query.edtActividadId : null,
    };
    res.json(await servicio(res.locals).listar(filtros));
  }),
);

documentos.post(
  "/",
  recibirArchivo,
  ah(async (req, res) => {
    const directo = Boolean(req.is("application/json"));
    const archivo = req.file;
    try {
      if (!directo && !archivo) throw new HttpError(400, "Adjunta un archivo");
      const datos = documentoSchema.parse(req.body);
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

documentos.patch(
  "/:id",
  recibirArchivo,
  ah(async (req, res) => {
    const directo = Boolean(req.is("application/json"));
    const archivo = req.file;
    try {
      const datos = documentoActualizacionSchema.parse(req.body);
      const resultado = await servicio(res.locals).actualizar(req.params.id, datos, {
        archivo,
        directo,
        archivoDirecto: (req.body as { archivo?: unknown }).archivo,
        tieneCarpeta: Object.prototype.hasOwnProperty.call(req.body, "carpeta"),
        tieneEdtActividad: Object.prototype.hasOwnProperty.call(req.body, "edtActividadId"),
      });
      res.json(resultado);
    } catch (e) {
      if (archivo) await fs.promises.unlink(archivo.path).catch(() => undefined);
      throw e;
    }
  }),
);

documentos.get(
  "/zip",
  ah(async (req, res) => {
    const proyectoId = typeof req.query.proyectoId === "string" ? req.query.proyectoId.trim() : "";
    if (!proyectoId) throw new HttpError(400, "Indica el proyecto a descargar");

    const { nombre, paquete } = await servicio(res.locals).exportar(proyectoId);

    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="${nombre}"`);
    res.setHeader("Content-Length", String(paquete.byteLength));
    res.send(paquete);
  }),
);

documentos.post(
  "/zip",
  recibirPaquete,
  ah(async (req, res) => {
    const cuerpo = (req.body ?? {}) as { proyectoId?: unknown; archivo?: unknown };
    const proyectoId = z
      .string()
      .trim()
      .min(1, "El proyecto es obligatorio")
      .parse(cuerpo.proyectoId);

    res.json(
      await servicio(res.locals).importar(proyectoId, {
        archivo: req.file,
        archivoDirecto: cuerpo.archivo,
      }),
    );
  }),
);

documentos.get(
  "/:id/archivo",
  ah(async (req, res) => {
    const documento = await servicio(res.locals).archivo(req.params.id);
    await servirArchivo(res, {
      clave: documento.ruta!,
      carpeta: CARPETA,
      nombre: documento.nombre,
      mime: documento.mime,
      descargar: req.query.descargar === "1",
    });
  }),
);
