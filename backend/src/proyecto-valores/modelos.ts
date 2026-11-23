import { z } from "zod";
import { HttpError } from "../http.js";

export const CATEGORIAS_VALOR = ["Material", "Instrumento", "Otro"] as const;

export const CAMPOS_VALOR_PROYECTO = `
  id, proyecto_id AS "proyectoId", valor_id AS "valorId", tabla_id AS "tablaId",
  fila_indice AS "filaIndice", nombre, categoria, unidad,
  cantidad::float AS cantidad, valor_unitario AS "valorUnitario",
  valor_total AS "valorTotal", tipo_proyecto AS "tipoProyecto", origen,
  creado_por AS "creadoPor", creado_en AS "creadoEn"
`;

export type ProyectoRef = { id: string; nombre: string; linea: string };

export const itemSchema = z.object({
  nombre: z.string().trim().min(1, "Cada valor necesita un nombre").max(200),
  categoria: z.enum(CATEGORIAS_VALOR).optional().default("Otro"),
  unidad: z.string().trim().max(40).optional().default(""),
  cantidad: z.coerce.number().min(0).max(1_000_000),
  valorUnitario: z.coerce.number().int().min(0).max(9_000_000_000),
  tipoProyecto: z.string().trim().max(120).optional(),
  valorId: z.string().trim().max(80).nullable().optional(),
  tablaId: z.string().trim().max(80).nullable().optional(),
  filaIndice: z.coerce.number().int().min(0).nullable().optional(),
});

export const crearValoresProyectoSchema = z.object({
  items: z.array(itemSchema).min(1, "No hay valores para agregar").max(500, "Máximo 500 valores por carga"),
});

export const actualizarValorProyectoSchema = z
  .object({
    nombre: z.string().trim().min(1, "El nombre es obligatorio").max(200).optional(),
    categoria: z.enum(CATEGORIAS_VALOR).optional(),
    unidad: z.string().trim().max(40).optional(),
    cantidad: z.coerce.number().min(0).max(1_000_000).optional(),
    valorUnitario: z.coerce.number().int().min(0).max(9_000_000_000).optional(),
    tipoProyecto: z.string().trim().max(120).optional(),
  })
  .strict()
  .refine((datos) => Object.values(datos).some((valor) => valor !== undefined), {
    message: "Envía al menos un dato para actualizar",
  });

export type ItemValorProyecto = z.infer<typeof itemSchema>;
export type DatosValoresProyecto = z.infer<typeof crearValoresProyectoSchema>;
export type CambiosValorProyecto = z.infer<typeof actualizarValorProyectoSchema>;

// El tipo vacío aplica a cualquier proyecto; si tiene valor debe coincidir con la línea.
export function tipoDeItem(
  item: { nombre: string; tipoProyecto?: string },
  proyecto: ProyectoRef,
): string {
  const tipo = item.tipoProyecto === undefined ? proyecto.linea.trim() : item.tipoProyecto.trim();
  if (tipo && tipo.toLowerCase() !== proyecto.linea.trim().toLowerCase()) {
    throw new HttpError(
      400,
      `El valor "${item.nombre}" está marcado para el tipo "${tipo}" y el proyecto es de tipo "${proyecto.linea}".`,
    );
  }
  return tipo;
}
