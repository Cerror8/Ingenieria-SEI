import { Router } from "express";
import { z } from "zod";
import type { UsuarioSesion } from "../auth/session.js";
import { ContactosServicio } from "../contactos/servicio.js";
import { ah } from "../http.js";

const contactoSchema = z.object({
  nombre: z.string().trim().min(2, "Escribe el nombre del contacto").max(120),
  email: z.string().trim().toLowerCase().email("El correo no es válido").max(180),
  organizacion: z.string().trim().max(160).optional().default(""),
});

const actualizacionSchema = contactoSchema.partial().extend({
  activo: z.boolean().optional(),
});

const servicio = (locals: { usuario?: unknown }) =>
  new ContactosServicio((locals.usuario as UsuarioSesion).nombre);

export const contactos = Router();

contactos.get(
  "/",
  ah(async (req, res) => {
    const busca = typeof req.query.buscar === "string" ? req.query.buscar.trim() : "";
    res.json(await servicio(res.locals).listar(busca));
  }),
);

contactos.post(
  "/",
  ah(async (req, res) => {
    const datos = contactoSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crear(datos));
  }),
);

contactos.patch(
  "/:id",
  ah(async (req, res) => {
    const id = z.string().uuid("Contacto inválido").parse(req.params.id);
    const datos = actualizacionSchema.parse(req.body);
    res.json(await servicio(res.locals).actualizar(id, datos));
  }),
);
