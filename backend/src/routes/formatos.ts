import { Router, type RequestHandler } from "express";
import { esAdministrativo } from "../auth/permisos.js";
import type { UsuarioSesion } from "../auth/session.js";
import {
  actualizarFormatoSchema,
  formatoSchema,
  registroSchema,
  exportarFormatoSchema,
  sincronizarRegistrosSchema,
} from "../formatos/modelos.js";
import { FormatosServicio } from "../formatos/servicio.js";
import { ah, HttpError } from "../http.js";

const requiereAdmin: RequestHandler = (_req, res, next) => {
  const usuario = res.locals.usuario as UsuarioSesion;
  if (!esAdministrativo(usuario)) {
    next(new HttpError(403, "Solo un administrador puede gestionar los formatos"));
    return;
  }
  next();
};

const servicio = (locals: Record<string, unknown>) =>
  new FormatosServicio(locals.usuario as UsuarioSesion);

export const formatos = Router();

formatos.get(
  "/",
  ah(async (_req, res) => {
    res.json(await servicio(res.locals).listar());
  }),
);

formatos.post(
  "/",
  requiereAdmin,
  ah(async (req, res) => {
    const datos = formatoSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crear(datos));
  }),
);

formatos.patch(
  "/:id",
  requiereAdmin,
  ah(async (req, res) => {
    const datos = actualizarFormatoSchema.parse(req.body);
    res.json(await servicio(res.locals).actualizar(req.params.id, datos));
  }),
);

formatos.delete(
  "/:id",
  requiereAdmin,
  ah(async (req, res) => {
    res.json(await servicio(res.locals).eliminar(req.params.id));
  }),
);

formatos.get(
  "/:id/registros",
  ah(async (req, res) => {
    res.json(await servicio(res.locals).registros(req.params.id));
  }),
);

formatos.post(
  "/:id/exportar",
  ah(async (req, res) => {
    const datos = exportarFormatoSchema.parse(req.body);
    const { nombre, contenido } = await servicio(res.locals).exportar(req.params.id, datos);
    const archivo = `${nombre}${datos.proyecto ? ` - ${datos.proyecto.nombre}` : ""}`
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 _.-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 90) || "Formato";
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${archivo}.xlsx"`);
    res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
    res.send(contenido);
  }),
);

formatos.post(
  "/:id/registros/sincronizar",
  ah(async (req, res) => {
    const cambios = sincronizarRegistrosSchema.parse(req.body);
    res.json(await servicio(res.locals).sincronizarRegistros(req.params.id, cambios));
  }),
);

formatos.post(
  "/:id/registros",
  ah(async (req, res) => {
    const datos = registroSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crearRegistro(req.params.id, datos.valores));
  }),
);
