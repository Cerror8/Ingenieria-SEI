import { Router } from "express";
import { esAdministrativo } from "../auth/permisos.js";
import { z } from "zod";
import type { UsuarioSesion } from "../auth/session.js";
import { ah, HttpError } from "../http.js";
import { correoConfigurado } from "../lib/correo.js";
import { ESTADOS_EDT, TIPOS_ACTIVIDAD_EDT, type CamposEnviados } from "../edt/modelos.js";
import { EdtServicio } from "../edt/servicio.js";

const fechaSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha debe tener formato AAAA-MM-DD")
  .nullable()
  .optional();

const baseActividad = {
  nombre: z.string().trim().max(300).default(""),
  descripcion: z.string().trim().max(2000).optional().default(""),
  tipo: z.enum(TIPOS_ACTIVIDAD_EDT).optional().default("Actividad"),
  prioridad: z.enum(["Alta", "Media", "Baja"]).optional().default("Alta"),
  requiereDocumento: z.boolean().optional(),
  noAplica: z.boolean().optional(),
  carpeta: z.string().trim().max(300).nullable().optional(),
  responsable: z.string().trim().max(120).nullable().optional(),
  responsableId: z.string().uuid("Responsable inválido").nullable().optional(),
  contactoExternoId: z.string().uuid("Contacto externo inválido").nullable().optional(),
  fechaCumplimiento: fechaSchema,
  estado: z.enum(ESTADOS_EDT).optional().default("No realizado"),
  requisitoIds: z.array(z.string().uuid("Requisito inválido")).max(20).optional(),
  formatoIds: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
};

const crearSchema = z.object({
  ...baseActividad,
  faseId: z.string().uuid("La fase es inválida"),
});

const actualizarSchema = z
  .object({
    ...baseActividad,
    faseId: z.string().uuid("La fase es inválida").optional(),
    padreId: z.string().uuid("El predecesor es inválido").nullable().optional(),
  })
  .partial()
  .strict();

const faseSchema = z.object({
  nombre: z.string().trim().min(1, "El nombre de la fase es obligatorio").max(120),
  descripcion: z.string().trim().max(500).optional().default(""),
  dependeDeFaseId: z.string().uuid("La fase anterior es inválida").nullable().optional(),
});

const correoSchema = z.object({
  mensaje: z.string().trim().max(2000).optional(),
});

export const edt = Router();

const servicio = (locals: { usuario?: unknown }) => {
  const usuario = locals.usuario as UsuarioSesion;
  return new EdtServicio(usuario.nombre, usuario.email);
};

const enviados = (body: unknown): CamposEnviados =>
  new Set(Object.keys((body ?? {}) as Record<string, unknown>));

edt.get(
  "/:proyectoId",
  ah(async (req, res) => {
    const proyectoId = z.string().trim().min(1).parse(req.params.proyectoId);
    res.json(await servicio(res.locals).obtenerEdt(proyectoId));
  }),
);

edt.post(
  "/:proyectoId/fases",
  ah(async (req, res) => {
    const proyectoId = z.string().trim().min(1).parse(req.params.proyectoId);
    const datos = faseSchema.parse(req.body);
    const { fase } = await servicio(res.locals).crearFase(proyectoId, datos);
    res.status(201).json({ fase });
  }),
);

edt.patch(
  "/fases/:id",
  ah(async (req, res) => {
    const id = z.string().uuid("Fase inválida").parse(req.params.id);
    const datos = faseSchema.partial().parse(req.body);
    const { fase } = await servicio(res.locals).actualizarFase(id, datos);
    res.json({ fase });
  }),
);

edt.delete(
  "/fases/:id",
  ah(async (req, res) => {
    const id = z.string().uuid("Fase inválida").parse(req.params.id);
    res.json(await servicio(res.locals).eliminarFase(id));
  }),
);

edt.post(
  "/:proyectoId",
  ah(async (req, res) => {
    const proyectoId = z.string().trim().min(1).parse(req.params.proyectoId);
    const datos = crearSchema.parse(req.body);
    const resultado = await servicio(res.locals).crearActividad(
      proyectoId,
      datos,
      enviados(req.body),
    );
    res.status(201).json(resultado);
  }),
);

edt.patch(
  "/actividades/:id",
  ah(async (req, res) => {
    const id = z.string().uuid("Actividad inválida").parse(req.params.id);
    const datos = actualizarSchema.parse(req.body);
    res.json(await servicio(res.locals).actualizarActividad(id, datos, enviados(req.body)));
  }),
);

edt.delete(
  "/actividades/:id",
  ah(async (req, res) => {
    const id = z.string().uuid("Actividad inválida").parse(req.params.id);
    res.json(await servicio(res.locals).eliminarActividad(id));
  }),
);

edt.post(
  "/:proyectoId/plantilla",
  ah(async (req, res) => {
    const proyectoId = z.string().trim().min(1).parse(req.params.proyectoId);
    const payload = await servicio(res.locals).cargarPlantilla(proyectoId);
    res.status(payload.creados > 0 ? 201 : 200).json(payload);
  }),
);

// Envía al contacto externo el detalle de la actividad. La referencia `[SEI-ACT:<id>]`
// del asunto permite que la respuesta llegue de vuelta a esta misma actividad.
edt.post(
  "/actividades/:id/correo",
  ah(async (req, res) => {
    if (!correoConfigurado()) {
      throw new HttpError(503, "El envío de correo no está configurado (SMTP).");
    }
    const datos = correoSchema.parse(req.body ?? {});
    const id = z.string().uuid("Actividad inválida").parse(req.params.id);
    res.json(await servicio(res.locals).enviarCorreo(id, datos.mensaje ?? ""));
  }),
);

edt.post(
  "/correos/sincronizar",
  ah(async (req, res) => {
    if (!esAdministrativo(res.locals.usuario as UsuarioSesion)) {
      throw new HttpError(403, "Solo un administrador puede sincronizar el correo.");
    }
    const proyectoId =
      typeof req.query.proyectoId === "string" ? z.string().trim().min(1).max(80).parse(req.query.proyectoId) : null;
    const resultado = await servicio(res.locals).sincronizarCorreos(proyectoId);
    res.json({ ok: true, ...resultado });
  }),
);
