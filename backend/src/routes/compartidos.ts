import { Router } from "express";
import type { UsuarioSesion } from "../auth/session.js";
import { CompartidosServicio } from "../compartidos/servicio.js";
import { compartidoCreacionSchema } from "../compartidos/modelos.js";
import { ah, HttpError } from "../http.js";

const servicio = (locals: { usuario?: unknown }) =>
  new CompartidosServicio(locals.usuario as UsuarioSesion);

export const compartidos = Router();

compartidos.get(
  "/",
  ah(async (req, res) => {
    const proyectoId = typeof req.query.proyectoId === "string" ? req.query.proyectoId.trim() : "";
    if (!proyectoId) throw new HttpError(400, "Indica el proyecto");
    const carpeta = typeof req.query.carpeta === "string" ? req.query.carpeta.trim() : "";
    res.json(await servicio(res.locals).listar(proyectoId, carpeta || null));
  }),
);

compartidos.post(
  "/",
  ah(async (req, res) => {
    const datos = compartidoCreacionSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crear(datos));
  }),
);

compartidos.delete(
  "/:id",
  ah(async (req, res) => {
    res.json(await servicio(res.locals).revocar(req.params.id));
  }),
);

compartidos.get(
  "/:id/accesos",
  ah(async (req, res) => {
    res.json(await servicio(res.locals).accesos(req.params.id));
  }),
);
