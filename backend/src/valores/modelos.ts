import { z } from "zod";

export const EXTENSIONES_VALORES = new Set([
  ".xls", ".xlsx", ".pdf", ".doc", ".docx", ".csv", ".txt", ".png", ".jpg", ".jpeg",
]);

export const CAMPOS_VALOR = `
  id, nombre, tipo, descripcion, subido_por AS "subidoPor",
  archivo_nombre AS "archivoNombre", archivo_mime AS "archivoMime",
  archivo_tamano AS "archivoTamano", creado_en AS "creadoEn",
  actualizado_en AS "actualizadoEn"
`;

export const CAMPOS_TABLA = `
  id, hoja, fila_cabecera AS "filaCabecera", columnas,
  total_filas AS "totalFilas", truncada,
  analizada_por AS "analizadaPor", actualizado_en AS "actualizadoEn"
`;

export const valorSchema = z.object({
  nombre: z.string().trim().max(200).optional(),
  tipo: z.string().trim().min(1, "El tipo es obligatorio").max(60),
  descripcion: z.string().trim().max(500).optional(),
});

export const actualizarValorSchema = z
  .object({
    nombre: z.string().trim().min(1, "El nombre es obligatorio").max(200).optional(),
    tipo: z.string().trim().min(1, "El tipo es obligatorio").max(60).optional(),
    descripcion: z.string().trim().max(500).nullable().optional(),
  })
  .refine((datos) => Object.keys(datos).length > 0, {
    message: "Envía al menos un dato para actualizar",
  });

const columnaSchema = z.object({
  letra: z.string().trim().min(1).max(3),
  etiqueta: z.string().trim().min(1, "La columna no tiene etiqueta").max(120),
});

export const tablaSchema = z.object({
  hoja: z.string().trim().min(1, "Indica la hoja").max(120),
  filaCabecera: z.number().int().min(1).max(200000),
  columnas: z.array(columnaSchema).min(1, "La tabla no tiene columnas").max(60),
  filas: z
    .array(z.array(z.string().max(400)).max(60))
    .max(1500, "La tabla supera el máximo de 1500 filas"),
  truncada: z.boolean().optional(),
});

export type DatosValor = z.infer<typeof valorSchema>;
export type CambiosValor = z.infer<typeof actualizarValorSchema>;
export type DatosTabla = z.infer<typeof tablaSchema>;

export type ValorFila = {
  id: string;
  nombre: string;
  tipo: string;
  descripcion: string | null;
  subidoPor: string;
  archivoNombre: string;
  archivoMime: string | null;
  archivoTamano: number;
  creadoEn: string;
  actualizadoEn: string;
  totalTablas: number;
};

export type ValorArchivo = { nombre: string; ruta: string };

export type ValorDescarga = { ruta: string; nombre: string; mime: string | null };

export type TablaFila = {
  id: string;
  hoja: string;
  filaCabecera: number;
  columnas: unknown;
  totalFilas: number;
  truncada: boolean;
  analizadaPor: string;
  actualizadoEn: string;
};
