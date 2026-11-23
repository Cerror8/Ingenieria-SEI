import { Router } from "express";
import type { UsuarioSesion } from "../auth/session.js";
import { ah } from "../http.js";
import { NotificacionesServicio } from "../notificaciones/servicio.js";

export const notificaciones = Router();

notificaciones.get(
  "/",
  ah(async (_req, res) => {
    const usuario = res.locals.usuario as UsuarioSesion;
    res.json(await new NotificacionesServicio(usuario).listar());
  }),
);
