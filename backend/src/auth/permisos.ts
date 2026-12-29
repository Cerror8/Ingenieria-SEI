import type { NextFunction, Request, Response } from "express";
import { pool } from "../db.js";
import { HttpError } from "../http.js";
import type { UsuarioSesion } from "./session.js";

/**
 * Roles de SE Ingeniería SAS.
 * - admin: todo, incluida la gestión de usuarios, cajas menores y SECOP.
 * - licitador: los mismos permisos de administrador, más el de licitar; recibe los avisos de SECOP.
 * - contador: ve todos los proyectos y maneja toda la contabilidad: presupuesto contractual, desembolsos,
 *   otros valores, contabilidad de obra y caja menor. Todo módulo contable nuevo (por ejemplo una caja
 *   menor propia) se protege con requierePermiso("finanzas"), que ya lo incluye.
 * - usuario: equipo interno; todo lo de las obras (proyectos, tableros, documentos, contabilidad de obra y caja menor) y la IA.
 * - externo: solo ve los proyectos que se le asignan en «proyecto_miembros», en modo consulta;
 *   puede ver y descargar documentos y formatos, y usar la IA limitada a sus proyectos.
 */
export const ROLES = ["admin", "licitador", "contador", "usuario", "externo"] as const;
export type Rol = (typeof ROLES)[number];

export type Permiso =
  | "administracion" // acciones que antes exigían rol admin (eliminar, catálogos, formatos)
  | "usuarios" // crear usuarios, aprobar solicitudes y cambiar roles
  | "finanzas" // contabilidad de obra, caja menor y cualquier módulo contable que se agregue
  | "secop" // módulo de oportunidades SECOP y sus avisos
  | "licitar" // preparar y presentar ofertas
  | "ia" // asistente de IA
  | "todos_los_proyectos"; // ver proyectos sin estar asignado

const MATRIZ: Record<Rol, readonly Permiso[]> = {
  admin: ["administracion", "usuarios", "finanzas", "secop", "licitar", "ia", "todos_los_proyectos"],
  licitador: ["administracion", "usuarios", "finanzas", "secop", "licitar", "ia", "todos_los_proyectos"],
  contador: ["finanzas", "ia", "todos_los_proyectos"],
  // Usuario: todo lo de las obras (incluida la contabilidad de obra y la caja menor) y la IA.
  usuario: ["finanzas", "ia", "todos_los_proyectos"],
  // Externo: consulta sus proyectos asignados, descarga formatos y usa la IA solo sobre esos proyectos.
  externo: ["ia"],
};

export function puede(usuario: Pick<UsuarioSesion, "rol"> | null | undefined, permiso: Permiso): boolean {
  if (!usuario) return false;
  return (MATRIZ[usuario.rol as Rol] ?? []).includes(permiso);
}

/** Roles con nivel de administrador (admin y licitador). */
export const ROLES_ADMINISTRATIVOS: readonly Rol[] = ROLES.filter((rol) =>
  MATRIZ[rol].includes("administracion"),
);

export function esAdministrativo(usuario: Pick<UsuarioSesion, "rol"> | null | undefined): boolean {
  return puede(usuario, "administracion");
}

export function permisosDe(rol: Rol): readonly Permiso[] {
  return MATRIZ[rol] ?? [];
}

export function requierePermiso(permiso: Permiso) {
  return (_req: Request, res: Response, next: NextFunction) => {
    const usuario = res.locals.usuario as UsuarioSesion | undefined;
    if (!usuario) return res.status(401).json({ error: "No autenticado" });
    if (!puede(usuario, permiso)) {
      return res.status(403).json({ error: "Tu rol no tiene acceso a esta sección" });
    }
    next();
  };
}

/** Bloquea a los usuarios externos en las secciones internas de la plataforma. */
export function soloInternos(_req: Request, res: Response, next: NextFunction) {
  const usuario = res.locals.usuario as UsuarioSesion | undefined;
  if (usuario?.rol === "externo") {
    return res.status(403).json({ error: "Tu cuenta solo tiene acceso a los proyectos asignados" });
  }
  next();
}

/** Para externos, solo se permiten consultas (GET). */
export function externoSoloLectura(req: Request, res: Response, next: NextFunction) {
  const usuario = res.locals.usuario as UsuarioSesion | undefined;
  if (usuario?.rol === "externo" && req.method !== "GET") {
    return res.status(403).json({ error: "Tu cuenta es de consulta" });
  }
  next();
}

/** Formatos para externos: listar y descargar (exportar a Excel), sin ver registros internos. */
export function externoFormatos(req: Request, res: Response, next: NextFunction) {
  const usuario = res.locals.usuario as UsuarioSesion | undefined;
  if (usuario?.rol !== "externo") return next();
  const ruta = req.path.replace(/\/+$/, "");
  const permitido =
    (req.method === "GET" && !/\/registros$/.test(ruta)) ||
    (req.method === "POST" && /^\/[^/]+\/exportar$/.test(ruta));
  if (!permitido) return res.status(403).json({ error: "Tu cuenta solo puede ver y descargar formatos" });
  next();
}

/** IA para externos: solo el chat (limitado a sus proyectos) y el estado. */
export function externoIA(req: Request, res: Response, next: NextFunction) {
  const usuario = res.locals.usuario as UsuarioSesion | undefined;
  if (usuario?.rol !== "externo") return next();
  const ruta = req.path.replace(/\/+$/, "");
  if (!["/chat", "/estado"].includes(ruta)) {
    return res.status(403).json({ error: "Tu cuenta solo puede usar el chat de la IA" });
  }
  next();
}

/** Documentos para externos: consultar y subir (la ruta valida que tenga acceso de edición). */
export function externoDocumentos(req: Request, res: Response, next: NextFunction) {
  const usuario = res.locals.usuario as UsuarioSesion | undefined;
  if (usuario?.rol !== "externo") return next();
  const ruta = req.path.replace(/\/+$/, "");
  // GET: consultar; POST "/": subir (si tiene edición); DELETE "/:id": borrar lo que él mismo subió.
  if (req.method === "GET" || (req.method === "POST" && ruta === "") || (req.method === "DELETE" && /^\/[^/]+$/.test(ruta))) {
    return next();
  }
  return res.status(403).json({ error: "Tu cuenta es de consulta" });
}

/** ¿El usuario tiene acceso de edición al proyecto (proyecto_miembros.acceso = 'edicion')? */
export async function accesoEdicion(usuarioId: string, proyectoId: string): Promise<boolean> {
  const { rows } = await pool.query(
    "SELECT 1 FROM proyecto_miembros WHERE usuario_id = $1 AND proyecto_id = $2 AND acceso = 'edicion'",
    [usuarioId, proyectoId],
  );
  return rows.length > 0;
}

/** Ids de proyectos asignados a un usuario. */
export async function proyectosAsignados(usuarioId: string): Promise<string[]> {
  const { rows } = await pool.query<{ proyecto_id: string }>(
    "SELECT proyecto_id FROM proyecto_miembros WHERE usuario_id = $1",
    [usuarioId],
  );
  return rows.map((fila) => fila.proyecto_id);
}

/** Lanza 404 si el usuario no puede ver el proyecto (se usa 404 para no revelar que existe). */
export async function asegurarAccesoProyecto(
  usuario: UsuarioSesion,
  proyectoId: string | null | undefined,
): Promise<void> {
  if (puede(usuario, "todos_los_proyectos")) return;
  if (!proyectoId) throw new HttpError(404, "Proyecto no encontrado");
  const { rows } = await pool.query(
    "SELECT 1 FROM proyecto_miembros WHERE usuario_id = $1 AND proyecto_id = $2",
    [usuario.id, proyectoId],
  );
  if (rows.length === 0) throw new HttpError(404, "Proyecto no encontrado");
}

/** Correos de los usuarios activos que tienen un permiso; sirve para los avisos de SECOP. */
export async function correosConPermiso(permiso: Permiso): Promise<string[]> {
  const roles = ROLES.filter((rol) => MATRIZ[rol].includes(permiso));
  const { rows } = await pool.query<{ email: string }>(
    "SELECT lower(email) AS email FROM usuarios WHERE activo = true AND rol = ANY($1::text[]) ORDER BY nombre",
    [roles],
  );
  return rows.map((fila) => fila.email);
}
