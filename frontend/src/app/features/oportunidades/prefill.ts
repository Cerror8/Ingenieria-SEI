import type { OportunidadApi } from "../../api/client";

/**
 * Datos de un proceso SECOP que el administrador quiere convertir en proyecto.
 * Viajan por sessionStorage hasta el formulario "Nuevo proyecto", que los toma una sola vez.
 */
const CLAVE = "sei-prefill-proyecto";

export type PrefillProyecto = {
  prefijo: string;
  nombre: string;
  entidadContratante: string;
  tipoContrato: string;
  presupuesto: string;
  objetivo: string;
};

const PREFIJO: Record<string, string> = { Obra: "OBR", "Interventoría": "INT", "Consultoría": "CON" };

export function guardarPrefillProyecto(o: OportunidadApi): void {
  const tipo = PREFIJO[o.tipoContrato] ? o.tipoContrato : "Obra";
  const datos: PrefillProyecto = {
    prefijo: PREFIJO[tipo],
    nombre: o.objeto.slice(0, 300),
    entidadContratante: o.entidad,
    tipoContrato: tipo,
    presupuesto: String(Math.round(o.precioBase || 0)),
    objetivo: [`Proceso SECOP II ${o.referencia || o.id}`, o.url, o.descripcion].filter(Boolean).join("\n").slice(0, 2000),
  };
  try {
    window.sessionStorage.setItem(CLAVE, JSON.stringify(datos));
  } catch {
    // Sin almacenamiento disponible: el formulario abre vacío.
  }
}

export function tomarPrefillProyecto(): Partial<PrefillProyecto> {
  try {
    const texto = window.sessionStorage.getItem(CLAVE);
    if (!texto) return {};
    window.sessionStorage.removeItem(CLAVE);
    const datos = JSON.parse(texto) as Partial<PrefillProyecto>;
    const limpio: Partial<PrefillProyecto> = {};
    for (const [clave, valor] of Object.entries(datos)) {
      if (typeof valor === "string") limpio[clave as keyof PrefillProyecto] = valor;
    }
    return limpio;
  } catch {
    return {};
  }
}
