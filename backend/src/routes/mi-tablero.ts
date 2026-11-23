import { Router } from "express";
import { z } from "zod";
import type { UsuarioSesion } from "../auth/session.js";
import { ah } from "../http.js";
import { actualizacionPersonalSchema, tareaPersonalSchema } from "../mi-tablero/modelos.js";
import { MiTableroServicio } from "../mi-tablero/servicio.js";

const idSchema = z.string().uuid();

export const miTablero = Router();

const servicio = (locals: Record<string, unknown>) =>
  new MiTableroServicio(locals.usuario as UsuarioSesion);

miTablero.get(
  "/",
  ah(async (_req, res) => {
    res.json(await servicio(res.locals).listar());
  }),
);

miTablero.post(
  "/personales",
  ah(async (req, res) => {
    const datos = tareaPersonalSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crearPersonal(datos));
  }),
);

miTablero.patch(
  "/personales/:id",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const datos = actualizacionPersonalSchema.parse(req.body);
    res.json(await servicio(res.locals).actualizarPersonal(id, datos));
  }),
);

miTablero.delete(
  "/personales/:id",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    res.json(await servicio(res.locals).eliminarPersonal(id));
  }),
);
