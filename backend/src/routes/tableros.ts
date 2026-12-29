import { Router } from "express";
import { z } from "zod";
import type { UsuarioSesion } from "../auth/session.js";
import { ah } from "../http.js";
import { PRIORIDADES } from "../tableros/modelos.js";
import { TablerosServicio } from "../tableros/servicio.js";

const fechaSchema = z
  .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(""), z.null()])
  .optional()
  .transform((v) => (v ? v : null));

const tareaSchema = z.object({
  titulo: z.string().trim().min(1, "El título es obligatorio").max(200),
  descripcion: z.string().trim().max(1000).optional().default(""),
  // Vacío = tarea libre (sin proyecto), que vive en el tablero "Tareas libres".
  proyectoId: z.string().trim().max(40).nullable().optional().transform((v) => v || null),
  responsableId: z.string().uuid("Responsable inválido").nullable().optional(),
  edtActividadId: z.string().uuid("Actividad EDT inválida").nullable().optional(),
  prioridad: z.enum(PRIORIDADES).optional().default("Media"),
  fechaLimite: fechaSchema,
  etiqueta: z.string().trim().max(60).optional().default("General"),
});

const actualizacionSchema = z
  .object({
    titulo: z.string().trim().min(1, "El título es obligatorio").max(200).optional(),
    descripcion: z.string().trim().max(1000).optional(),
    responsableId: z.string().uuid("Responsable inválido").nullable().optional(),
    edtActividadId: z.string().uuid("Actividad EDT inválida").nullable().optional(),
    prioridad: z.enum(PRIORIDADES).optional(),
    fechaLimite: fechaSchema,
    etiqueta: z.string().trim().max(60).optional(),
  })
  .strict();

const devolucionSchema = z.object({
  motivo: z
    .string()
    .trim()
    .min(5, "Explica qué debe corregirse (mínimo 5 caracteres)")
    .max(1000),
});

const tableroSchema = z.object({
  nombre: z.string().trim().min(1, "El nombre es obligatorio").max(120),
  descripcion: z.string().trim().max(500).optional().default(""),
});

const servicio = (locals: { usuario?: unknown }) =>
  new TablerosServicio(locals.usuario as UsuarioSesion);

export const tableros = Router();

tableros.get(
  "/",
  ah(async (_req, res) => {
    res.json(await servicio(res.locals).listar());
  }),
);

tableros.get(
  "/general",
  ah(async (req, res) => {
    const proyectoId = typeof req.query.proyectoId === "string" ? req.query.proyectoId : null;
    const faseId = typeof req.query.faseId === "string" ? req.query.faseId : null;
    res.json(await servicio(res.locals).general(proyectoId, faseId));
  }),
);

tableros.post(
  "/",
  ah(async (req, res) => {
    const datos = tableroSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crearTablero(datos));
  }),
);

tableros.get(
  "/:id",
  ah(async (req, res) => {
    const tableroId = z.string().uuid().parse(req.params.id);
    res.json(await servicio(res.locals).ver(tableroId));
  }),
);

// Tarea libre (sin proyecto): el servidor la ubica en el tablero "Tareas libres".
tableros.post(
  "/libre/tareas",
  ah(async (req, res) => {
    const datos = tareaSchema.parse({ ...req.body, proyectoId: null, edtActividadId: null });
    const { tableroId } = await servicio(res.locals).tableroLibre();
    res.status(201).json(await servicio(res.locals).crearTarea(tableroId, datos));
  }),
);

tableros.post(
  "/:id/tareas",
  ah(async (req, res) => {
    const tableroId = z.string().uuid().parse(req.params.id);
    const datos = tareaSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crearTarea(tableroId, datos));
  }),
);

tableros.patch(
  "/:id/tareas/:tareaId",
  ah(async (req, res) => {
    const tableroId = z.string().uuid().parse(req.params.id);
    const tareaId = z.string().uuid().parse(req.params.tareaId);
    const datos = actualizacionSchema.parse(req.body);
    res.json(await servicio(res.locals).actualizarTarea(tableroId, tareaId, datos));
  }),
);

tableros.post(
  "/:id/tareas/:tareaId/entendido",
  ah(async (req, res) => {
    const tableroId = z.string().uuid().parse(req.params.id);
    const tareaId = z.string().uuid().parse(req.params.tareaId);
    res.json(await servicio(res.locals).entendido(tableroId, tareaId));
  }),
);

tableros.post(
  "/:id/tareas/:tareaId/enviar-revision",
  ah(async (req, res) => {
    const tableroId = z.string().uuid().parse(req.params.id);
    const tareaId = z.string().uuid().parse(req.params.tareaId);
    res.json(await servicio(res.locals).enviarRevision(tableroId, tareaId));
  }),
);

tableros.post(
  "/:id/tareas/:tareaId/aprobar",
  ah(async (req, res) => {
    const tableroId = z.string().uuid().parse(req.params.id);
    const tareaId = z.string().uuid().parse(req.params.tareaId);
    res.json(await servicio(res.locals).aprobar(tableroId, tareaId));
  }),
);

tableros.post(
  "/:id/tareas/:tareaId/devolver",
  ah(async (req, res) => {
    const tableroId = z.string().uuid().parse(req.params.id);
    const tareaId = z.string().uuid().parse(req.params.tareaId);
    const datos = devolucionSchema.parse(req.body);
    res.json(await servicio(res.locals).devolver(tableroId, tareaId, datos.motivo));
  }),
);

tableros.delete(
  "/:id/tareas/:tareaId",
  ah(async (req, res) => {
    const tableroId = z.string().uuid().parse(req.params.id);
    const tareaId = z.string().uuid().parse(req.params.tareaId);
    res.json(await servicio(res.locals).eliminar(tableroId, tareaId));
  }),
);
