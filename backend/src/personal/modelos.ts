import { z } from "zod";
import { HttpError } from "../http.js";

export const RAICES = ["proyectos", "documentacion"] as const;
export type RaizPersonal = (typeof RAICES)[number];

export const NOMBRE_RAIZ: Record<RaizPersonal, string> = {
  proyectos: "Proyectos personales",
  documentacion: "Documentación personal",
};

export const raizSchema = z.enum(RAICES);

export const carpetaNuevaSchema = z.object({
  raiz: raizSchema,
  rutaPadre: z.string().trim().max(400).optional().default(""),
  nombre: z.string().trim().min(1, "Indica el nombre de la carpeta").max(80),
});

export type DatosCarpetaPersonal = z.infer<typeof carpetaNuevaSchema>;

const PROHIBIDOS = new Set([".", "..", ""]);

export function validarSegmento(nombre: string): string {
  const limpio = nombre.trim().replaceAll("\\", "/");
  if (!limpio || limpio.includes("/") || PROHIBIDOS.has(limpio)) {
    throw new HttpError(400, "Nombre de carpeta no válido");
  }
  return limpio;
}

export function normalizarRuta(ruta: string): string {
  return ruta
    .split("/")
    .filter(Boolean)
    .map(validarSegmento)
    .join("/");
}

export function esTemaValido(prefijo: string, ruta: string): boolean {
  return ruta === prefijo || ruta.startsWith(`${prefijo}/`);
}
