import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Router, type RequestHandler } from "express";
import rateLimit from "express-rate-limit";
import multer from "multer";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { CompartidosRepositorio } from "../compartidos/repositorio.js";
import { CompartidosServicio } from "../compartidos/servicio.js";
import type { SolicitudExterna } from "../compartidos/modelos.js";
import { EXTENSIONES } from "../documentos/modelos.js";
import { ah, HttpError } from "../http.js";
import { servirArchivo } from "../lib/almacen.js";
import { carpetaSubidas } from "../lib/carpetas.js";
import { hashToken } from "../auth/session.js";

const CARPETA = carpetaSubidas();
const repo = new CompartidosRepositorio();
const servicio = new CompartidosServicio(
  { id: "", email: "", nombre: "Enlace externo", fotoUrl: null, telefono: null,
    whatsappOptIn: false, proveedor: "local", rol: "usuario", totpHabilitado: false,
    ultimoAcceso: null },
  repo,
);

const limitadorPublico = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Demasiadas peticiones. Espera unos minutos e inténtalo de nuevo." },
});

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

function solicitud(req: { ip?: string; get: (nombre: string) => string | undefined }): SolicitudExterna {
  return { ip: req.ip ?? "", agente: req.get("user-agent") ?? "" };
}

export const compartido = Router();

compartido.use(limitadorPublico);

compartido.get(
  "/:token",
  ah(async (req, res) => {
    res.json(await servicio.vistaPublica(req.params.token, solicitud(req)));
  }),
);

compartido.get(
  "/:token/documentos/:id/archivo",
  ah(async (req, res) => {
    const archivo = await servicio.archivoPublico(req.params.token, req.params.id, solicitud(req));
    await servirArchivo(res, {
      clave: archivo.ruta!,
      carpeta: CARPETA,
      nombre: archivo.nombre,
      mime: archivo.mime,
      descargar: true,
    });
  }),
);

compartido.post(
  "/:token/blob",
  ah(async (req, res) => {
    const compartidoActual = await repo.porTokenHash(hashToken(req.params.token));
    if (!compartidoActual) throw new HttpError(404, "Enlace no válido");
    if (compartidoActual.revocadoEn) throw new HttpError(410, "Este enlace fue revocado");
    if (compartidoActual.expiraEn && new Date(compartidoActual.expiraEn).getTime() < Date.now()) {
      throw new HttpError(410, "Este enlace venció");
    }
    if (!compartidoActual.permiteSubida) {
      throw new HttpError(403, "Este enlace no permite cargar archivos");
    }

    const prefijo = `documentos/compartido-${compartidoActual.id}/`;
    const resultado = await handleUpload({
      request: req,
      body: req.body as HandleUploadBody,
      onBeforeGenerateToken: async (pathname) => {
        if (!pathname.startsWith(prefijo)) {
          throw new HttpError(400, "Ruta de archivo no válida");
        }
        const extension = path.extname(pathname).toLowerCase();
        if (!EXTENSIONES.has(extension)) {
          throw new HttpError(400, "Formato no permitido");
        }
        return { maximumSizeInBytes: 20 * 1024 * 1024, addRandomSuffix: false };
      },
    });

    res.json(resultado);
  }),
);

compartido.post(
  "/:token/archivos",
  recibirArchivo,
  ah(async (req, res) => {
    const archivo = req.file;
    try {
      if (!archivo) throw new HttpError(400, "Adjunta un archivo");
      const resultado = await servicio.subirPublico(
        req.params.token,
        {
          archivo,
          directo: Boolean(req.is("application/json")),
          archivoDirecto: (req.body as { archivo?: unknown }).archivo,
          fechaDocumento: (req.body as { fechaDocumento?: string }).fechaDocumento ?? null,
        },
        solicitud(req),
      );
      res.status(201).json(resultado);
    } catch (e) {
      if (archivo) await fs.promises.unlink(archivo.path).catch(() => undefined);
      throw e;
    }
  }),
);
