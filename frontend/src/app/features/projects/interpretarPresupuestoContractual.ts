export type LineaPresupuestoImportada = {
  codigo: string;
  sector: string;
  clase: "Item" | "Otro";
  categoria: string;
  descripcion: string;
  unidad: string;
  cantidad: number;
  valorUnitario: number;
};

const normalizar = (valor: unknown) => String(valor ?? "")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

const numero = (valor: unknown) => {
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : 0;
  const limpio = String(valor ?? "").trim().replace(/\s/g, "").replace(/\.(?=\d{3}(?:\D|$))/g, "").replace(",", ".");
  const resultado = Number(limpio);
  return Number.isFinite(resultado) ? resultado : 0;
};

export async function interpretarPresupuestoContractual(archivo: File): Promise<{
  lineas: LineaPresupuestoImportada[];
  resumenObraCivil: number | null;
}> {
  const XLSX = await import("xlsx-js-style");
  const libro = XLSX.read(await archivo.arrayBuffer(), { type: "array", cellFormula: false });
  const nombreHoja = libro.SheetNames.find((nombre) => normalizar(nombre) === "presupuesto") ?? libro.SheetNames[0];
  const hoja = libro.Sheets[nombreHoja];
  if (!hoja?.["!ref"]) throw new Error("El archivo no contiene una hoja de presupuesto con datos.");
  const rango = XLSX.utils.decode_range(hoja["!ref"]);
  let encabezados: Record<string, number> | null = null;
  let filaDatos = rango.s.r;
  for (let fila = rango.s.r; fila <= Math.min(rango.e.r, rango.s.r + 30); fila++) {
    const columnas: Record<string, number> = {};
    for (let columna = rango.s.c; columna <= rango.e.c; columna++) {
      const dato = normalizar(hoja[XLSX.utils.encode_cell({ r: fila, c: columna })]?.v);
      if (["item", "descripcion", "unidad", "cantidad", "valor unitario"].includes(dato)) columnas[dato] = columna;
    }
    if (["item", "descripcion", "unidad", "cantidad", "valor unitario"].every((clave) => clave in columnas)) {
      encabezados = columnas;
      filaDatos = fila + 1;
      break;
    }
  }
  if (!encabezados) throw new Error("No encontré las columnas Ítem, Descripción, Unidad, Cantidad y Valor unitario.");

  const lineas: LineaPresupuestoImportada[] = [];
  let resumenObraCivil: number | null = null;
  let sector = "";
  let capitulo = "";
  for (let fila = filaDatos; fila <= rango.e.r; fila++) {
    const valor = (clave: string) => hoja[XLSX.utils.encode_cell({ r: fila, c: encabezados![clave] })]?.v;
    const codigo = String(valor("item") ?? "").trim();
    const descripcion = String(valor("descripcion") ?? "").trim();
    if (normalizar(`${codigo} ${descripcion}`).startsWith("a. costo directo obra civil")) {
      const valorResumen = numero(hoja[XLSX.utils.encode_cell({ r: fila, c: encabezados["valor unitario"] + 1 })]?.v);
      if (valorResumen > 0) resumenObraCivil = valorResumen;
    }
    if (!codigo || !descripcion) continue;
    if (/^\d+$/.test(codigo)) { sector = `${codigo} · ${descripcion}`; capitulo = ""; continue; }
    if (/^\d+,\d+$/.test(codigo)) { capitulo = `${codigo.replace(",", ".")} · ${descripcion}`; continue; }
    if (!/^\d+(?:\.\d+)+$/.test(codigo)) continue;
    const cantidad = numero(valor("cantidad"));
    const valorUnitario = numero(valor("valor unitario"));
    if (cantidad <= 0 || valorUnitario <= 0) continue;
    lineas.push({
      codigo,
      sector: [sector, capitulo].filter(Boolean).join(" / ").slice(0, 80),
      clase: codigo.startsWith("2.") ? "Otro" : "Item",
      categoria: codigo.startsWith("2.") ? "Mobiliario" : "Presupuesto contractual",
      descripcion: descripcion.slice(0, 500),
      unidad: String(valor("unidad") ?? "").trim().slice(0, 40),
      cantidad,
      valorUnitario: Math.round(valorUnitario),
    });
  }
  if (!lineas.length) throw new Error("No encontré partidas con código, cantidad y valor unitario válidos en el Excel.");
  return { lineas, resumenObraCivil };
}
