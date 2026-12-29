import { z } from "zod";

export const DECISIONES = ["Nueva", "En estudio", "Vamos a ofertar", "Descartada"] as const;
export type Decision = (typeof DECISIONES)[number];

const listaTextos = (maximo: number) =>
  z
    .array(z.string().trim().min(1).max(80))
    .max(maximo)
    .transform((valores) => [...new Set(valores)]);

export const configuracionSchema = z.object({
  tipos: listaTextos(15),
  departamentos: listaTextos(33),
  palabrasClave: listaTextos(60),
  excluir: listaTextos(60),
  incluirOtrosDepartamentos: z.boolean(),
});

export type ConfiguracionOportunidades = z.infer<typeof configuracionSchema>;

/** Valores iniciales: obra civil, interventoría y consultoría, Nariño primero. */
export const CONFIGURACION_INICIAL: ConfiguracionOportunidades = {
  tipos: ["Obra", "Interventoría", "Consultoría"],
  departamentos: ["Nariño"],
  palabrasClave: [
    "Obra civil", "Ingeniería civil", "Vía", "Vías", "Pavimento", "Placa huella", "Acueducto",
    "Alcantarillado", "PTAR", "Puente", "Edificación", "Cubierta", "Muro de contención",
    "Estudios y diseños", "Interventoría", "Infraestructura", "Construcción", "Mejoramiento",
  ],
  excluir: ["Arrendamiento", "Alimentación escolar", "Combustible"],
  incluirOtrosDepartamentos: true,
};

export const listarSchema = z.object({
  estado: z.enum(["abiertas", "todas"]).default("abiertas"),
  decision: z.enum(DECISIONES).optional(),
  tipo: z.string().trim().max(80).optional(),
  departamento: z.string().trim().max(80).optional(),
  q: z.string().trim().max(120).optional(),
  pagina: z.coerce.number().int().min(1).max(500).default(1),
});

export type FiltrosListado = z.infer<typeof listarSchema>;

export const decisionSchema = z.object({
  decision: z.enum(DECISIONES),
  nota: z.string().trim().max(1000).optional(),
});

export const TAMANO_PAGINA = 30;

export type Oportunidad = {
  id: string;
  referencia: string;
  entidad: string;
  departamento: string;
  ciudad: string;
  objeto: string;
  descripcion: string;
  modalidad: string;
  tipoContrato: string;
  estado: string;
  precioBase: number;
  duracion: string;
  fechaPublicacion: string | null;
  fechaCierre: string | null;
  url: string;
  detectadoEn: string;
  decision: Decision;
  decisionPor: string | null;
  nota: string;
  iaPuntaje: number | null;
  iaAnalisis: AnalisisIA | null;
  iaEn: string | null;
  abierta: boolean;
};

export const analisisIASchema = z.object({
  puntaje: z.coerce.number().int().min(0).max(100),
  resumen: z.coerce.string().max(1500),
  fortalezas: z.array(z.coerce.string().max(400)).max(8).default([]),
  riesgos: z.array(z.coerce.string().max(400)).max(8).default([]),
  requisitosClave: z.array(z.coerce.string().max(400)).max(8).default([]),
  recomendacion: z.enum(["Ofertar", "Evaluar", "No ofertar"]).catch("Evaluar"),
});

export type AnalisisIA = z.infer<typeof analisisIASchema>;
