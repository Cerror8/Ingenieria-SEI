import { z } from "zod";
import { fechaSchema } from "../comun/fechas.js";
import { TIPOS_CONTRATO } from "./tipoContrato.js";

export const ESTADOS_EN_EJECUCION = [
  "En ejecución",
  "En ejecución, prorrogado en tiempo",
  "En ejecución, adición presupuestal",
  "En ejecución, modificado",
] as const;

export const ESTADOS_PROYECTO = [
  "En formulación", ...ESTADOS_EN_EJECUCION, "Suspendido", "Finalizado", "Cerrado",
] as const;

export const ESTADOS_ACTIVIDAD = ["Pendiente", "En curso", "Completada", "Retrasada"] as const;
export const CLASES_DESEMBOLSO = ["Desembolso", "Acta parcial"] as const;

export const CAMPOS_PROYECTO = `
  id, nombre, linea, estructura, responsable, lider_id AS "liderId", estado, avance,
  tipo_contrato AS "tipoContrato", avance_origen AS "avanceOrigen", presupuesto,
  presupuesto_negociacion AS "presupuestoNegociacion",
  presupuesto_ejecucion AS "presupuestoEjecucion",
  presupuesto_alerta AS "presupuestoAlerta",
  ejecucion_pct AS "ejecucionPct", fecha_inicio AS "fechaInicio", fecha_fin AS "fechaFin",
  dias_restantes AS "diasRestantes", dependencia, objetivo,
  nombre_corto AS "nombreCorto", numero_contrato AS "numeroContrato", organizadores,
  entidad_contratante AS "entidadContratante", entidad_contratista AS "entidadContratista",
  fecha_asignacion AS "fechaAsignacion", creado_por AS "creadoPor", creado_en AS "creadoEn",
  correo_contacto AS "correoContacto", celular_contacto AS "celularContacto",
  (logo_ruta IS NOT NULL) AS "tieneLogo",
  (SELECT u.nombre FROM usuarios u WHERE u.id = proyectos.lider_id) AS "liderNombre"
`;

export const CAMPOS_ACTIVIDAD = `
  a.id, a.nombre, a.responsable, a.mes_inicio AS "mesInicio", a.mes_fin AS "mesFin",
  a.avance, a.estado, a.hito, a.proyecto_id AS "proyectoId",
  a.fase_id AS "faseId", a.edt_actividad_id AS "edtActividadId",
  ea.fecha_cumplimiento AS "fechaCumplimiento",
  f.nombre AS "faseNombre", f.orden AS "faseOrden"
`;

export const CAMPOS_DESEMBOLSO = `
  id, fecha, concepto, valor, clase, numero_acta AS "numeroActa",
  proyecto_id AS "proyectoId"
`;

export const periodoSchema = z.object({ fechaInicio: fechaSchema, fechaFin: fechaSchema })
  .refine((datos) => datos.fechaFin >= datos.fechaInicio, {
    message: "La fecha de fin no puede ser anterior a la fecha de inicio",
    path: ["fechaFin"],
  });

// Sin defaults: PATCH conserva lo omitido y permite vaciar los textos contractuales históricos.
export const camposEditablesSchema = z.object({
  nombre: z.string().trim().min(3, "El nombre es obligatorio").max(200),
  nombreCorto: z.string().trim().max(200),
  numeroContrato: z.string().trim().max(200),
  organizadores: z.string().trim().max(2000),
  entidadContratante: z.string().trim().max(200),
  entidadContratista: z.string().trim().max(200),
  correoContacto: z.union([z.literal(""), z.string().trim().email("Correo de contacto inválido").max(160)]),
  celularContacto: z.string().trim().max(30).regex(/^[0-9+()\s-]*$/, "Celular inválido"),
  fechaAsignacion: fechaSchema.nullable(),
  linea: z.string().trim().min(1, "La línea es obligatoria").max(120),
  tipoContrato: z.enum(TIPOS_CONTRATO),
  estructura: z.string().trim().max(60).nullable().transform((valor) => valor || null),
  responsable: z.string().trim().max(120),
  liderId: z.string().uuid("Líder inválido").nullable(),
  estado: z.enum(ESTADOS_PROYECTO),
  dependencia: z.string().trim().max(160),
  objetivo: z.string().trim().max(2000),
  presupuesto: z.coerce.number().int().min(0),
  presupuestoNegociacion: z.coerce.number().int().min(0),
  presupuestoEjecucion: z.coerce.number().int().min(0),
  presupuestoAlerta: z.coerce.number().int().min(0),
  fechaInicio: fechaSchema,
  fechaFin: fechaSchema,
  avance: z.coerce.number().int().min(0).max(100),
  ejecucionPct: z.coerce.number().int().min(0).max(100),
});

export const proyectoSchema = camposEditablesSchema.extend({
  id: z.string().trim().max(40)
    .regex(/^(OBR|INT|CON)-[A-Z0-9][A-Z0-9-]*$/i,
      "El código debe usar OBR-, INT- o CON- seguido de un consecutivo de letras, números y guiones"),
  nombreCorto: camposEditablesSchema.shape.nombreCorto.min(1, "El nombre corto es obligatorio"),
  numeroContrato: camposEditablesSchema.shape.numeroContrato.min(1, "El número de contrato es obligatorio"),
  organizadores: camposEditablesSchema.shape.organizadores.optional().default(""),
  correoContacto: camposEditablesSchema.shape.correoContacto.optional().default(""),
  celularContacto: camposEditablesSchema.shape.celularContacto.optional().default(""),
  entidadContratante: camposEditablesSchema.shape.entidadContratante.min(1, "La entidad contratante es obligatoria"),
  entidadContratista: camposEditablesSchema.shape.entidadContratista.min(1, "La entidad contratista es obligatoria"),
  fechaAsignacion: fechaSchema,
  tipoContrato: camposEditablesSchema.shape.tipoContrato.optional().default("Interventoría"),
  estructura: camposEditablesSchema.shape.estructura.optional(),
  responsable: camposEditablesSchema.shape.responsable.optional().default("Sin asignar"),
  liderId: camposEditablesSchema.shape.liderId.optional(),
  estado: camposEditablesSchema.shape.estado.optional().default("En formulación"),
  dependencia: camposEditablesSchema.shape.dependencia.optional().default("Sin definir"),
  objetivo: camposEditablesSchema.shape.objetivo.optional().default(""),
  presupuesto: camposEditablesSchema.shape.presupuesto.optional().default(0),
  presupuestoNegociacion: camposEditablesSchema.shape.presupuestoNegociacion.optional().default(0),
  presupuestoEjecucion: camposEditablesSchema.shape.presupuestoEjecucion.optional().default(0),
  presupuestoAlerta: camposEditablesSchema.shape.presupuestoAlerta.optional().default(0),
  fechaInicio: fechaSchema.optional(),
  fechaFin: fechaSchema.optional(),
  avance: camposEditablesSchema.shape.avance.optional().default(0),
  ejecucionPct: camposEditablesSchema.shape.ejecucionPct.optional().default(0),
});

export const actualizarProyectoSchema = camposEditablesSchema.partial().strict()
  .refine((datos) => Object.values(datos).some((valor) => valor !== undefined), {
    message: "Envía al menos un dato para actualizar",
  });

const actividadCampos = {
  nombre: z.string().trim().min(1, "El nombre es obligatorio").max(200),
  responsable: z.string().trim().max(120),
  mesInicio: z.coerce.number().int().min(1).max(12),
  mesFin: z.coerce.number().int().min(1).max(12),
  avance: z.coerce.number().int().min(0).max(100),
  estado: z.enum(ESTADOS_ACTIVIDAD),
  hito: z.boolean(),
};

const faseIdSchema = z.string().uuid("La fase es inválida").nullable();

export const crearActividadSchema = z.object({
  nombre: actividadCampos.nombre,
  responsable: actividadCampos.responsable.optional().default("Sin asignar"),
  mesInicio: actividadCampos.mesInicio,
  mesFin: actividadCampos.mesFin,
  avance: actividadCampos.avance.optional().default(0),
  estado: actividadCampos.estado.optional().default("Pendiente"),
  hito: actividadCampos.hito.optional().default(false),
  faseId: faseIdSchema.optional(),
});

export const actualizarActividadSchema = z.object({ ...actividadCampos, faseId: faseIdSchema }).partial().strict()
  .refine((datos) => Object.values(datos).some((valor) => valor !== undefined), {
    message: "Envía al menos un dato para actualizar",
  });

export const desembolsoSchema = z.object({
  fecha: fechaSchema,
  concepto: z.string().trim().min(1, "El concepto es obligatorio").max(200),
  valor: z.coerce.number().int().min(0),
  clase: z.enum(CLASES_DESEMBOLSO).optional().default("Desembolso"),
  numeroActa: z.string().trim().max(80).nullable().optional().default(null),
});

export const eliminacionProyectoSchema = z.object({
  confirmacion: z.string().min(1),
  forzar: z.boolean().optional().default(false),
}).strict();

export type DatosProyecto = z.infer<typeof proyectoSchema>;
export type CambiosProyecto = z.infer<typeof actualizarProyectoSchema>;
export type DatosActividad = z.infer<typeof crearActividadSchema>;
export type CambiosActividad = z.infer<typeof actualizarActividadSchema>;
export type DatosDesembolso = z.infer<typeof desembolsoSchema>;

// Lista cerrada: nunca se interpolan nombres de columna enviados por el cliente.
export const COLUMNAS_EDITABLES: Record<keyof z.infer<typeof camposEditablesSchema>, string> = {
  nombre: "nombre", nombreCorto: "nombre_corto", numeroContrato: "numero_contrato",
  organizadores: "organizadores", entidadContratante: "entidad_contratante",
  entidadContratista: "entidad_contratista", fechaAsignacion: "fecha_asignacion",
  correoContacto: "correo_contacto", celularContacto: "celular_contacto",
  linea: "linea", tipoContrato: "tipo_contrato", estructura: "estructura",
  responsable: "responsable", liderId: "lider_id",
  estado: "estado", dependencia: "dependencia", objetivo: "objetivo", presupuesto: "presupuesto",
  presupuestoNegociacion: "presupuesto_negociacion",
  presupuestoEjecucion: "presupuesto_ejecucion",
  presupuestoAlerta: "presupuesto_alerta",
  fechaInicio: "fecha_inicio", fechaFin: "fecha_fin", avance: "avance", ejecucionPct: "ejecucion_pct",
};

export type ProyectoFila = {
  id: string;
  nombre: string;
  linea: string;
  estructura: string | null;
  responsable: string;
  liderId: string | null;
  liderNombre: string | null;
  estado: string;
  avance: number;
  tipoContrato: string;
  avanceOrigen: string;
  presupuesto: number;
  presupuestoNegociacion: number;
  presupuestoEjecucion: number;
  presupuestoAlerta: number;
  ejecucionPct: number;
  fechaInicio: string;
  fechaFin: string;
  diasRestantes: number;
  dependencia: string;
  objetivo: string;
  nombreCorto: string;
  numeroContrato: string;
  organizadores: string;
  entidadContratante: string;
  entidadContratista: string;
  fechaAsignacion: string | null;
  creadoPor: string | null;
  creadoEn: string;
};

export type Relacionados = {
  documentos: number;
  indicadores: number;
  actividades: number;
  edt: number;
  tareas: number;
  informes: number;
};

export const PROYECTO_EJEMPLO = {
  id: "INT-EJEMPLO-001",
  nombre: "Interventoría técnica, administrativa y financiera al contrato de obra 2026-045",
  nombreCorto: "EJEMPLO-INT-045",
  numeroContrato: "INT-2026-045",
  organizadores: "SE Ingeniería SAS",
  entidadContratante: "Alcaldía Municipal de Pasto",
  entidadContratista: "SE Ingeniería SAS",
  linea: "Interventoría de obra",
  dependencia: "Dirección de Interventoría",
  responsable: "Coordinación de Interventoría",
  objetivo:
    "Ejemplo guía: registro completo de un contrato de interventoría con entidades, fechas, presupuestos y checklist EDT por etapas.",
  estructura: "interventoria-consultoria",
  tipoContrato: "Interventoría",
} as const;
