import { Router } from "express";
import { DashboardServicio } from "../dashboard/servicio.js";
import { ah } from "../http.js";

export const dashboard = Router();
const servicio = new DashboardServicio();

dashboard.get(
  "/",
  ah(async (req, res) => {
    const linea =
      typeof req.query.linea === "string" && req.query.linea.trim()
        ? req.query.linea.trim()
        : null;

    res.json(await servicio.resumen(linea));
  }),
);
