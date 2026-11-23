import { Router } from "express";
import { z } from "zod";
import { requireAdmin, type UsuarioSesion } from "../auth/session.js";
import { ah, HttpError } from "../http.js";
import {
  actualizarActividadSchema,
  actualizarProyectoSchema,
  crearActividadSchema,
  desembolsoSchema,
  eliminacionProyectoSchema,
  proyectoSchema,
} from "../proyectos/modelos.js";
import { ProyectosServicio } from "../proyectos/servicio.js";

const servicio = (locals: { usuario?: unknown }) =>
  new ProyectosServicio(locals.usuario as UsuarioSesion);

const idSchema = z.string().trim().min(1);

export const proyectos = Router();

proyectos.get(
  "/",
  ah(async (_req, res) => {
    res.json(await servicio(res.locals).listar());
  }),
);

proyectos.get(
  "/:id/eliminacion",
  requireAdmin,
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    res.json(await servicio(res.locals).eliminacion(id));
  }),
);

proyectos.get(
  "/:id",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    res.json(await servicio(res.locals).ver(id));
  }),
);

proyectos.get(
  "/:id/curva-s",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    res.json(await servicio(res.locals).curva(id));
  }),
);

proyectos.post(
  "/",
  ah(async (req, res) => {
    const datos = proyectoSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crear(datos));
  }),
);

proyectos.post(
  "/ejemplo",
  requireAdmin,
  ah(async (_req, res) => {
    const resultado = await servicio(res.locals).crearEjemplo();
    res.status(resultado.creado ? 201 : 200).json(resultado);
  }),
);

proyectos.patch(
  "/:id",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const datos = actualizarProyectoSchema.parse(req.body);
    res.json(await servicio(res.locals).actualizar(id, datos));
  }),
);

proyectos.post(
  "/:id/actividades",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const datos = crearActividadSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crearActividad(id, datos));
  }),
);

proyectos.patch(
  "/:id/actividades/:actividadId",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const actividadId = idSchema.parse(req.params.actividadId);
    const datos = actualizarActividadSchema.parse(req.body);
    res.json(await servicio(res.locals).actualizarActividad(id, actividadId, datos));
  }),
);

proyectos.delete(
  "/:id/actividades/:actividadId",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const actividadId = idSchema.parse(req.params.actividadId);
    res.json(await servicio(res.locals).eliminarActividad(id, actividadId));
  }),
);

proyectos.post(
  "/:id/desembolsos",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const datos = desembolsoSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crearDesembolso(id, datos));
  }),
);

proyectos.delete(
  "/:id/desembolsos/:desembolsoId",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const desembolsoId = z.string().uuid("Desembolso inválido").parse(req.params.desembolsoId);
    res.json(await servicio(res.locals).eliminarDesembolso(id, desembolsoId));
  }),
);

proyectos.delete(
  "/:id",
  requireAdmin,
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const { confirmacion, forzar } = eliminacionProyectoSchema.parse(req.body);
    if (confirmacion !== id) {
      throw new HttpError(400, "Confirma la eliminación con el código exacto del proyecto.");
    }
    res.json(await servicio(res.locals).eliminar(id, { forzar }));
  }),
);
