import { z } from "zod";

export const fechaCalendarioSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida");

export const rangoCalendarioSchema = z.object({
  desde: fechaCalendarioSchema,
  hasta: fechaCalendarioSchema,
  /** "mias" (por defecto): solo las tareas asignadas al usuario; "equipo": todas. */
  alcance: z.enum(["mias", "equipo"]).default("mias"),
});

export const eventoBaseSchema = z.object({
  titulo: z.string().trim().min(1, "El título es obligatorio").max(160),
  descripcion: z.string().trim().max(1000).optional(),
  fechaInicio: z.string().datetime({ offset: true, message: "Fecha de inicio inválida" }),
  fechaFin: z.string().datetime({ offset: true, message: "Fecha de fin inválida" }),
  todoElDia: z.boolean().optional(),
});

export const eventoSchema = eventoBaseSchema
  .extend({
    descripcion: z.string().trim().max(1000).default(""),
    todoElDia: z.boolean().default(false),
  })
  .refine((v) => new Date(v.fechaFin) >= new Date(v.fechaInicio), {
    message: "La fecha de fin debe ser posterior al inicio",
    path: ["fechaFin"],
  });

export const actualizarEventoSchema = eventoBaseSchema.partial();

export const CAMPOS_EVENTO = `
  id, titulo, descripcion,
  fecha_inicio AS "fechaInicio", fecha_fin AS "fechaFin",
  todo_el_dia AS "todoElDia", usuario_id AS "usuarioId", creado_en AS "creadoEn"
`;

export type DatosEvento = z.infer<typeof eventoSchema>;
export type CambiosEvento = z.infer<typeof actualizarEventoSchema>;

export type TareaCalendario = {
  id: string;
  titulo: string;
  descripcion: string;
  prioridad: string;
  columna: string;
  fechaLimite: string;
  tableroId: string;
  tablero: string;
  responsable?: string | null;
};

export type EventoFila = {
  id: string;
  titulo: string;
  descripcion: string;
  fechaInicio: string;
  fechaFin: string;
  todoElDia: boolean;
  usuarioId: string;
  creadoEn: string;
};

export type EventoNuevo = {
  titulo: string;
  descripcion: string;
  fechaInicio: string;
  fechaFin: string;
  todoElDia: boolean;
  usuarioId: string;
};
