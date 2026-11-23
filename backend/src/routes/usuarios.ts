import { Router } from "express";
import { z } from "zod";
import { requireAdmin, type UsuarioSesion } from "../auth/session.js";
import { ah } from "../http.js";
import {
  actualizarUsuarioSchema,
  aprobarUsuarioSchema,
  crearUsuarioSchema,
} from "../usuarios/modelos.js";
import { UsuariosServicio } from "../usuarios/servicio.js";

const idSchema = z.string().uuid();

const servicio = (locals: Record<string, unknown>) =>
  new UsuariosServicio(locals.usuario as UsuarioSesion);

export const usuarios = Router();

// Cualquier sesión activa puede consultar a quién asignar tareas.
usuarios.get(
  "/asignables",
  ah(async (_req, res) => {
    res.json(await servicio(res.locals).asignables());
  }),
);

usuarios.use(requireAdmin);

usuarios.get(
  "/",
  ah(async (_req, res) => {
    res.json(await servicio(res.locals).listar());
  }),
);

usuarios.post(
  "/",
  ah(async (req, res) => {
    const datos = crearUsuarioSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crear(datos));
  }),
);

usuarios.patch(
  "/:id",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const datos = actualizarUsuarioSchema.parse(req.body);
    res.json(await servicio(res.locals).actualizar(id, datos));
  }),
);

usuarios.post(
  "/:id/aprobar",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const { rol } = aprobarUsuarioSchema.parse(req.body ?? {});
    res.json(await servicio(res.locals).aprobar(id, rol));
  }),
);

usuarios.post(
  "/:id/2fa/reset",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    res.json(await servicio(res.locals).restablecerTotp(id));
  }),
);

usuarios.delete(
  "/:id/solicitud",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    res.json(await servicio(res.locals).rechazarSolicitud(id));
  }),
);
