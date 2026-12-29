import { z } from "zod";

export const EXTENSIONES_ADJUNTOS = new Set([
  ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".csv", ".ppt", ".pptx",
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".heic",
  ".txt", ".rtf", ".odt", ".ods", ".odp",
  ".zip", ".rar", ".7z", ".eml", ".msg",
]);

export const comentarioSchema = z.object({
  contenido: z.string().trim().min(1, "Escribe un comentario").max(2000),
});

export type TareaRef = { id: string; titulo: string };

export type ComentarioFila = {
  id: string;
  contenido: string;
  autor: string;
  usuarioId: string | null;
  autorFoto: string | null;
  creadoEn: string;
};

export type AdjuntoFila = {
  id: string;
  nombre: string;
  mime: string | null;
  tamano: number;
  usuarioId: string | null;
  subidoPor: string;
  autorFoto: string | null;
  creadoEn: string;
};

export type AdjuntoNuevo = {
  tareaId: string;
  usuarioId: string;
  nombre: string;
  ruta: string;
  mime: string | null;
  tamano: number;
  /** Fecha del documento (la pide la interfaz al subir); por defecto, hoy. */
  fechaDocumento: string | null;
};

export type AdjuntoArchivo = {
  usuarioId: string | null;
  ruta: string;
  nombre: string;
  mime: string | null;
};

export type ComentarioAutor = { usuarioId: string | null };
