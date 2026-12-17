export const TIPOS_CONTRATO = ["Obra", "Interventoría", "Consultoría"] as const;

export type TipoContrato = (typeof TIPOS_CONTRATO)[number];
