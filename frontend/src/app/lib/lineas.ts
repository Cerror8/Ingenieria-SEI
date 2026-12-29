import type { TipoContrato } from "../api/client";

/** Interventoría siempre se especifica: a contrato de obra o a contrato de consultoría. */
export type AlcanceInterventoria = "obra" | "consultoria";

export const LINEAS_PROYECTO = [
  "Obra",
  "Consultoría",
  "Interventoría de obra",
  "Interventoría de consultoría",
] as const;

export function lineaDeProyecto(tipo: TipoContrato, alcance: AlcanceInterventoria): string {
  if (tipo === "Interventoría") {
    return alcance === "consultoria" ? "Interventoría de consultoría" : "Interventoría de obra";
  }
  return tipo;
}

/** Deduce el alcance de un proyecto guardado a partir de su línea o su estructura documental. */
export function alcanceDeProyecto(linea?: string | null, estructura?: string | null): AlcanceInterventoria {
  if (estructura === "interventoria-consultoria") return "consultoria";
  if (estructura === "interventoria-obra") return "obra";
  return /consultor/i.test(linea ?? "") ? "consultoria" : "obra";
}

export function estructuraPredeterminada(tipo: TipoContrato, alcance: AlcanceInterventoria): string {
  if (tipo === "Obra") return "construccion";
  if (tipo === "Interventoría") return alcance === "consultoria" ? "interventoria-consultoria" : "interventoria-obra";
  return "consultoria-contrato";
}
