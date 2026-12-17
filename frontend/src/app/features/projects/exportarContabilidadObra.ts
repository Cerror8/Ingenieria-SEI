import type { MovimientoContabilidadObraApi } from "../../api/client";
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

function ordenar(movimientos: MovimientoContabilidadObraApi[]) {
  return [...movimientos].sort((a, b) => a.fecha.localeCompare(b.fecha));
}

export async function descargarContabilidadObra(proyecto: Project, movimientos: MovimientoContabilidadObraApi[]) {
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
    poner(general, `E${fila}`, movimiento.actividad, "s");
    poner(general, `F${fila}`, movimiento.descripcion, "s");
    if (movimiento.ingresos) poner(general, `G${fila}`, movimiento.ingresos, "n");
    if (movimiento.egresos) poner(general, `H${fila}`, -Math.abs(movimiento.egresos), "n");
    if (movimiento.deudas) poner(general, `I${fila}`, movimiento.deudas, "n");
    poner(general, `J${fila}`, 0, "n");
    celda(general, `J${fila}`)!.f = indice === 0 ? `SUM(G${fila}:H${fila})` : `J${fila - 1}+SUM(G${fila}:H${fila})`;
    poner(general, `K${fila}`, movimiento.facturaElectronica ? "Si" : "No", "s");
    poner(general, `L${fila}`, movimiento.codigoFactura, "s");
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

  libro.Workbook ??= {};
  const propiedadesLibro = libro.Workbook as typeof libro.Workbook & { CalcPr?: Record<string, string> };
  propiedadesLibro.CalcPr = { ...(propiedadesLibro.CalcPr ?? {}), calcMode: "auto", calcOnSave: "true", fullCalcOnLoad: "true" };
  const fechaNombre = new Date().toISOString().slice(0, 10);
  const nombreProyecto = (proyecto.nombreCorto || proyecto.id).replace(/[<>:"/\\|?*\x00-\x1F]/g, "_").trim() || proyecto.id;
  XLSX.writeFile(libro, `Contabilidad_obra_${nombreProyecto}_${fechaNombre}.xlsx`, { bookType: "xlsx", cellStyles: true, compression: true });
}
