import { Router } from "express";
import { AuditoriaServicio } from "../auditoria/servicio.js";
import { ah } from "../http.js";

export const auditoria = Router();
const servicio = new AuditoriaServicio();

auditoria.get(
  "/",
  ah(async (req, res) => {
    const registro = typeof req.query.registro === "string" ? req.query.registro : null;
    const limite = Math.min(Number(req.query.limite ?? 50) || 50, 200);

    res.json(await servicio.listar(registro, limite));
  }),
);
