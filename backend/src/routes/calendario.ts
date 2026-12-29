import { Router } from "express";
import { z } from "zod";
import type { UsuarioSesion } from "../auth/session.js";
import {
  actualizarEventoSchema,
  eventoSchema,
  rangoCalendarioSchema,
} from "../calendario/modelos.js";
import { CalendarioServicio } from "../calendario/servicio.js";
import { ah } from "../http.js";

const idSchema = z.string().uuid();

const servicio = (locals: Record<string, unknown>) =>
  new CalendarioServicio(locals.usuario as UsuarioSesion);

export const calendario = Router();

calendario.get(
  "/",
  ah(async (req, res) => {
    const { desde, hasta, alcance } = rangoCalendarioSchema.parse(req.query);
    res.json(await servicio(res.locals).listar(desde, hasta, alcance));
  }),
);

calendario.post(
  "/eventos",
  ah(async (req, res) => {
    const datos = eventoSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crearEvento(datos));
  }),
);

calendario.patch(
  "/eventos/:id",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const datos = actualizarEventoSchema.parse(req.body);
    res.json(await servicio(res.locals).actualizarEvento(id, datos));
  }),
);

calendario.delete(
  "/eventos/:id",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    res.json(await servicio(res.locals).eliminarEvento(id));
  }),
);
