export type LineaPresupuestoImportada = {
  codigo: string;
  sector: string;
  clase: "Item";
  categoria: string;
  descripcion: string;
  unidad: string;
  cantidad: number;
  valorUnitario: number;
};

type Xlsx = typeof import("xlsx-js-style");

const normalizar = (valor: unknown) => String(valor ?? "")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

const numero = (valor: unknown) => {
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : 0;
  const limpio = String(valor ?? "").trim().replace(/\s/g, "").replace(/\$/g, "").replace(/\.(?=\d{3}(?:\D|$))/g, "").replace(",", ".");
  const resultado = Number(limpio);
  return Number.isFinite(resultado) ? resultado : 0;
};

/** Encabezados aceptados para cada columna (normalizados, sin tildes). */
const ALIAS: Record<"item" | "descripcion" | "unidad" | "cantidad" | "valor unitario", string[]> = {
  item: ["item", "no.", "no", "codigo"],
  descripcion: ["descripcion", "descripcion de la actividad", "actividad"],
  unidad: ["unidad", "und", "un"],
  cantidad: ["cantidad", "cant", "cant."],
  "valor unitario": ["valor unitario", "vr. unitario", "vr unitario", "precio unitario", "v. unitario"],
};

// Capítulos de suministro (mobiliario, dotación) se registran como ítem de categoría "Suministros", sin APU.
const ES_SUMINISTRO = /mobiliario|dotacion|muebles|equipamiento/;

const cargarXlsx = async (): Promise<Xlsx> => {
  const modulo = (await import("xlsx-js-style")) as Xlsx & { default?: Xlsx };
  return modulo.default ?? modulo;
};

/**
 * Lee la hoja de presupuesto contractual. Soporta dos estructuras:
 * - Con columna Ítem y códigos jerárquicos (1 · sector, 1,1 · capítulo, 1.1.1 · ítem), p. ej. PPTO Ricaurte.
 * - Sin códigos: capítulos como filas de solo descripción, ítems con unidad y cantidad y filas SUBTOTAL,
 *   p. ej. PPTO Alcantarillado pluvial. Los ítems se numeran capítulo.consecutivo.
 */
export async function interpretarPresupuestoContractual(archivo: File): Promise<{
  lineas: LineaPresupuestoImportada[];
  resumenObraCivil: number | null;
  omitidas: number;
}> {
  const XLSX = await cargarXlsx();
  const libro = XLSX.read(await archivo.arrayBuffer(), { type: "array", cellFormula: false });
  const nombreHoja = libro.SheetNames.find((nombre) => normalizar(nombre) === "presupuesto")
    ?? libro.SheetNames.find((nombre) => /presupuesto|ppto/.test(normalizar(nombre)))
    ?? libro.SheetNames[0];
  const hoja = libro.Sheets[nombreHoja];
  if (!hoja?.["!ref"]) throw new Error("El archivo no contiene una hoja de presupuesto con datos.");
  const rango = XLSX.utils.decode_range(hoja["!ref"]);
  // Celdas con error (#REF!, #VALUE!…) llegan con t = "e" y un código numérico: no son valores.
  const valorCelda = (fila: number, columna: number) => {
    const celda = hoja[XLSX.utils.encode_cell({ r: fila, c: columna })];
    return celda && celda.t !== "e" ? celda.v : undefined;
  };

  let encabezados: Partial<Record<keyof typeof ALIAS, number>> | null = null;
  let filaDatos = rango.s.r;
  for (let fila = rango.s.r; fila <= Math.min(rango.e.r, rango.s.r + 40); fila++) {
    const columnas: Partial<Record<keyof typeof ALIAS, number>> = {};
    for (let columna = rango.s.c; columna <= rango.e.c; columna++) {
      const dato = normalizar(valorCelda(fila, columna));
      for (const [clave, alias] of Object.entries(ALIAS) as Array<[keyof typeof ALIAS, string[]]>) {
        if (columnas[clave] === undefined && alias.includes(dato)) columnas[clave] = columna;
      }
    }
    if (["descripcion", "unidad", "cantidad", "valor unitario"].every((clave) => clave in columnas)) {
      encabezados = columnas;
      filaDatos = fila + 1;
      break;
    }
  }
  if (!encabezados) throw new Error("No encontré las columnas Descripción, Unidad, Cantidad y Valor unitario en la hoja de presupuesto.");
  const col = encabezados as Record<keyof typeof ALIAS, number> & { item?: number };
  // La columna Ítem puede existir vacía (se numera por capítulo); solo cuenta si trae códigos.
  let conCodigos = false;
  if (col.item !== undefined) {
    for (let fila = filaDatos; fila <= Math.min(rango.e.r, filaDatos + 200) && !conCodigos; fila++) {
      conCodigos = /^\d+(?:[.,]\d+)*$/.test(String(valorCelda(fila, col.item) ?? "").trim());
    }
  }

  const lineas: LineaPresupuestoImportada[] = [];
  let resumenObraCivil: number | null = null;
  let omitidas = 0;
  let sector = "";
  let capitulo = "";
  let numeroCapitulo = 0;
  let consecutivo = 0;

  for (let fila = filaDatos; fila <= rango.e.r; fila++) {
    const codigo = conCodigos ? String(valorCelda(fila, col.item!) ?? "").trim() : "";
    const descripcion = String(valorCelda(fila, col.descripcion) ?? "").replace(/\s+/g, " ").trim();
    const unidad = String(valorCelda(fila, col.unidad) ?? "").trim();
    const cantidadBruta = valorCelda(fila, col.cantidad);
    const precioBruto = valorCelda(fila, col["valor unitario"]);
    const etiqueta = normalizar(`${codigo} ${descripcion}`);

    if (etiqueta.startsWith("a. costo directo") || etiqueta.startsWith("costo directo")) {
      const valorResumen = numero(valorCelda(fila, col["valor unitario"] + 1));
      if (valorResumen > 0) resumenObraCivil = valorResumen;
    }
    if (!descripcion && !codigo) continue;
    if (/^(sub)?total/.test(normalizar(descripcion)) || /^(sub)?total/.test(normalizar(codigo))) continue;

    const sectorActual = () => [sector, capitulo].filter(Boolean).join(" / ").slice(0, 80);
    // En obra solo hay ítems e indirectos: los suministros entran como ítem (categoría "Suministros") sin APU.
    const esSuministro = () => ES_SUMINISTRO.test(normalizar(sectorActual()));
    const clase = (): "Item" => "Item";

    if (conCodigos) {
      if (!codigo || !descripcion) continue;
      if (/^\d+$/.test(codigo)) { sector = `${codigo} · ${descripcion}`; capitulo = ""; continue; }
      if (/^\d+,\d+$/.test(codigo)) { capitulo = `${codigo.replace(",", ".")} · ${descripcion}`; continue; }
      if (!/^\d+(?:\.\d+)+$/.test(codigo)) continue;
    } else if (!unidad && cantidadBruta == null && precioBruto == null) {
      // Fila de capítulo: solo descripción.
      numeroCapitulo += 1; consecutivo = 0;
      sector = ""; capitulo = `${numeroCapitulo} · ${descripcion}`;
      continue;
    }

    const cantidad = numero(cantidadBruta);
    const valorUnitario = numero(precioBruto);
    if (cantidad <= 0 || valorUnitario <= 0) {
      // Ítems en cero o con errores de fórmula (#REF!) en el Excel: se cuentan para avisar.
      if (descripcion && unidad) omitidas += 1;
      continue;
    }
    consecutivo += 1;
    const claseLinea = clase();
    lineas.push({
      codigo: conCodigos ? codigo : `${numeroCapitulo || 1}.${consecutivo}`,
      sector: sectorActual(),
      clase: claseLinea,
      categoria: esSuministro() ? "Suministros" : "Presupuesto contractual",
      descripcion: descripcion.slice(0, 500),
      unidad: unidad.slice(0, 40),
      cantidad,
      valorUnitario: Math.round(valorUnitario),
    });
  }
  if (!lineas.length) throw new Error("No encontré partidas con cantidad y valor unitario válidos en el Excel.");
  return { lineas, resumenObraCivil, omitidas };
}
