export const TIPOS_CONTRATO = ["Obra", "Interventoría", "Consultoría"] as const;

export type TipoContrato = (typeof TIPOS_CONTRATO)[number];

/** Tipos de línea del presupuesto según el contrato: obra con ítems APU e indirectos; interventoría y consultoría con indirectos y otros. */
export const CLASES_POR_CONTRATO: Record<TipoContrato, ReadonlyArray<"Item" | "Indirecto" | "Otro">> = {
  Obra: ["Item", "Indirecto"],
  "Interventoría": ["Indirecto", "Otro"],
  "Consultoría": ["Indirecto", "Otro"],
};

export function clasesPermitidas(tipo: string | null | undefined): ReadonlyArray<"Item" | "Indirecto" | "Otro"> {
  return CLASES_POR_CONTRATO[tipo as TipoContrato] ?? ["Item", "Indirecto", "Otro"];
}
