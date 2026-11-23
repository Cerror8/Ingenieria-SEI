import { Router } from "express";
import type { UsuarioSesion } from "../auth/session.js";
import { ah } from "../http.js";
import { consolidarInformeSchema, informeSemanalSchema } from "../informes/modelos.js";
import { InformesServicio } from "../informes/servicio.js";

const servicio = (locals: Record<string, unknown>) =>
  new InformesServicio(locals.usuario as UsuarioSesion);

export const informes = Router();

informes.get(
  "/",
  ah(async (req, res) => {
    const proyecto = typeof req.query.proyecto === "string" ? req.query.proyecto.trim() : "";
    res.json(await servicio(res.locals).listar(proyecto));
  }),
);

informes.post(
  "/",
  ah(async (req, res) => {
    const datos = informeSemanalSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crearSemanal(datos));
  }),
);

informes.post(
  "/consolidar",
  ah(async (req, res) => {
    const datos = consolidarInformeSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).consolidar(datos));
  }),
);
