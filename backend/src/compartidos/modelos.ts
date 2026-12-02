import { z } from "zod";

export const compartidoCreacionSchema = z.object({
  proyectoId: z.string().trim().min(1, "El proyecto es obligatorio"),
  carpeta: z.string().trim().min(1, "Selecciona una carpeta").max(300),
  etiqueta: z.string().trim().max(120).optional().default(""),
  permiteSubida: z.boolean().optional().default(true),
  diasVigencia: z.number().int().min(1).max(365).nullable().optional(),
});

export type DatosCompartido = z.infer<typeof compartidoCreacionSchema>;

export type SolicitudExterna = {
  ip: string;
  agente: string;
};

export function nombreCarpeta(ruta: string): string {
  const partes = ruta.split("/").filter(Boolean);
  return partes[partes.length - 1] ?? ruta;
}
