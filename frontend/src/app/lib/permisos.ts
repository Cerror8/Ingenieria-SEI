import type { Rol } from "../types";

// Copia de backend/src/auth/permisos.ts: el backend es quien decide; aquí solo se
// ocultan las opciones que el rol no puede usar.
export type Permiso =
  | "administracion"
  | "usuarios"
  | "finanzas"
  | "secop"
  | "licitar"
  | "ia"
  | "todos_los_proyectos";

const MATRIZ: Record<Rol, readonly Permiso[]> = {
  admin: ["administracion", "usuarios", "finanzas", "secop", "licitar", "ia", "todos_los_proyectos"],
  licitador: ["administracion", "usuarios", "finanzas", "secop", "licitar", "ia", "todos_los_proyectos"],
  contador: ["finanzas", "ia", "todos_los_proyectos"],
  // Usuario: todo lo de las obras (incluida la contabilidad de obra y la caja menor) y la IA.
  usuario: ["finanzas", "ia", "todos_los_proyectos"],
  // Externo: consulta sus proyectos asignados, descarga formatos y usa la IA solo sobre esos proyectos.
  externo: ["ia"],
};

export const ROL_ETIQUETA: Record<Rol, string> = {
  admin: "Administrador",
  licitador: "Licitador",
  contador: "Contador",
  usuario: "Usuario",
  externo: "Externo",
};

export function puede(rol: Rol | null | undefined, permiso: Permiso): boolean {
  return rol ? MATRIZ[rol]?.includes(permiso) ?? false : false;
}

export const esAdministrativo = (rol: Rol | null | undefined) => puede(rol, "administracion");
export const esExterno = (rol: Rol | null | undefined) => rol === "externo";
