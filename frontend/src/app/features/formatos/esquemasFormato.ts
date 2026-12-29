/**
 * Estructura de cada formato para diligenciarlo en modo tabla, como en su Excel:
 * columnas numéricas, listas desplegables, columnas calculadas y agrupación (capítulos / ítems del APU).
 * Los formatos sin esquema propio se diligencian como una tabla simple con sus campos.
 */

export type Valores = Record<string, string>;

export type EsquemaFormato = {
  /** Plantilla Excel que se llena al descargar (frontend/public/plantillas). */
  plantilla?: string;
  numericos: string[];
  /** Porcentajes: se muestran con "%" (el valor guardado es 25 para 25 %). */
  porcentajes?: string[];
  opciones?: Record<string, string[]>;
  calculados?: Record<string, (fila: Valores, filas: Valores[]) => number | null>;
  /** Campo que agrupa las filas con un subtotal (capítulo o ítem del APU). */
  agrupar?: { campo: string; etiqueta: (fila: Valores) => string; subtotal?: string };
  /** Campo con el valor que se suma en el total del formato. */
  total?: string;
  /** Ancho sugerido (px) por campo. */
  anchos?: Record<string, number>;
};

/** Lee números escritos a la colombiana (1.234.567,5) o con punto decimal (1234567.5). */
export function numero(valor: string | undefined | null): number | null {
  if (valor === undefined || valor === null) return null;
  let texto = String(valor).trim().replace(/[$\s%]/g, "");
  if (!texto) return null;
  const tienePunto = texto.includes(".");
  const tieneComa = texto.includes(",");
  if (tienePunto && tieneComa) {
    texto = texto.lastIndexOf(",") > texto.lastIndexOf(".") ? texto.replace(/\./g, "").replace(",", ".") : texto.replace(/,/g, "");
  } else if (tieneComa) {
    texto = /,\d{3}$/.test(texto) && texto.split(",").length > 2 ? texto.replace(/,/g, "") : texto.replace(",", ".");
  } else if (tienePunto && (texto.split(".").length > 2 || /^-?[1-9]\d{0,2}\.\d{3}$/.test(texto))) {
    // 1.234.567 o 35.000: punto de miles (escritura colombiana). 0.125 sigue siendo decimal.
    texto = texto.replace(/\./g, "");
  }
  const n = Number(texto);
  return Number.isFinite(n) ? n : null;
}

const mult = (...valores: Array<number | null>) => (valores.some((v) => v === null) ? null : valores.reduce<number>((a, b) => a * (b as number), 1));

/** Orden natural de códigos de ítem: 1.2 antes que 1.10. */
export function compararCodigos(a: string, b: string): number {
  const pa = a.split(/[.,\s-]+/).filter(Boolean);
  const pb = b.split(/[.,\s-]+/).filter(Boolean);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i], y = pb[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = Number(x), ny = Number(y);
    const c = Number.isFinite(nx) && Number.isFinite(ny) ? nx - ny : x.localeCompare(y, "es");
    if (c) return c;
  }
  return 0;
}

const GRUPOS_APU = ["Equipo", "Materiales", "Transporte", "Mano de obra", "Costos indirectos"];
const CAMPO_GRUPO_APU = "Grupo (Equipo / Materiales / Transporte / Mano de obra / Costos indirectos)";

export function grupoApu(fila: Valores): string {
  const g = (fila[CAMPO_GRUPO_APU] ?? "").toLowerCase();
  if (g.startsWith("equi") || g.startsWith("herr")) return "Equipo";
  if (g.startsWith("mat")) return "Materiales";
  if (g.startsWith("trans")) return "Transporte";
  if (g.startsWith("mano")) return "Mano de obra";
  if (g.startsWith("cost") || g.startsWith("indir") || g.startsWith("aiu")) return "Costos indirectos";
  return fila[CAMPO_GRUPO_APU] ?? "";
}

/** % de la mano de obra para herramienta menor (5 % si no se indica, como en la plantilla). */
export function porcentajeHerramienta(fila: Valores): number {
  const rendimiento = numero(fila["Rendimiento"]);
  return numero(fila["Porcentaje (costos indirectos)"]) ?? (rendimiento !== null && rendimiento > 0 && rendimiento < 1 ? rendimiento * 100 : 5);
}

const esHerramientaMenor = (fila: Valores) => /herramienta\s+menor/i.test(fila["Descripción del insumo"] ?? "");
const mismoItem = (a: Valores, b: Valores) => (a["Ítem"] ?? "").trim() === (b["Ítem"] ?? "").trim() && (a["Proyecto"] ?? "") === (b["Proyecto"] ?? "");

/** Valor parcial del insumo con las fórmulas de la hoja APU de la plantilla. */
function parcialApu(fila: Valores, filas: Valores[]): number | null {
  const grupo = grupoApu(fila);
  const cantidad = numero(fila["Cantidad"]);
  const precio = numero(fila["Tarifa o precio unitario"]);
  const rendimiento = numero(fila["Rendimiento"]);
  if (grupo === "Equipo") {
    if (esHerramientaMenor(fila)) return (totalGrupoApu(fila, filas, "Mano de obra") * porcentajeHerramienta(fila)) / 100;
    return precio !== null && rendimiento ? precio / rendimiento : null;
  }
  if (grupo === "Materiales") return mult(cantidad, precio);
  if (grupo === "Transporte") return mult(cantidad, numero(fila["Distancia (transporte)"]) ?? 1, precio);
  if (grupo === "Mano de obra") {
    const jornal = numero(fila["Jornal (mano de obra)"]) ?? precio;
    if (jornal === null || !rendimiento) return null;
    return (jornal * (numero(fila["Factor de prestaciones"]) ?? 1) * (cantidad ?? 1)) / rendimiento;
  }
  if (grupo === "Costos indirectos") {
    const pct = numero(fila["Porcentaje (costos indirectos)"]);
    return pct === null ? null : (costoDirectoApu(fila, filas) * pct) / 100;
  }
  return numero(fila["Valor parcial"]);
}

function totalGrupoApu(referencia: Valores, filas: Valores[], grupo: string): number {
  return filas
    .filter((f) => mismoItem(f, referencia) && grupoApu(f) === grupo && !(grupo === "Equipo" && esHerramientaMenor(f)))
    .reduce((s, f) => s + (parcialApu(f, filas) ?? 0), 0);
}

export function costoDirectoApu(referencia: Valores, filas: Valores[]): number {
  return filas
    .filter((f) => mismoItem(f, referencia) && grupoApu(f) !== "Costos indirectos")
    .reduce((s, f) => s + (parcialApu(f, filas) ?? 0), 0);
}

export const ESQUEMAS: Record<string, EsquemaFormato> = {
  "formato-referencia-ppto-contraste": {
    plantilla: "PPTO_contraste_precios_plantilla.xlsx",
    numericos: ["Cantidad", "Valor unitario", "Valor total", "VU referencia INVIAS", "VU otras entidades", "Diferencia % presupuesto vs referencia"],
    porcentajes: ["Diferencia % presupuesto vs referencia"],
    opciones: {
      "Referencia adoptada (INVIAS / Otra entidad)": ["INVIAS", "Otra entidad"],
      "Equivalencia (Igual / Similar / Sin referencia)": ["Igual", "Similar", "Sin referencia"],
    },
    calculados: {
      "Valor total": (f) => {
        const v = mult(numero(f["Cantidad"]), numero(f["Valor unitario"]));
        return v === null ? null : Math.round(v);
      },
      "Diferencia % presupuesto vs referencia": (f) => {
        const adoptada = (f["Referencia adoptada (INVIAS / Otra entidad)"] ?? "").toUpperCase();
        if (!adoptada) return null;
        const ref = adoptada.startsWith("INVIAS") ? numero(f["VU referencia INVIAS"]) : numero(f["VU otras entidades"]);
        const vu = numero(f["Valor unitario"]);
        return ref && vu !== null ? (vu / ref - 1) * 100 : null;
      },
    },
    agrupar: { campo: "Capítulo", etiqueta: (f) => f["Capítulo"] || "Sin capítulo", subtotal: "Valor total" },
    total: "Valor total",
    anchos: { "Descripción": 320, "Descripción referencia INVIAS": 260, "Observación": 220, "Capítulo": 180 },
  },
  "formato-referencia-ppto-capitulos": {
    plantilla: "PPTO_capitulos_APU_plantilla.xlsx",
    numericos: ["Cantidad", "Valor unitario", "Valor parcial"],
    calculados: {
      "Valor parcial": (f) => mult(numero(f["Cantidad"]), numero(f["Valor unitario"])),
    },
    agrupar: { campo: "Capítulo", etiqueta: (f) => f["Capítulo"] || "Sin capítulo", subtotal: "Valor parcial" },
    total: "Valor parcial",
    anchos: { "Descripción": 340, "Observaciones": 220, "Capítulo": 180 },
  },
  "formato-referencia-apu": {
    plantilla: "PPTO_capitulos_APU_plantilla.xlsx",
    numericos: [
      "Cantidad",
      "Tarifa o precio unitario",
      "Rendimiento",
      "Distancia (transporte)",
      "Jornal (mano de obra)",
      "Factor de prestaciones",
      "Porcentaje (costos indirectos)",
      "Valor parcial",
    ],
    porcentajes: ["Porcentaje (costos indirectos)"],
    opciones: { [CAMPO_GRUPO_APU]: GRUPOS_APU },
    calculados: { "Valor parcial": (f, filas) => parcialApu(f, filas) },
    agrupar: {
      campo: "Ítem",
      etiqueta: (f) => [f["Ítem"], f["Descripción del ítem"], f["Unidad del ítem"] ? `(${f["Unidad del ítem"]})` : ""].filter(Boolean).join(" · ") || "Sin ítem",
      subtotal: "Valor parcial",
    },
    total: "Valor parcial",
    anchos: { "Descripción del ítem": 240, "Descripción del insumo": 240, [CAMPO_GRUPO_APU]: 150, "Observaciones": 200 },
  },
};

export const ESQUEMA_SIMPLE: EsquemaFormato = { numericos: [] };

export function esquemaDe(formatoId: string): EsquemaFormato {
  return ESQUEMAS[formatoId] ?? ESQUEMA_SIMPLE;
}

/** Valor que se muestra en la celda: el calculado si el campo es fórmula, si no lo escrito. */
export function valorCelda(esquema: EsquemaFormato, campo: string, fila: Valores, filas: Valores[]): string {
  const calculo = esquema.calculados?.[campo];
  if (!calculo) return fila[campo] ?? "";
  const v = calculo(fila, filas);
  return v === null ? "" : String(Math.round(v * 100) / 100);
}

export const formatoNumero = (n: number, decimales = 2) =>
  n.toLocaleString("es-CO", { maximumFractionDigits: decimales });

/** Filas con los calculados resueltos: es lo que se exporta y lo que revisa la IA. */
export function filasResueltas(esquema: EsquemaFormato, campos: string[], filas: Valores[]): Valores[] {
  return filas.map((fila) => Object.fromEntries(campos.map((c) => [c, valorCelda(esquema, c, fila, filas)])));
}

export const CAMPO_GRUPO = CAMPO_GRUPO_APU;
