import { Router } from "express";
import { z } from "zod";
import type { UsuarioSesion } from "../auth/session.js";
import { fechaSchema } from "../comun/fechas.js";
import { ah } from "../http.js";
import { ESTADOS_INDICADOR, ORIGENES_INDICADOR } from "../indicadores/modelos.js";
import { IndicadoresServicio } from "../indicadores/servicio.js";

export { ESTADOS_INDICADOR, ORIGENES_INDICADOR };

const indicadorCampos = {
  nombre: z.string().trim().min(1, "El nombre es obligatorio").max(200),
  meta: z.string().trim().min(1, "La meta es obligatoria").max(200),
  avance: z.string().trim().max(200),
  cumplimiento: z.coerce.number().int().min(0).max(100),
  estado: z.enum(ESTADOS_INDICADOR),
  responsable: z.string().trim().max(120),
  fecha: fechaSchema,
  origen: z.enum(ORIGENES_INDICADOR),
  edtFaseId: z.string().uuid("Fase del EDT inválida").nullable(),
  actividadesIds: z.array(z.string().uuid("Actividad del EDT inválida")).max(500),
};

const crearIndicadorSchema = z
  .object({
    proyectoId: z.string().trim().min(1).max(40),
    nombre: indicadorCampos.nombre,
    meta: indicadorCampos.meta,
    avance: indicadorCampos.avance.optional().default("Sin reportar"),
    cumplimiento: indicadorCampos.cumplimiento.optional().default(0),
    estado: indicadorCampos.estado.optional().default("Pendiente"),
    responsable: indicadorCampos.responsable.optional().default("Sin asignar"),
    fecha: indicadorCampos.fecha,
    origen: indicadorCampos.origen.optional().default("EDT"),
    edtFaseId: indicadorCampos.edtFaseId.optional().default(null),
    actividadesIds: indicadorCampos.actividadesIds.optional().default([]),
  })
  .strict()
  .refine((datos) => datos.origen === "Manual" || datos.edtFaseId !== null, {
    message: "Selecciona la fase del EDT para el indicador automático",
    path: ["edtFaseId"],
  });

const actualizarIndicadorSchema = z
  .object(indicadorCampos)
  .partial()
  .strict()
  .refine((datos) => Object.values(datos).some((valor) => valor !== undefined), {
    message: "Envía al menos un dato para actualizar",
  });

const servicio = (locals: { usuario?: unknown }) =>
  new IndicadoresServicio((locals.usuario as UsuarioSesion).nombre);

export const indicadores = Router();

indicadores.get(
  "/",
  ah(async (req, res) => {
    const proyectoId = typeof req.query.proyectoId === "string" ? req.query.proyectoId : null;
    res.json(await servicio(res.locals).listar(proyectoId));
  }),
);

indicadores.post(
  "/",
  ah(async (req, res) => {
    const datos = crearIndicadorSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crear(datos));
  }),
);

indicadores.patch(
  "/:id",
  ah(async (req, res) => {
    const id = z.string().trim().min(1).parse(req.params.id);
    const datos = actualizarIndicadorSchema.parse(req.body);
    res.json(await servicio(res.locals).actualizar(id, datos));
  }),
);

indicadores.delete(
  "/:id",
  ah(async (req, res) => {
    const id = z.string().trim().min(1).parse(req.params.id);
    res.json(await servicio(res.locals).eliminar(id));
  }),
);
