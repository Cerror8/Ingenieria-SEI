import crypto from "node:crypto";
import { Router } from "express";
import { CronServicio } from "../cron/servicio.js";
import { OportunidadesServicio } from "../oportunidades/servicio.js";
import { ah } from "../http.js";

export const cron = Router();
const servicio = new CronServicio();
const oportunidadesServicio = new OportunidadesServicio();

function autorizado(authorization: string | undefined): boolean {
  const secreto = process.env.CRON_SECRET;
  if (!secreto) return false;

  const esperado = Buffer.from(`Bearer ${secreto}`);
  const recibido = Buffer.from(authorization ?? "");
  return recibido.length === esperado.length && crypto.timingSafeEqual(recibido, esperado);
}

cron.get(
  "/recordatorios",
  ah(async (req, res) => {
    if (!autorizado(req.get("authorization"))) {
      res.status(401).json({ error: "No autorizado" });
      return;
    }

    res.json(await servicio.recordatorios());
  }),
);

cron.get(
  "/correos",
  ah(async (req, res) => {
    if (!autorizado(req.get("authorization"))) {
      res.status(401).json({ error: "No autorizado" });
      return;
    }

    res.json(await servicio.correos());
  }),
);

cron.get(
  "/respaldo",
  ah(async (req, res) => {
    if (!autorizado(req.get("authorization"))) {
      res.status(401).json({ error: "No autorizado" });
      return;
    }

    res.json(await servicio.respaldo());
  }),
);

// Oportunidades SECOP II. Vercel Hobby solo permite crons diarios, así que estas rutas
// las llama el flujo de GitHub Actions .github/workflows/oportunidades.yml con el mismo CRON_SECRET.
cron.get(
  "/oportunidades",
  ah(async (req, res) => {
    if (!autorizado(req.get("authorization"))) {
      res.status(401).json({ error: "No autorizado" });
      return;
    }

    res.json(await oportunidadesServicio.corridaProgramada({ avisar: req.query.avisar !== "no" }));
  }),
);

cron.get(
  "/oportunidades-resumen",
  ah(async (req, res) => {
    if (!autorizado(req.get("authorization"))) {
      res.status(401).json({ error: "No autorizado" });
      return;
    }

    res.json(await oportunidadesServicio.resumenDiario());
  }),
);
