import { z } from "zod";
import { fechaInformeSchema } from "../informes/modelos.js";

export const chatIASchema = z.object({
  proyectoId: z.string().trim().min(1).max(60).nullish(),
  mensajes: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(6000),
      }),
    )
    .min(1)
    .max(20)
    .refine((m) => m[m.length - 1]?.role === "user", "El último mensaje debe ser del usuario"),
});

export const TIPOS_BORRADOR = ["Semanal", "Mensual", "Ejecutivo"] as const;

export const borradorInformeSchema = z
  .object({
    proyectoId: z.string().trim().min(1).max(60),
    tipo: z.enum(TIPOS_BORRADOR),
    desde: fechaInformeSchema,
    hasta: fechaInformeSchema,
    notas: z.string().trim().max(4000).optional(),
  })
  .refine((d) => d.hasta >= d.desde, { message: "La fecha final no puede ser anterior a la inicial", path: ["hasta"] });

export type DatosChatIA = z.infer<typeof chatIASchema>;
export type DatosBorradorInforme = z.infer<typeof borradorInformeSchema>;

/** Texto de una hoja de Excel (filas separadas por saltos, celdas por " | ") para que la IA lea APU. */
export const extraerApuSchema = z.object({
  archivo: z.string().trim().min(1).max(300),
  hoja: z.string().trim().min(1).max(120),
  texto: z.string().min(20).max(60_000),
});

export type DatosExtraerApu = z.infer<typeof extraerApuSchema>;

const camposFormato = z.array(z.string().trim().min(1).max(120)).min(1).max(60);

/** Llenar un formato con IA: el texto (de un archivo o pegado) se convierte en filas con los campos del formato. */
export const llenarFormatoSchema = z.object({
  nombre: z.string().trim().min(1).max(200),
  descripcion: z.string().trim().max(1500).optional().default(""),
  campos: camposFormato,
  texto: z.string().trim().min(10).max(60_000),
  instrucciones: z.string().trim().max(2000).optional().default(""),
  valoresFijos: z.record(z.string(), z.string().max(300)).optional().default({}),
});

/** Revisión técnica con IA de las filas ya diligenciadas. */
export const revisarFormatoSchema = z.object({
  nombre: z.string().trim().min(1).max(200),
  descripcion: z.string().trim().max(1500).optional().default(""),
  campos: camposFormato,
  filas: z.array(z.record(z.string(), z.string().max(2000))).min(1).max(600),
});

export type DatosLlenarFormato = z.infer<typeof llenarFormatoSchema>;
export type DatosRevisarFormato = z.infer<typeof revisarFormatoSchema>;
