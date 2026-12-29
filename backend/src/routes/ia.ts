import { Router, type RequestHandler } from "express";
import rateLimit from "express-rate-limit";
import type { UsuarioSesion } from "../auth/session.js";
import { ah, HttpError } from "../http.js";
import { iaPermitida } from "../ia/cliente.js";
import {
  borradorInformeSchema,
  chatIASchema,
  extraerApuSchema,
  llenarFormatoSchema,
  revisarFormatoSchema,
} from "../ia/modelos.js";
import { IAServicio } from "../ia/servicio.js";

const servicio = (locals: Record<string, unknown>) => new IAServicio(locals.usuario as UsuarioSesion);

// Cada consulta consume cuota de NVIDIA: límite por usuario para evitar abusos.
const limitadorIA = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 40,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (_req, res) => (res.locals.usuario as UsuarioSesion | undefined)?.id ?? "anonimo",
  message: { error: "Hiciste muchas consultas a la IA. Espera unos minutos." },
});

export const ia = Router();

// La IA es para todos los roles (permiso «ia»); a los externos se les limita a sus proyectos.
const soloPermitidos: RequestHandler = (_req, res, next) => {
  const usuario = res.locals.usuario as UsuarioSesion | undefined;
  if (!usuario || !iaPermitida(usuario.rol)) {
    next(new HttpError(403, "Tu rol no tiene acceso al asistente de IA."));
    return;
  }
  next();
};

ia.get("/estado", (_req, res) => {
  res.json(servicio(res.locals).estado());
});

ia.post(
  "/chat",
  soloPermitidos,
  limitadorIA,
  ah(async (req, res) => {
    const datos = chatIASchema.parse(req.body);
    res.json(await servicio(res.locals).chat(datos));
  }),
);

ia.post(
  "/informe",
  soloPermitidos,
  limitadorIA,
  ah(async (req, res) => {
    const datos = borradorInformeSchema.parse(req.body);
    res.json(await servicio(res.locals).borradorInforme(datos));
  }),
);

ia.post(
  "/formato/llenar",
  soloPermitidos,
  limitadorIA,
  ah(async (req, res) => {
    const datos = llenarFormatoSchema.parse(req.body);
    res.json(await servicio(res.locals).llenarFormato(datos));
  }),
);

ia.post(
  "/formato/revisar",
  soloPermitidos,
  limitadorIA,
  ah(async (req, res) => {
    const datos = revisarFormatoSchema.parse(req.body);
    res.json(await servicio(res.locals).revisarFormato(datos));
  }),
);

ia.post(
  "/apu",
  soloPermitidos,
  limitadorIA,
  ah(async (req, res) => {
    const datos = extraerApuSchema.parse(req.body);
    res.json(await servicio(res.locals).extraerApus(datos));
  }),
);
