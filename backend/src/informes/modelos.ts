import { z } from "zod";

export const CAMPOS_INFORME = `
  id, fecha, tipo, periodo, proyecto, generado_por AS "generadoPor", formato,
  periodo_inicio AS "periodoInicio", periodo_fin AS "periodoFin",
  contenido, consolidado
`;

export const fechaInformeSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Usa el formato AAAA-MM-DD")
  .refine((valor) => {
    const fecha = new Date(`${valor}T00:00:00.000Z`);
    return (
      !valor.startsWith("0000") &&
      !Number.isNaN(fecha.getTime()) &&
      fecha.toISOString().slice(0, 10) === valor
    );
  }, "La fecha debe ser una fecha real");

export const informeSemanalSchema = z
  .object({
    tipo: z.literal("Semanal"),
    proyecto: z.string().trim().min(1, "Selecciona el proyecto").max(60),
    periodoInicio: fechaInformeSchema,
    periodoFin: fechaInformeSchema,
    contenido: z.string().trim().min(1, "Registra el contenido del informe").max(20_000),
  })
  .refine((datos) => datos.periodoFin >= datos.periodoInicio, {
    message: "La fecha final no puede ser anterior a la inicial",
    path: ["periodoFin"],
  });

export const consolidarInformeSchema = z.discriminatedUnion("tipo", [
  z.object({
    tipo: z.literal("Mensual"),
    proyecto: z.string().trim().min(1).max(60),
    anio: z.coerce.number().int().min(2000).max(2100),
    mes: z.coerce.number().int().min(1).max(12),
  }),
  z.object({
    tipo: z.literal("Trimestral"),
    proyecto: z.string().trim().min(1).max(60),
    anio: z.coerce.number().int().min(2000).max(2100),
    trimestre: z.coerce.number().int().min(1).max(4),
  }),
]);

export type DatosInformeSemanal = z.infer<typeof informeSemanalSchema>;
export type DatosConsolidacion = z.infer<typeof consolidarInformeSchema>;

export type InformeFila = {
  id: string;
  fecha: string;
  tipo: string;
  periodo: string;
  proyecto: string;
  generadoPor: string;
  formato: string;
  periodoInicio: string | null;
  periodoFin: string | null;
  contenido: string;
  consolidado: boolean;
};

export type OrigenInforme = {
  periodo: string;
  periodoInicio: string;
  periodoFin: string;
  contenido: string;
};

export type InformeNuevo = {
  tipo: string;
  proyecto: string;
  periodoInicio: string;
  periodoFin: string;
  contenido: string;
  generadoPor: string;
  consolidado: boolean;
  periodo?: string;
};

export type RangoPeriodo = { inicio: string; fin: string };

export function rangoMes(anio: number, mes: number): RangoPeriodo {
  const inicio = `${anio}-${String(mes).padStart(2, "0")}-01`;
  const fin = new Date(Date.UTC(anio, mes, 0)).toISOString().slice(0, 10);
  return { inicio, fin };
}

export function rangoTrimestre(anio: number, trimestre: number): RangoPeriodo {
  const mesInicio = (trimestre - 1) * 3 + 1;
  const mesFin = mesInicio + 2;
  const inicio = `${anio}-${String(mesInicio).padStart(2, "0")}-01`;
  const fin = new Date(Date.UTC(anio, mesFin, 0)).toISOString().slice(0, 10);
  return { inicio, fin };
}

export function etiquetaConsolidado(datos: DatosConsolidacion): string {
  return datos.tipo === "Mensual"
    ? `Mes ${datos.mes}/${datos.anio}`
    : `Trimestre ${datos.trimestre}/${datos.anio}`;
}

export function textoConsolidado(
  hijos: OrigenInforme[],
  origenTipo: string,
  etiqueta: string,
): string {
  if (!hijos.length) {
    return `Sin informes ${origenTipo.toLowerCase()}es registrados en ${etiqueta.toLowerCase()}.`;
  }
  return [
    `Consolidado de ${hijos.length} informe(s) ${origenTipo.toLowerCase()}(es) · ${etiqueta}.`,
    "",
    ...hijos.map((hijo) => {
      const texto = hijo.contenido.trim() || "Sin observaciones registradas.";
      return `• ${hijo.periodo}: ${texto}`;
    }),
  ].join("\n");
}
