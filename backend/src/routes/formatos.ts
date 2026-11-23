import { Router, type RequestHandler } from "express";
import type { UsuarioSesion } from "../auth/session.js";
import {
  actualizarFormatoSchema,
  formatoSchema,
  registroSchema,
} from "../formatos/modelos.js";
import { FormatosServicio } from "../formatos/servicio.js";
import { ah, HttpError } from "../http.js";

const requiereAdmin: RequestHandler = (_req, res, next) => {
  const usuario = res.locals.usuario as UsuarioSesion;
  if (usuario.rol !== "admin") {
    next(new HttpError(403, "Solo un administrador puede gestionar los formatos"));
    return;
  }
  next();
};

const servicio = (locals: Record<string, unknown>) =>
  new FormatosServicio(locals.usuario as UsuarioSesion);

export const formatos = Router();

formatos.get(
  "/",
  ah(async (_req, res) => {
    res.json(await servicio(res.locals).listar());
  }),
);

formatos.post(
  "/",
  requiereAdmin,
  ah(async (req, res) => {
    const datos = formatoSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crear(datos));
  }),
);

formatos.patch(
  "/:id",
  requiereAdmin,
  ah(async (req, res) => {
    const datos = actualizarFormatoSchema.parse(req.body);
    res.json(await servicio(res.locals).actualizar(req.params.id, datos));
  }),
);

formatos.delete(
  "/:id",
  requiereAdmin,
  ah(async (req, res) => {
    res.json(await servicio(res.locals).eliminar(req.params.id));
  }),
);

formatos.get(
  "/:id/registros",
  ah(async (req, res) => {
    res.json(await servicio(res.locals).registros(req.params.id));
  }),
);

formatos.post(
  "/:id/registros",
  ah(async (req, res) => {
    const datos = registroSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crearRegistro(req.params.id, datos.valores));
  }),
);
