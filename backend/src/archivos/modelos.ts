import path from "node:path";
import { z } from "zod";
import { HttpError } from "../http.js";

export const CARPETAS = ["documentos", "valores", "tareas", "paquetes"] as const;
export type CarpetaSubida = (typeof CARPETAS)[number];

export const carpetaSchema = z.enum(CARPETAS);

export const EXTENSIONES = new Set([
  ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".csv", ".ppt", ".pptx",
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".heic",
  ".txt", ".rtf", ".odt", ".ods", ".odp",
  ".zip", ".rar", ".7z", ".eml", ".msg",
]);

export const MAXIMO_POR_CARPETA: Record<CarpetaSubida, number> = {
  documentos: 20 * 1024 * 1024,
  valores: 30 * 1024 * 1024,
  tareas: 20 * 1024 * 1024,
  paquetes: 100 * 1024 * 1024,
};

export function validarRutaSubida(pathname: string, carpeta: CarpetaSubida): void {
  if (!pathname.startsWith(`${carpeta}/`)) throw new HttpError(400, "Ruta no permitida");

  const extension = path.extname(pathname).toLowerCase();
  const permitida = carpeta === "paquetes" ? extension === ".zip" : EXTENSIONES.has(extension);
  if (!permitida) throw new HttpError(400, "Formato no permitido");
}
