import { Router } from "express";
import { z } from "zod";
import { registrarAuditoria } from "../audit.js";
import { requierePermiso } from "../auth/permisos.js";
import type { UsuarioSesion } from "../auth/session.js";
import { pool, withTx } from "../db.js";
import { ah, HttpError } from "../http.js";
import {
  actualizarUsuarioSchema,
  aprobarUsuarioSchema,
  crearUsuarioSchema,
} from "../usuarios/modelos.js";
import { UsuariosServicio } from "../usuarios/servicio.js";

const idSchema = z.string().uuid();

const servicio = (locals: Record<string, unknown>) =>
  new UsuariosServicio(locals.usuario as UsuarioSesion);

export const usuarios = Router();

// Cualquier sesión activa puede consultar a quién asignar tareas.
usuarios.get(
  "/asignables",
  ah(async (_req, res) => {
    res.json(await servicio(res.locals).asignables());
  }),
);

usuarios.use(requierePermiso("usuarios"));

usuarios.get(
  "/",
  ah(async (_req, res) => {
    res.json(await servicio(res.locals).listar());
  }),
);

usuarios.post(
  "/",
  ah(async (req, res) => {
    const datos = crearUsuarioSchema.parse(req.body);
    res.status(201).json(await servicio(res.locals).crear(datos));
  }),
);

usuarios.patch(
  "/:id",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const datos = actualizarUsuarioSchema.parse(req.body);
    res.json(await servicio(res.locals).actualizar(id, datos));
  }),
);

usuarios.post(
  "/:id/aprobar",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const { rol } = aprobarUsuarioSchema.parse(req.body ?? {});
    res.json(await servicio(res.locals).aprobar(id, rol));
  }),
);

usuarios.post(
  "/:id/2fa/reset",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    res.json(await servicio(res.locals).restablecerTotp(id));
  }),
);

usuarios.delete(
  "/:id/solicitud",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    res.json(await servicio(res.locals).rechazarSolicitud(id));
  }),
);

// Proyectos asignados a un usuario (lo usan sobre todo las cuentas externas).
const asignacionSchema = z.object({
  proyectos: z
    .array(
      z.object({
        proyectoId: z.string().trim().min(1),
        acceso: z.enum(["lectura", "edicion"]).default("lectura"),
      }),
    )
    .max(200),
});

usuarios.get(
  "/:id/proyectos",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const { rows } = await pool.query(
      `SELECT m.proyecto_id AS "proyectoId", p.nombre, m.acceso
         FROM proyecto_miembros m
         JOIN proyectos p ON p.id = m.proyecto_id
        WHERE m.usuario_id = $1
        ORDER BY p.nombre`,
      [id],
    );
    res.json({ proyectos: rows });
  }),
);

usuarios.put(
  "/:id/proyectos",
  ah(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const { proyectos } = asignacionSchema.parse(req.body ?? {});
    const actor = res.locals.usuario as UsuarioSesion;
    await withTx(async (db) => {
      const { rows: existe } = await db.query("SELECT 1 FROM usuarios WHERE id = $1", [id]);
      if (!existe[0]) throw new HttpError(404, "Usuario no encontrado");
      await db.query("DELETE FROM proyecto_miembros WHERE usuario_id = $1", [id]);
      for (const { proyectoId, acceso } of proyectos) {
        const { rowCount } = await db.query(
          `INSERT INTO proyecto_miembros (proyecto_id, usuario_id, acceso, asignado_por)
           SELECT id, $2, $3, $4 FROM proyectos WHERE id = $1
           ON CONFLICT (proyecto_id, usuario_id) DO UPDATE SET acceso = EXCLUDED.acceso`,
          [proyectoId, id, acceso, actor.id],
        );
        if (!rowCount) throw new HttpError(400, `El proyecto ${proyectoId} no existe`);
      }
    });
    await registrarAuditoria({
      usuario: actor.nombre,
      accion: "Actualización",
      entidad: "Proyectos asignados",
      registro: id,
      nuevo: proyectos.map((p) => `${p.proyectoId} (${p.acceso})`).join(", ") || "Ninguno",
    });
    res.json({ ok: true, total: proyectos.length });
  }),
);
