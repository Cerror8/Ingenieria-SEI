import { z } from "zod";

export const PRIORIDADES_PERSONALES = ["Alta", "Media", "Baja"] as const;
export const COLUMNAS_PERSONALES = ["por-hacer", "en-curso", "completado"] as const;

const fechaCreacion = z
  .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(""), z.null()])
  .optional()
  .transform((valor) => (valor ? valor : null));

const fechaActualizacion = z
  .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(""), z.null()])
  .optional();

export const tareaPersonalSchema = z.object({
  titulo: z.string().trim().min(1, "El título es obligatorio").max(200),
  descripcion: z.string().trim().max(1000).optional().default(""),
  proyectoId: z.string().trim().max(40).nullable().optional(),
  prioridad: z.enum(PRIORIDADES_PERSONALES).optional().default("Media"),
  fechaLimite: fechaCreacion,
  etiqueta: z.string().trim().max(60).optional().default("Personal"),
  columna: z.enum(COLUMNAS_PERSONALES).optional().default("por-hacer"),
});

export const actualizacionPersonalSchema = z
  .object({
    titulo: z.string().trim().min(1, "El título es obligatorio").max(200).optional(),
    descripcion: z.string().trim().max(1000).optional(),
    proyectoId: z.string().trim().max(40).nullable().optional(),
    prioridad: z.enum(PRIORIDADES_PERSONALES).optional(),
    fechaLimite: fechaActualizacion,
    etiqueta: z.string().trim().max(60).optional(),
    columna: z.enum(COLUMNAS_PERSONALES).optional(),
  })
  .strict();

export const CAMPOS_PERSONAL = `
  id, titulo, descripcion, columna, prioridad,
  proyecto_id AS "proyectoId",
  (SELECT p.nombre FROM proyectos p WHERE p.id = proyecto_id) AS "proyectoNombre",
  fecha_limite AS "fechaLimite", etiqueta, orden,
  completado_en AS "completadoEn",
  creado_en AS "creadoEn", actualizado_en AS "actualizadoEn"
`;

export type DatosTareaPersonal = z.infer<typeof tareaPersonalSchema>;
export type CambiosTareaPersonal = z.infer<typeof actualizacionPersonalSchema>;

export type TareaPersonal = {
  id: string;
  titulo: string;
  descripcion: string;
  columna: string;
  prioridad: string;
  proyectoId: string | null;
  proyectoNombre: string | null;
  fechaLimite: string | null;
  etiqueta: string;
  orden: number;
  completadoEn: string | null;
  creadoEn: string;
  actualizadoEn: string;
};

export type TareaPersonalActual = { titulo: string; columna: string };

export type ProyectoOpcion = { id: string; nombre: string };
