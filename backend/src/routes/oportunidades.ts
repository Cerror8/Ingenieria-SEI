import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { requireAdmin, type UsuarioSesion } from "../auth/session.js";
import { ah } from "../http.js";
import { configuracionSchema, decisionSchema, listarSchema } from "../oportunidades/modelos.js";
import { OportunidadesServicio } from "../oportunidades/servicio.js";

export const oportunidades = Router();
// Todo el módulo SECOP (listado, avisos, filtros, decisiones e IA) es solo para administradores.
oportunidades.use(requireAdmin);
const servicio = new OportunidadesServicio();
const usuarioDe = (locals: Record<string, unknown>) => locals.usuario as UsuarioSesion;
const idSchema = z.string().trim().min(1).max(80);

// Cada análisis consume cuota de la API de Claude.
const limitadorIA = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (_req, res) => (res.locals.usuario as UsuarioSesion | undefined)?.id ?? "anonimo",
  message: { error: "Hiciste muchos análisis con IA. Espera unos minutos." },
});

oportunidades.get(
  "/",
  ah(async (req, res) => {
    res.json(await servicio.listar(usuarioDe(res.locals), listarSchema.parse(req.query)));
  }),
);

oportunidades.get(
  "/avisos",
  ah(async (_req, res) => {
    res.json(await servicio.avisos(usuarioDe(res.locals)));
  }),
);

oportunidades.post(
  "/visto",
  ah(async (_req, res) => {
    res.json(await servicio.marcarVisto(usuarioDe(res.locals)));
  }),
);

oportunidades.get(
  "/configuracion",
  ah(async (_req, res) => {
    res.json(await servicio.configuracion(usuarioDe(res.locals)));
  }),
);

oportunidades.patch(
  "/configuracion",
  ah(async (req, res) => {
    res.json(await servicio.guardarConfiguracion(usuarioDe(res.locals), configuracionSchema.parse(req.body)));
  }),
);

oportunidades.post(
  "/sincronizar",
  ah(async (_req, res) => {
    res.json(await servicio.sincronizarManual(usuarioDe(res.locals)));
  }),
);

oportunidades.patch(
  "/:id/decision",
  ah(async (req, res) => {
    const { decision, nota } = decisionSchema.parse(req.body);
    res.json(await servicio.decidir(usuarioDe(res.locals), idSchema.parse(req.params.id), decision, nota));
  }),
);

oportunidades.post(
  "/:id/analizar",
  limitadorIA,
  ah(async (req, res) => {
    res.json(await servicio.analizar(usuarioDe(res.locals), idSchema.parse(req.params.id)));
  }),
);
