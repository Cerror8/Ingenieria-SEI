import type { UsuarioSesion } from "../auth/session.js";
import { esAdministrativo } from "../auth/permisos.js";
import { HttpError } from "../http.js";

export const PRIORIDADES = ["Alta", "Media", "Baja"] as const;
export type PrioridadTarea = (typeof PRIORIDADES)[number];

export const JOINS_TAREA = `
  LEFT JOIN usuarios u ON u.id = t.responsable_id
  LEFT JOIN usuarios c ON c.id = t.creado_por
  LEFT JOIN proyectos p ON p.id = t.proyecto_id
  LEFT JOIN usuarios pl ON pl.id = p.lider_id
  LEFT JOIN tableros b ON b.id = t.tablero_id
  LEFT JOIN usuarios bc ON bc.id = b.creado_por
  LEFT JOIN edt_actividades e ON e.id = t.edt_actividad_id
  LEFT JOIN edt_fases ef ON ef.id = e.fase_id
`;

export const CAMPOS_TAREA = `
  t.id, t.tablero_id AS "tableroId",
  b.nombre AS "tableroNombre",
  b.proyecto_id AS "tableroProyectoId", b.fase_id AS "tableroFaseId",
  b.tipo AS "tableroTipo", ef.nombre AS "faseNombre", ef.orden AS "faseOrden",
  t.proyecto_id AS "proyectoId", p.nombre AS "proyectoNombre",
  p.lider_id AS "proyectoLiderId", pl.nombre AS "proyectoLiderNombre",
  b.creado_por AS "tableroCreadoPor",
  bc.nombre AS "tableroCreadoPorNombre",
  t.titulo, t.descripcion, t.columna,
  t.responsable, t.responsable_id AS "responsableId",
  u.foto_url AS "responsableFoto",
  t.edt_actividad_id AS "edtActividadId",
  e.actividad AS "edtActividadNombre", e.etapa AS "edtEtapa", e.estado AS "edtEstado",
  e.tipo AS "edtTipo", e.requiere_documento AS "edtRequiereDocumento",
  t.creado_por AS "creadoPor", c.nombre AS "creadoPorNombre",
  t.prioridad, t.fecha_limite AS "fechaLimite", t.etiqueta, t.orden,
  t.completado_en AS "completadoEn",
  t.ultima_devolucion_en AS "ultimaDevolucionEn",
  (SELECT COUNT(*)::int FROM comentarios_tarea co WHERE co.tarea_id = t.id) AS "comentarios",
  (SELECT COUNT(*)::int FROM adjuntos_tarea a WHERE a.tarea_id = t.id) AS "adjuntos",
  t.creado_en AS "creadoEn", t.actualizado_en AS "actualizadoEn"
`;

export type Tarea = {
  id: string;
  tableroId: string;
  tableroNombre: string | null;
  tableroProyectoId: string | null;
  tableroFaseId: string | null;
  tableroTipo: string | null;
  faseNombre: string | null;
  faseOrden: number | null;
  proyectoId: string | null;
  proyectoNombre: string | null;
  proyectoLiderId: string | null;
  proyectoLiderNombre: string | null;
  tableroCreadoPor: string | null;
  tableroCreadoPorNombre: string | null;
  titulo: string;
  descripcion: string;
  columna: string;
  responsable: string;
  responsableId: string | null;
  responsableFoto: string | null;
  edtActividadId: string | null;
  edtActividadNombre: string | null;
  edtEtapa: number | null;
  edtEstado: string | null;
  edtTipo: string | null;
  edtRequiereDocumento: boolean | null;
  creadoPor: string | null;
  creadoPorNombre: string | null;
  prioridad: string;
  fechaLimite: string | null;
  etiqueta: string;
  orden: number;
  completadoEn: string | null;
  ultimaDevolucionEn: string | null;
  comentarios: number;
  adjuntos: number;
};

export const CAMPOS_TABLERO = `
  t.id, t.nombre, t.descripcion,
  t.proyecto_id AS "proyectoId", p.nombre AS "proyectoNombre",
  t.fase_id AS "faseId", f.nombre AS "faseNombre", f.orden AS "faseOrden",
  t.tipo,
  COUNT(ta.id)::int AS "totalTareas"
`;

export const JOINS_TABLERO = `
  LEFT JOIN proyectos p ON p.id = t.proyecto_id
  LEFT JOIN edt_fases f ON f.id = t.fase_id
  LEFT JOIN tareas_tablero ta ON ta.tablero_id = t.id
`;

export type TableroResumen = {
  id: string;
  nombre: string;
  descripcion: string;
  proyectoId: string | null;
  proyectoNombre: string | null;
  faseId: string | null;
  faseNombre: string | null;
  faseOrden: number | null;
  tipo: string;
  creadoPor: string | null;
  creadoPorNombre: string | null;
};

export const NOMBRE_TABLERO_LIBRE = "Tareas libres";

export type DatosTarea = {
  titulo: string;
  descripcion: string;
  proyectoId: string | null;
  responsableId?: string | null;
  edtActividadId?: string | null;
  prioridad: PrioridadTarea;
  fechaLimite: string | null;
  etiqueta: string;
};

export type CambiosTarea = {
  titulo?: string;
  descripcion?: string;
  responsableId?: string | null;
  edtActividadId?: string | null;
  prioridad?: PrioridadTarea;
  fechaLimite?: string | null;
  etiqueta?: string;
};

export function esGestor(usuario: UsuarioSesion, tarea: Tarea) {
  return (
    esAdministrativo(usuario) ||
    tarea.creadoPor === usuario.id ||
    tarea.proyectoLiderId === usuario.id ||
    tarea.tableroCreadoPor === usuario.id
  );
}

export function exigirAsignado(usuario: UsuarioSesion, tarea: Tarea) {
  if (!tarea.responsableId) {
    throw new HttpError(400, "La tarea no tiene una persona asignada.");
  }
  if (tarea.responsableId !== usuario.id) {
    throw new HttpError(403, "Solo la persona asignada puede realizar esta acción.");
  }
}

export function exigirGestor(usuario: UsuarioSesion, tarea: Tarea) {
  if (!esGestor(usuario, tarea)) {
    throw new HttpError(403, "Solo quien creó la tarea o lidera el proyecto puede hacerlo.");
  }
}
