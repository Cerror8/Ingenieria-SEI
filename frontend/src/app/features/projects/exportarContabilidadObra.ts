import type { InsumoProyectoApi, LineaPresupuestoApi, MovimientoContabilidadObraApi } from "../../api/client";
import { etiquetaItemApu, etiquetaLinea } from "./clasificacionApu";
import type { Project } from "../../types";

type Hoja = Record<string, unknown> & { "!ref"?: string; "!merges"?: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }>; "!rows"?: Array<unknown> };
type Celda = { v?: unknown; f?: string; t?: string; s?: unknown; w?: string };

const fechaSerial = (fecha: string) => {
  const [anio, mes, dia] = fecha.slice(0, 10).split("-").map(Number);
  return Math.floor(Date.UTC(anio, mes - 1, dia) / 86_400_000) + 25569;
};

const celda = (hoja: Hoja, direccion: string): Celda | undefined =>
  hoja[direccion] as Celda | undefined;

function poner(hoja: Hoja, direccion: string, valor: unknown, tipo?: string) {
  const anterior = celda(hoja, direccion);
  hoja[direccion] = { ...(anterior ?? {}), v: valor, ...(tipo ? { t: tipo } : {}) };
}

function insertarFilas(XLSX: typeof import("xlsx-js-style"), hoja: Hoja, desde: number, cantidad: number) {
  if (cantidad <= 0) return;
  const rango = XLSX.utils.decode_range(hoja["!ref"] ?? "A1:A1");
  const celdas: Array<[string, Celda]> = [];
  for (const [direccion, contenido] of Object.entries(hoja)) {
    if (direccion.startsWith("!")) continue;
    const pos = XLSX.utils.decode_cell(direccion);
    if (pos.r >= desde) celdas.push([direccion, contenido as Celda]);
  }
  for (const [direccion] of celdas) delete hoja[direccion];
  const moverFormula = (formula: string) => formula.replace(/(\$?[A-Z]{1,3}\$?)(\d+)/g, (_match, columna: string, filaTexto: string) => {
    const fila = Number(filaTexto);
    return columna + (fila >= desde + 1 ? fila + cantidad : fila);
  });
  for (const [direccion, contenido] of celdas) {
    const pos = XLSX.utils.decode_cell(direccion);
    const destino = XLSX.utils.encode_cell({ ...pos, r: pos.r + cantidad });
    if (contenido.f) contenido.f = moverFormula(contenido.f);
    hoja[destino] = contenido;
  }
  for (let r = desde; r < desde + cantidad; r++) {
    for (let c = 0; c <= rango.e.c; c++) {
      const origen = celda(hoja, XLSX.utils.encode_cell({ r: desde - 1, c }));
      if (origen?.s) hoja[XLSX.utils.encode_cell({ r, c })] = { s: origen.s };
    }
  }
  if (hoja["!rows"]) {
    for (let i = rango.e.r; i >= desde; i--) hoja["!rows"][i + cantidad] = hoja["!rows"][i];
    for (let i = desde; i < desde + cantidad; i++) hoja["!rows"][i] = undefined;
  }
  if (hoja["!merges"]) hoja["!merges"] = hoja["!merges"].map((merge) => ({
    s: { ...merge.s, r: merge.s.r >= desde ? merge.s.r + cantidad : merge.s.r },
    e: { ...merge.e, r: merge.e.r >= desde ? merge.e.r + cantidad : merge.e.r },
  }));
  rango.e.r += cantidad;
  hoja["!ref"] = XLSX.utils.encode_range(rango);
}

function ampliarRangoContable(formula: string, ultimoRegistro: number) {
  return formula.replace(/(\$?[A-Z]{1,3}\$?)37\b/g, `$1${ultimoRegistro}`);
}

function limpiarRango(XLSX: typeof import("xlsx-js-style"), hoja: Hoja, rango: string) {
  const limites = XLSX.utils.decode_range(rango);
  for (let r = limites.s.r; r <= limites.e.r; r++) {
    for (let c = limites.s.c; c <= limites.e.c; c++) {
      const direccion = XLSX.utils.encode_cell({ r, c });
      const actual = celda(hoja, direccion);
      if (!actual) continue;
      delete actual.v; delete actual.f; delete actual.w; delete actual.t;
      hoja[direccion] = actual;
    }
  }
}

/** Clasificación APU del libro (hoja Datos) que corresponde a cada insumo del análisis. */
export function clasificacionApu(insumo: Pick<InsumoProyectoApi, "tipo" | "descripcion" | "categoria">): string {
  const texto = `${insumo.descripcion} ${insumo.categoria}`.toLowerCase();
  if (insumo.tipo === "Material") return "Material";
  if (insumo.tipo === "Mano de obra") return "Mano de obra";
  if (insumo.tipo === "Transporte") return "Transporte";
  if (/herramienta men/.test(texto)) return "Herramienta menor";
  if (/retroexcavadora|excavadora|volqueta|motoniveladora|vibrocompactador|compactador|bulldozer|buldozer|cargador|grua|grúa|minicargador|carrotanque|irrigador|finisher|pavimentadora/.test(texto)) return "Maquinaria";
  return "Equipos";
}

const borde = { style: "thin", color: { rgb: "D9D9D9" } };
const ESTILO = {
  titulo: { font: { bold: true, sz: 13, color: { rgb: "1B1B1B" } } },
  sub: { font: { italic: true, sz: 9, color: { rgb: "666666" } } },
  encabezado: {
    font: { bold: true, color: { rgb: "FFFFFF" } }, fill: { fgColor: { rgb: "1B1B1B" } },
    alignment: { horizontal: "center", vertical: "center", wrapText: true },
    border: { top: borde, bottom: borde, left: borde, right: borde },
  },
  celda: { border: { top: borde, bottom: borde, left: borde, right: borde }, alignment: { vertical: "top", wrapText: true } },
  pesos: { numFmt: '"$"#,##0', border: { top: borde, bottom: borde, left: borde, right: borde } },
  numero: { numFmt: "#,##0.####", border: { top: borde, bottom: borde, left: borde, right: borde } },
  porcentaje: { numFmt: "0.0%", border: { top: borde, bottom: borde, left: borde, right: borde } },
  total: { font: { bold: true }, fill: { fgColor: { rgb: "FCE4C4" } }, numFmt: '"$"#,##0', border: { top: borde, bottom: borde, left: borde, right: borde } },
};

/**
 * Hoja "Presupuesto APU": todo el análisis de precios del proyecto (sin la descripción larga del APU)
 * con la organización del libro. La "Clasificación APU" es el ítem del presupuesto (código · descripción):
 * es la misma clasificación que se elige al registrar un movimiento, así el comparativo de arriba
 * enlaza lo presupuestado de cada ítem con los egresos de la hoja General.
 */
function agregarHojaPresupuestoApu(
  XLSX: typeof import("xlsx-js-style"),
  libro: import("xlsx-js-style").WorkBook,
  proyecto: Project,
  insumos: InsumoProyectoApi[],
  lineas: LineaPresupuestoApi[],
  ultimaFilaGeneral: number,
  movimientos: MovimientoContabilidadObraApi[],
) {
  // Valores ya calculados en cada celda (además de la fórmula) para que el libro se vea bien
  // incluso en visores que no recalculan al abrir (vista previa de Drive, celular).
  const valorInsumo = (i: InsumoProyectoApi) => Math.round(i.rendimiento * i.itemCantidad * i.valorUnitario);
  const etiquetaInsumo = (i: InsumoProyectoApi) => etiquetaItemApu({ codigo: i.itemCodigo, descripcion: i.itemDescripcion });
  // Ítems del comparativo: los del presupuesto contractual, y si no llegaron, los que aparecen en los insumos.
  const items: Array<{ etiqueta: string; valorManual: number | null }> = [];
  const vistos = new Set<string>();
  // Primero los ítems APU y luego indirectos y otros, como en el presupuesto contractual.
  const ordenClase = { Item: 0, Indirecto: 1, Otro: 2 } as const;
  for (const linea of [...lineas].sort((x, y) => ordenClase[x.clase] - ordenClase[y.clase])) {
    const etiqueta = etiquetaLinea(linea);
    if (vistos.has(etiqueta)) continue;
    vistos.add(etiqueta);
    const tieneInsumos = insumos.some((i) => etiquetaInsumo(i) === etiqueta);
    items.push({ etiqueta, valorManual: tieneInsumos ? null : Math.round(linea.valorTotal) });
  }
  for (const insumo of insumos) {
    const etiqueta = etiquetaInsumo(insumo);
    if (!vistos.has(etiqueta)) { vistos.add(etiqueta); items.push({ etiqueta, valorManual: null }); }
  }
  const presupuestado = (etiqueta: string) =>
    insumos.filter((i) => etiquetaInsumo(i) === etiqueta).reduce((suma, i) => suma + valorInsumo(i), 0);
  const ejecutado = (etiqueta: string) =>
    movimientos.filter((m) => m.clasificacion === etiqueta).reduce((suma, m) => suma + Math.abs(m.egresos || 0), 0);
  const hoja: Hoja = {};
  const set = (direccion: string, valor: unknown, estilo?: unknown, formula?: string) => {
    const tipo = typeof valor === "number" ? "n" : "s";
    hoja[direccion] = { v: valor ?? "", t: tipo, ...(estilo ? { s: estilo } : {}), ...(formula ? { f: formula } : {}) };
  };
  set("A1", "Presupuesto APU · comparativo por ítem", ESTILO.titulo);
  set("A2", `${proyecto.id} · ${proyecto.name}`, ESTILO.sub);
  set("A3", "La Clasificación APU es el ítem del presupuesto. El ejecutado suma los egresos de la hoja General registrados con esa clasificación.", ESTILO.sub);

  // Comparativo por ítem APU (desde la fila 6).
  const encabezadoResumen = ["Clasificación (partida del presupuesto)", "Presupuestado", "Ejecutado (General)", "Diferencia", "% ejecutado"];
  encabezadoResumen.forEach((titulo, i) => set(XLSX.utils.encode_cell({ r: 4, c: i }), titulo, ESTILO.encabezado));
  const filaOtros = 6 + items.length;
  const filaTotal = filaOtros + 1;
  const inicioDetalle = filaTotal + 4; // fila Excel del primer insumo
  const finDetalle = Math.max(inicioDetalle, inicioDetalle + insumos.length - 1);
  const rangoGeneralC = `General!$C$8:$C$${ultimaFilaGeneral}`;
  const rangoGeneralH = `General!$H$8:$H$${ultimaFilaGeneral}`;
  let totalB = 0, totalItemsC = 0;
  items.forEach(({ etiqueta, valorManual }, i) => {
    const fila = 6 + i;
    set(`A${fila}`, etiqueta, ESTILO.celda);
    const b = valorManual ?? presupuestado(etiqueta), c = ejecutado(etiqueta);
    totalB += b; totalItemsC += c;
    if (valorManual !== null) set(`B${fila}`, b, ESTILO.pesos); // ítem con precio manual (sin APU)
    else set(`B${fila}`, b, ESTILO.pesos, `SUMIF($C$${inicioDetalle}:$C$${finDetalle},A${fila},$L$${inicioDetalle}:$L$${finDetalle})`);
    set(`C${fila}`, c, ESTILO.pesos, `-SUMIF(${rangoGeneralC},A${fila},${rangoGeneralH})`);
    set(`D${fila}`, b - c, ESTILO.pesos, `B${fila}-C${fila}`);
    set(`E${fila}`, b ? c / b : 0, ESTILO.porcentaje, `IF(B${fila}=0,0,C${fila}/B${fila})`);
  });
  // Egresos registrados con clasificaciones generales (Indirectos, Caja menor, Impuestos…).
  const totalEgresos = movimientos.reduce((suma, m) => suma + Math.abs(m.egresos || 0), 0);
  const otros = totalEgresos - totalItemsC;
  set(`A${filaOtros}`, "Sin partida del presupuesto (indirectos, componentes y otros)", ESTILO.celda);
  set(`B${filaOtros}`, 0, ESTILO.pesos);
  set(`C${filaOtros}`, otros, ESTILO.pesos, items.length ? `-SUM(${rangoGeneralH})-SUM(C6:C${filaOtros - 1})` : `-SUM(${rangoGeneralH})`);
  set(`D${filaOtros}`, -otros, ESTILO.pesos, `B${filaOtros}-C${filaOtros}`);
  set(`E${filaOtros}`, 0, ESTILO.porcentaje, `IF(B${filaOtros}=0,0,C${filaOtros}/B${filaOtros})`);
  set(`A${filaTotal}`, "Total", ESTILO.total);
  const totales: Record<string, number> = { B: totalB, C: totalEgresos, D: totalB - totalEgresos };
  for (const columna of ["B", "C", "D"]) set(`${columna}${filaTotal}`, totales[columna], ESTILO.total, `SUM(${columna}6:${columna}${filaOtros})`);
  set(`E${filaTotal}`, totalB ? totalEgresos / totalB : 0, { ...ESTILO.porcentaje, font: { bold: true } }, `IF(B${filaTotal}=0,0,C${filaTotal}/B${filaTotal})`);

  // Detalle de insumos con la forma del registro del libro.
  const encabezados = ["No.", "Ítem", "Clasificación APU", "Involucrado / Proveedor", "Actividad", "Descripción", "Unidad",
    "Consumo por unidad", "Cantidad del ítem", "Cantidad total", "Valor unitario", "Valor presupuestado", "Tipo de insumo"];
  set(`A${inicioDetalle - 2}`, "Insumos de los análisis de precios unitarios", ESTILO.sub);
  encabezados.forEach((titulo, i) => set(XLSX.utils.encode_cell({ r: inicioDetalle - 2, c: i }), titulo, ESTILO.encabezado));
  insumos.forEach((insumo, indice) => {
    const fila = inicioDetalle + indice;
    set(`A${fila}`, indice + 1, ESTILO.celda);
    set(`B${fila}`, insumo.itemCodigo || "", ESTILO.celda);
    set(`C${fila}`, etiquetaInsumo(insumo), ESTILO.celda);
    set(`D${fila}`, "", ESTILO.celda);
    set(`E${fila}`, `${insumo.itemDescripcion}${insumo.itemUnidad ? ` (${insumo.itemUnidad})` : ""}`, ESTILO.celda);
    set(`F${fila}`, insumo.descripcion, ESTILO.celda);
    set(`G${fila}`, insumo.unidad || "", ESTILO.celda);
    set(`H${fila}`, insumo.rendimiento, ESTILO.numero);
    set(`I${fila}`, insumo.itemCantidad, ESTILO.numero);
    set(`J${fila}`, insumo.rendimiento * insumo.itemCantidad, ESTILO.numero, `H${fila}*I${fila}`);
    set(`K${fila}`, insumo.valorUnitario, ESTILO.pesos);
    set(`L${fila}`, valorInsumo(insumo), ESTILO.pesos, `J${fila}*K${fila}`);
    set(`M${fila}`, clasificacionApu(insumo), ESTILO.celda);
  });
  if (!insumos.length) set(`A${inicioDetalle}`, "El presupuesto del proyecto aún no tiene ítems con análisis de precio unitario.", ESTILO.sub);
  const filaSuma = finDetalle + 1;
  set(`K${filaSuma}`, "Total", ESTILO.total);
  set(`L${filaSuma}`, insumos.reduce((suma, i) => suma + valorInsumo(i), 0), ESTILO.total, `SUM(L${inicioDetalle}:L${finDetalle})`);

  hoja["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: filaSuma - 1, c: encabezados.length - 1 } });
  (hoja as Record<string, unknown>)["!cols"] = [8, 10, 44, 24, 40, 44, 9, 12, 12, 12, 14, 16, 18].map((wch) => ({ wch }));
  (hoja as Record<string, unknown>)["!autofilter"] = { ref: `A${inicioDetalle - 1}:M${filaSuma - 1}` };
  libro.SheetNames = libro.SheetNames.filter((nombre) => nombre !== "Presupuesto APU");
  const posicionDatos = libro.SheetNames.indexOf("Datos");
  libro.SheetNames.splice(posicionDatos >= 0 ? posicionDatos : libro.SheetNames.length, 0, "Presupuesto APU");
  libro.Sheets["Presupuesto APU"] = hoja as import("xlsx-js-style").WorkSheet;
}

function ordenar(movimientos: MovimientoContabilidadObraApi[]) {
  return [...movimientos].sort((a, b) => a.fecha.localeCompare(b.fecha));
}

export async function descargarContabilidadObra(
  proyecto: Project,
  movimientos: MovimientoContabilidadObraApi[],
  insumos: InsumoProyectoApi[] = [],
  lineas: LineaPresupuestoApi[] = [],
) {
  const XLSX = await import("xlsx-js-style");
  const respuesta = await fetch(`${import.meta.env.BASE_URL}plantillas/ADM-DOC-012_Contabilidad_obra.xlsx`);
  if (!respuesta.ok) throw new Error("No se pudo abrir la plantilla ADM-DOC-012.");
  const libro = XLSX.read(await respuesta.arrayBuffer(), { type: "array", cellStyles: true, cellFormula: true });
  const general = libro.Sheets.General as Hoja | undefined;
  const manoObra = libro.Sheets["Mano de obra"] as Hoja | undefined;
  const prestamos = libro.Sheets.Prestamos as Hoja | undefined;
  if (!general || !manoObra || !prestamos) throw new Error("La plantilla no conserva las hojas General, Mano de obra y Préstamos.");

  const filas = ordenar(movimientos);
  const adicionales = Math.max(0, filas.length - 30);
  insertarFilas(XLSX, general, 37, adicionales);
  const ultimaFila = Math.max(37, 7 + filas.length);
  if (adicionales) {
    for (const [, formula] of Object.entries(general)) {
      if (formula && typeof formula === "object" && "f" in formula) (formula as Celda).f = ampliarRangoContable((formula as Celda).f ?? "", ultimaFila);
    }
  }
  limpiarRango(XLSX, general, `A8:M${ultimaFila}`);
  poner(general, "C3", proyecto.name, "s");
  poner(general, "C2", "", "s");

  for (const [indice, movimiento] of filas.entries()) {
    const fila = indice + 8;
    poner(general, `A${fila}`, indice + 1, "n");
    poner(general, `B${fila}`, fechaSerial(movimiento.fecha), "n");
    poner(general, `C${fila}`, movimiento.clasificacion, "s");
    poner(general, `D${fila}`, movimiento.tercero, "s");
    const componente = movimiento.grupoApu ? [movimiento.grupoApu, movimiento.insumoApu].filter(Boolean).join(": ") : "";
    poner(general, `E${fila}`, [movimiento.actividad, componente].filter(Boolean).join(" · "), "s");
    poner(general, `F${fila}`, movimiento.descripcion, "s");
    if (movimiento.ingresos) poner(general, `G${fila}`, movimiento.ingresos, "n");
    if (movimiento.egresos) poner(general, `H${fila}`, -Math.abs(movimiento.egresos), "n");
    if (movimiento.deudas) poner(general, `I${fila}`, movimiento.deudas, "n");
    poner(general, `J${fila}`, 0, "n");
    celda(general, `J${fila}`)!.f = indice === 0 ? `SUM(G${fila}:H${fila})` : `J${fila - 1}+SUM(G${fila}:H${fila})`;
    poner(general, `K${fila}`, movimiento.facturaElectronica ? "Si" : "No", "s");
    const soporte = movimiento.numeroSoporte ? `N.º ${String(movimiento.numeroSoporte).padStart(4, "0")}` : "";
    poner(general, `L${fila}`, [movimiento.tipoSoporte && movimiento.tipoSoporte !== "Factura electrónica" ? movimiento.tipoSoporte : "", movimiento.codigoFactura, soporte].filter(Boolean).join(" · "), "s");
    poner(general, `M${fila}`, movimiento.observaciones, "s");
  }
  const totales = Math.max(38, filas.length + 8);
  const ultimaEntrada = Math.max(8, filas.length + 7);
  poner(general, `F${totales}`, "Totales", "s");
  for (const columna of ["G", "H", "I"]) {
    poner(general, `${columna}${totales}`, 0, "n");
    celda(general, `${columna}${totales}`)!.f = `SUM(${columna}8:${columna}${ultimaEntrada})`;
  }
  poner(general, `J${totales}`, 0, "n");
  celda(general, `J${totales}`)!.f = `SUM(G${totales}:H${totales})`;

  const inversionistas = [...new Set(filas.filter((m) => m.clasificacion.toLowerCase() === "inversión" && m.ingresos > 0).map((m) => m.tercero.trim()).filter(Boolean))].slice(0, 3);
  for (let i = 0; i < 3; i++) {
    const fila = i + 2;
    if (inversionistas[i]) {
      poner(general, `F${fila}`, inversionistas[i], "s");
      poner(general, `G${fila}`, 0, "n"); celda(general, `G${fila}`)!.f = `IFERROR(H${fila}/$H$5,0)`;
      poner(general, `H${fila}`, 0, "n"); celda(general, `H${fila}`)!.f = `SUMIFS($G$8:$G$${ultimaFila},$D$8:$D$${ultimaFila},F${fila},$C$8:$C$${ultimaFila},"Inversión")`;
      poner(general, `I${fila}`, 0, "n"); celda(general, `I${fila}`)!.f = `H${fila}`;
      poner(general, `J${fila}`, 0, "n"); celda(general, `J${fila}`)!.f = `+$H$${totales}*G${fila}`;
      poner(general, `K${fila}`, 0, "n"); celda(general, `K${fila}`)!.f = `SUM(I${fila}:J${fila})`;
      poner(general, `L${fila}`, 0, "n"); celda(general, `L${fila}`)!.f = `SUMIF($C$8:$C$${ultimaFila},$L$1,$H$8:$H$${ultimaFila})*G${fila}`;
      poner(general, `M${fila}`, 0, "n"); celda(general, `M${fila}`)!.f = `K${fila}-L${fila}`;
    } else limpiarRango(XLSX, general, `F${fila}:M${fila}`);
  }
  poner(general, "G5", 0, "n"); celda(general, "G5")!.f = "SUM(G2:G4)";
  // Columnas del bloque Sociedad con ancho suficiente para cifras grandes (evita "#####").
  const anchos = ((general as Record<string, unknown>)["!cols"] as Array<{ wch?: number } | undefined> | undefined) ?? [];
  for (const indice of [7, 8, 9, 10, 11, 12]) anchos[indice] = { ...(anchos[indice] ?? {}), wch: Math.max(anchos[indice]?.wch ?? 0, 17) };
  (general as Record<string, unknown>)["!cols"] = anchos;
  for (const columna of ["H", "I", "J", "K", "L", "M"]) {
    poner(general, `${columna}5`, 0, "n"); celda(general, `${columna}5`)!.f = `SUM(${columna}2:${columna}4)`;
  }

  const personal = filas.filter((m) => m.clasificacion.toLowerCase() === "mano de obra");
  const personalExtra = Math.max(0, personal.length - 55);
  insertarFilas(XLSX, manoObra, 59, personalExtra);
  limpiarRango(XLSX, manoObra, `A5:N${59 + personalExtra}`);
  for (const [indice, movimiento] of personal.entries()) {
    const fila = indice + 5;
    poner(manoObra, `A${fila}`, indice + 1, "n");
    poner(manoObra, `B${fila}`, fechaSerial(movimiento.fecha), "n");
    poner(manoObra, `C${fila}`, movimiento.tercero, "s");
    poner(manoObra, `D${fila}`, movimiento.actividad, "s");
    poner(manoObra, `E${fila}`, movimiento.cargo, "s");
    poner(manoObra, `F${fila}`, [movimiento.periodo, movimiento.descripcionLaboral].filter(Boolean).join(" · "), "s");
    poner(manoObra, `G${fila}`, movimiento.fechaInicio ? fechaSerial(movimiento.fechaInicio) : "", movimiento.fechaInicio ? "n" : "s");
    poner(manoObra, `H${fila}`, movimiento.fechaFin ? fechaSerial(movimiento.fechaFin) : "", movimiento.fechaFin ? "n" : "s");
    poner(manoObra, `I${fila}`, -Math.abs(movimiento.egresos), "n");
    if (movimiento.pagoExtra) poner(manoObra, `J${fila}`, -Math.abs(movimiento.pagoExtra), "n");
    poner(manoObra, `K${fila}`, movimiento.observaciones, "s");
  }
  const totalPersonal = 60 + personalExtra;
  poner(manoObra, `H${totalPersonal}`, "Total", "s");
  poner(manoObra, `I${totalPersonal}`, 0, "n"); celda(manoObra, `I${totalPersonal}`)!.f = `SUM(I5:I${totalPersonal - 1})`;
  poner(manoObra, `J${totalPersonal}`, 0, "n"); celda(manoObra, `J${totalPersonal}`)!.f = `SUM(J5:J${totalPersonal - 1})`;

  const prestamosMov = filas.filter((m) => m.esPrestamo);
  const prestamosExtra = Math.max(0, prestamosMov.length - 8);
  insertarFilas(XLSX, prestamos, 11, prestamosExtra);
  limpiarRango(XLSX, prestamos, `A4:D${11 + prestamosExtra}`);
  for (const [indice, movimiento] of prestamosMov.entries()) {
    const fila = indice + 4;
    poner(prestamos, `A${fila}`, indice + 1, "n");
    poner(prestamos, `B${fila}`, fechaSerial(movimiento.fecha), "n");
    poner(prestamos, `C${fila}`, movimiento.deudas || movimiento.egresos, "n");
    poner(prestamos, `D${fila}`, movimiento.actividad || movimiento.descripcion, "s");
  }
  const totalPrestamos = 12 + prestamosExtra;
  poner(prestamos, `B${totalPrestamos}`, "Total", "s");
  poner(prestamos, `C${totalPrestamos}`, 0, "n"); celda(prestamos, `C${totalPrestamos}`)!.f = `SUM(C4:C${totalPrestamos - 1})`;

  agregarHojaPresupuestoApu(XLSX, libro, proyecto, insumos, lineas, ultimaFila, filas);

  libro.Workbook ??= {};
  const propiedadesLibro = libro.Workbook as typeof libro.Workbook & { CalcPr?: Record<string, string> };
  propiedadesLibro.CalcPr = { ...(propiedadesLibro.CalcPr ?? {}), calcMode: "auto", calcOnSave: "true", fullCalcOnLoad: "true" };
  const fechaNombre = new Date().toISOString().slice(0, 10);
  const nombreProyecto = (proyecto.nombreCorto || proyecto.id).replace(/[<>:"/\\|?*\x00-\x1F]/g, "_").trim() || proyecto.id;
  XLSX.writeFile(libro, `Contabilidad_obra_${nombreProyecto}_${fechaNombre}.xlsx`, { bookType: "xlsx", cellStyles: true, compression: true });
}
