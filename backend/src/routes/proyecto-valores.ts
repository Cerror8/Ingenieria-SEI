import { Router } from "express";
import { z } from "zod";
import type { UsuarioSesion } from "../auth/session.js";
import { ah } from "../http.js";
import {
  actualizarValorProyectoSchema,
  crearValoresProyectoSchema,
} from "../proyecto-valores/modelos.js";
import { ProyectoValoresServicio } from "../proyecto-valores/servicio.js";

const servicio = (locals: { usuario?: unknown }) =>
  new ProyectoValoresServicio(locals.usuario as UsuarioSesion);

const proyectoIdSchema = z.string().trim().min(1);
const valorIdSchema = z.string().uuid("Valor inválido");

export const proyectoValores = Router();

proyectoValores.get(
  "/:proyectoId/valores",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    res.json(await servicio(res.locals).listar(proyectoId));
  }),
);

proyectoValores.post(
  "/:proyectoId/valores",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const datos = crearValoresProyectoSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crear(proyectoId, datos));
  }),
);

proyectoValores.patch(
  "/:proyectoId/valores/:valorId",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const valorId = valorIdSchema.parse(req.params.valorId);
    const datos = actualizarValorProyectoSchema.parse(req.body);
    res.json(await servicio(res.locals).actualizar(proyectoId, valorId, datos));
  }),
);

proyectoValores.delete(
  "/:proyectoId/valores/:valorId",
  ah(async (req, res) => {
    const proyectoId = proyectoIdSchema.parse(req.params.proyectoId);
    const valorId = valorIdSchema.parse(req.params.valorId);
    res.json(await servicio(res.locals).eliminar(proyectoId, valorId));
  }),
);
