import type { LineaPresupuestoApi } from "../../api/client";

/**
 * Etiqueta con la que un ítem APU del presupuesto aparece en "Clasificación APU" de la contabilidad
 * y en el Excel ADM-DOC-012: código · descripción corta (sin la explicación entre paréntesis).
 */
export function etiquetaItemApu(linea: Pick<LineaPresupuestoApi, "codigo" | "descripcion">): string {
  const corta = linea.descripcion.replace(/\s*\(.*$/s, "").replace(/\s+/g, " ").trim() || linea.descripcion.trim();
  return [linea.codigo?.trim(), corta].filter(Boolean).join(" · ").slice(0, 120);
}

type ClaseLinea = LineaPresupuestoApi["clase"];

/** Tipos de línea que admite cada contrato (igual que el backend): obra → ítems APU e indirectos; interventoría y consultoría → indirectos y otros. */
export const CLASES_POR_CONTRATO: Record<string, ClaseLinea[]> = {
  Obra: ["Item", "Indirecto"],
  "Interventoría": ["Indirecto", "Otro"],
  "Consultoría": ["Indirecto", "Otro"],
};

export const clasesPermitidas = (tipoContrato: string | null | undefined): ClaseLinea[] =>
  CLASES_POR_CONTRATO[tipoContrato ?? ""] ?? ["Item", "Indirecto", "Otro"];

export const NOMBRE_CLASE: Record<ClaseLinea, string> = { Item: "Ítem APU", Indirecto: "Indirecto", Otro: "Otro" };

/** Categorías de los indirectos y otros, iguales a las del presupuesto contractual. */
export const CATEGORIAS_INDIRECTOS = [
  "Profesionales", "Maestro", "Transporte", "Impuestos", "Pólizas", "Ensayo de laboratorio",
  "PMT", "PMA", "SST", "Calidad", "Caja menor", "Otros",
];
export const CATEGORIAS_POR_CLASE: Record<"Indirecto" | "Otro", string[]> = { Indirecto: CATEGORIAS_INDIRECTOS, Otro: ["Otros"] };

export type TipoLineaMovimiento = "Item" | "Indirecto" | "Otro" | "General";

/** Los mismos tipos de línea del presupuesto contractual, más las clasificaciones generales. */
export const TIPOS_LINEA: Array<{ valor: TipoLineaMovimiento; etiqueta: string }> = [
  { valor: "Item", etiqueta: "Ítem APU" },
  { valor: "Indirecto", etiqueta: "Indirecto" },
  { valor: "Otro", etiqueta: "Otro" },
  { valor: "General", etiqueta: "Movimiento de la sociedad (aportes y préstamos)" },
];

/** Etiqueta de cualquier línea del presupuesto: los ítems por código, los indirectos y otros con su categoría. */
export function etiquetaLinea(linea: Pick<LineaPresupuestoApi, "codigo" | "descripcion" | "clase" | "categoria">): string {
  if (linea.clase === "Item") return etiquetaItemApu(linea);
  const corta = linea.descripcion.replace(/\s*\(.*$/s, "").replace(/\s+/g, " ").trim() || linea.descripcion.trim();
  const categoria = linea.categoria && linea.categoria !== "Otros" && !corta.toLowerCase().startsWith(linea.categoria.toLowerCase()) ? linea.categoria : "";
  return [linea.codigo?.trim(), categoria, corta].filter(Boolean).join(" · ").slice(0, 120);
}

/** Clasificaciones que no son un ítem del presupuesto (se registran a mano). */
// Lo que no es costo de la obra: aportes de los socios y préstamos. Los costos van en Ítem APU (material,
// equipo, mano de obra, transporte) o en Indirecto (profesionales, impuestos, PMT, SST, caja menor…).
export const OTRAS_CLASIFICACIONES = ["Inversión", "Préstamo"];
