import { Router } from "express";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { ArchivosServicio } from "../archivos/servicio.js";
import type { UsuarioSesion } from "../auth/session.js";
import { ah } from "../http.js";

export const archivos = Router();
const servicio = new ArchivosServicio();

archivos.get("/config", (_req, res) => {
  res.json(servicio.config());
});

archivos.post(
  "/",
  ah(async (req, res) => {
    const resultado = await handleUpload({
      request: req,
      body: req.body as HandleUploadBody,
      onBeforeGenerateToken: async (pathname, clientPayload) =>
        servicio.autorizar(
          pathname,
          clientPayload,
          (res.locals.usuario as UsuarioSesion | undefined)?.id,
        ),
    });

    res.json(resultado);
  }),
);
