import { z } from "zod";

export const CAMPOS_FORMATO = `
  f.id, f.nombre, f.descripcion, f.campos, f.activo, f.es_referencia AS "esReferencia",
  f.valor_id AS "valorId", v.nombre AS "valorNombre",
  f.creado_por AS "creadoPor", f.creado_en AS "creadoEn",
  (SELECT count(*)::int FROM formatos_registros r WHERE r.formato_id = f.id) AS "totalRegistros"
`;

export const formatoSchema = z.object({
  nombre: z.string().trim().min(1, "El nombre es obligatorio").max(200),
  descripcion: z.string().trim().max(500).optional(),
  campos: z
    .array(z.string().trim().min(1, "El campo no puede estar vacío").max(120))
    .min(1, "Define al menos un campo")
    .max(60),
  valorId: z.string().trim().max(60).nullable().optional(),
});

export const actualizarFormatoSchema = z
  .object({
    nombre: z.string().trim().min(1, "El nombre es obligatorio").max(200).optional(),
    descripcion: z.string().trim().max(500).nullable().optional(),
    campos: z
      .array(z.string().trim().min(1, "El campo no puede estar vacío").max(120))
      .min(1, "Define al menos un campo")
      .max(60)
      .optional(),
    valorId: z.string().trim().max(60).nullable().optional(),
  })
  .refine((datos) => Object.keys(datos).length > 0, {
    message: "Envía al menos un dato para actualizar",
  });

export const registroSchema = z.object({
  valores: z.record(z.string(), z.string().max(2000)),
});

const valoresRegistro = z.record(z.string(), z.string().max(2000));

/** Cambios del modo tabla: filas nuevas, filas editadas y filas eliminadas, en una sola operación. */
export const sincronizarRegistrosSchema = z.object({
  crear: z.array(z.object({ valores: valoresRegistro, orden: z.number().int().min(0).max(100_000) })).max(3000).default([]),
  actualizar: z
    .array(z.object({ id: z.string().trim().min(1).max(80), valores: valoresRegistro, orden: z.number().int().min(0).max(100_000) }))
    .max(3000)
    .default([]),
  eliminar: z.array(z.string().trim().min(1).max(80)).max(3000).default([]),
});

/** Filas (ya con los calculados resueltos) para generar el Excel del formato. */
export const exportarFormatoSchema = z.object({
  filas: z.array(valoresRegistro).max(5000),
  proyecto: z.object({ nombre: z.string().trim().min(1).max(300), entidad: z.string().trim().max(300).optional() }).nullish(),
});

export type CambiosRegistros = z.infer<typeof sincronizarRegistrosSchema>;

export type DatosFormato = z.infer<typeof formatoSchema>;
export type CambiosFormato = z.infer<typeof actualizarFormatoSchema>;

export type FormatoFila = {
  id: string;
  nombre: string;
  descripcion: string | null;
  campos: string[];
  activo: boolean;
  esReferencia: boolean;
  valorId: string | null;
  valorNombre: string | null;
  creadoPor: string;
  creadoEn: string;
  totalRegistros: number;
};

export type FormatoNuevo = {
  id: string;
  nombre: string;
  descripcion: string | null;
  campos: string[];
  valorId: string | null;
  creadoPor: string;
};

export type RegistroFila = {
  id: string;
  valores: Record<string, string>;
  orden?: number | null;
  diligenciadoPor: string;
  creadoEn: string;
};

export type FormatoEliminacion = { nombre: string; esReferencia: boolean };
