import crypto from "node:crypto";
import { Router } from "express";
import { CronServicio } from "../cron/servicio.js";
import { ah } from "../http.js";

export const cron = Router();
const servicio = new CronServicio();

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
