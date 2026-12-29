import path from "node:path";
import { z } from "zod";

/** Las dos carpetas raíz del módulo "Carpetas y licitaciones". */
export const SECCIONES = ["personales", "experiencia"] as const;
export type Seccion = (typeof SECCIONES)[number];

export const ROLES_PERSONAL = [
  "Representante legal",
  "Director de obra",
  "Director de interventoría",
  "Residente de obra",
  "Residente de interventoría",
  "Ingeniero civil",
  "Ingeniero estructural",
  "Ingeniero hidráulico / sanitario",
  "Ingeniero eléctrico",
  "Ingeniero geotecnista",
  "Ingeniero de vías",
  "Arquitecto",
  "Topógrafo",
  "Especialista ambiental",
  "Profesional SST",
  "Profesional social",
  "Especialista en presupuestos y costos",
  "Contador",
  "Revisor fiscal",
  "Abogado",
  "Administrativo",
  "Maestro de obra",
  "Inspector",
  "Otro",
] as const;

export const MODALIDADES = ["Obra", "Interventoría", "Consultoría"] as const;
export const TIPOS_CONTRATISTA = ["Consorcio", "Unión temporal", "Persona natural", "Persona jurídica"] as const;

/** Salario mínimo mensual legal vigente por año (Colombia). */
export const SMMLV: Record<number, number> = {
  1995: 118934, 1996: 142125, 1997: 172005, 1998: 203826, 1999: 236460,
  2000: 260100, 2001: 286000, 2002: 309000, 2003: 332000, 2004: 358000,
  2005: 381500, 2006: 408000, 2007: 433700, 2008: 461500, 2009: 496900,
  2010: 515000, 2011: 535600, 2012: 566700, 2013: 589500, 2014: 616000,
  2015: 644350, 2016: 689455, 2017: 737717, 2018: 781242, 2019: 828116,
  2020: 877803, 2021: 908526, 2022: 1000000, 2023: 1160000, 2024: 1300000,
  2025: 1423500, 2026: 1750905,
};

export function smmlvDelAnio(anio: number | null | undefined): number | null {
  if (!anio) return null;
  return SMMLV[anio] ?? null;
}

const texto = (max: number) => z.string().trim().max(max).optional().default("");
const fecha = z
  .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(""), z.null()])
  .optional()
  .transform((v) => (v ? v : null));
const numero = z
  .union([z.null(), z.literal(""), z.coerce.number().nonnegative()])
  .optional()
  .transform((v) => (v === "" || v === undefined || v === null ? null : v || null));

export const carpetaSchema = z
  .object({
    seccion: z.enum(SECCIONES),
    padreId: z.string().uuid().nullable().optional().default(null),
    nombre: texto(200),
    // Documentos personales
    apellidos: texto(120),
    nombres: texto(120),
    rol: texto(80),
    // Experiencia de contratación
    modalidad: z.enum(MODALIDADES).nullable().optional().default(null),
    tipoContratista: z.enum(TIPOS_CONTRATISTA).nullable().optional().default(null),
    contratista: texto(200),
    apodo: texto(120),
    lugar: texto(160),
    entidad: texto(200),
    numeroContrato: texto(80),
    objeto: texto(1500),
    valorContrato: numero,
    fechaTerminacion: fecha,
    smmlv: numero,
  })
  .strip();

export const cambiosCarpetaSchema = carpetaSchema
  .omit({ seccion: true, padreId: true })
  .partial()
  .extend({ numero: z.string().trim().regex(/^\d+(\.\d+)*$/, "Usa un número como 0.1 o 0.1.2").max(30).optional() })
  .strip();

export const archivoMetaSchema = z.object({
  nombre: z.string().trim().max(200).optional().default(""),
  fechaDocumento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha del documento es obligatoria"),
});

/** Nombre final del archivo: "AAAA-MM-DD Nombre.ext" (la fecha del documento siempre va adelante). */
export function nombreConFecha(nombreElegido: string, original: string, fechaDocumento: string) {
  const extension = path.extname(original).toLowerCase();
  let base = (nombreElegido || path.basename(original, path.extname(original))).trim();
  if (extension && base.toLowerCase().endsWith(extension)) base = base.slice(0, -extension.length);
  base = base
    .replace(/^\d{4}-\d{2}-\d{2}\s*[-_]?\s*/, "")
    .replace(/[\\/:*?"<>|\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 150);
  return `${fechaDocumento} ${base || "Documento"}${extension}`;
}

export type Carpeta = {
  id: string;
  seccion: Seccion;
  padreId: string | null;
  numero: string;
  nombre: string;
  apellidos: string;
  nombres: string;
  rol: string;
  modalidad: string | null;
  tipoContratista: string | null;
  contratista: string;
  apodo: string;
  lugar: string;
  entidad: string;
  numeroContrato: string;
  objeto: string;
  valorContrato: number | null;
  fechaTerminacion: string | null;
  smmlv: number | null;
  archivos: number;
  creadoPor: string | null;
  creadoEn: string;
};
