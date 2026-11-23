import { Router } from "express";
import { EstructurasServicio } from "../estructuras/servicio.js";
import { ah } from "../http.js";

export const estructuras = Router();
const servicio = new EstructurasServicio();

estructuras.get("/", (_req, res) => {
  res.json(servicio.listar());
});

estructuras.get(
  "/:id",
  ah(async (req, res) => {
    res.json(servicio.detalle(req.params.id));
  }),
);
