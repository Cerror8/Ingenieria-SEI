import path from "node:path";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";

/**
 * Excel diligenciado de un formato, construido sobre su plantilla con ExcelJS para conservar
 * estilos, bordes, celdas combinadas, anchos y área de impresión del libro original:
 * - PPTO con contraste de precios → hoja PRESUPUESTO (Ricaurte), capítulos, contraste y resumen AIU.
 * - PPTO por capítulos → hoja PRESUPUESTO (Alcantarillado), subtotales por capítulo y resumen AIU.
 * - APU → hoja APU con un bloque por ítem (equipo, materiales, transporte, mano de obra e indirectos).
 * - Otros formatos → una hoja con sus campos como columnas.
 * Cada fórmula lleva su resultado para verse bien en visores que no recalculan.
 */

// frontend/public/plantillas queda tres niveles arriba tanto desde src/formatos como desde dist/formatos.
const DIRECTORIO_PLANTILLAS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../frontend/public/plantillas");

type Valores = Record<string, string>;
export type DatosExportarFormato = {
  formato: { id: string; nombre: string; campos: string[] };
  filas: Valores[];
  proyecto?: { nombre: string; entidad?: string } | null;
};

const CAMPO_GRUPO = "Grupo (Equipo / Materiales / Transporte / Mano de obra / Costos indirectos)";

/** Números a la colombiana (1.234.567,5 / 35.000) o con punto decimal. */
export function numero(valor: string | undefined | null): number | null {
  if (valor === undefined || valor === null) return null;
  let t = String(valor).trim().replace(/[$\s%]/g, "");
  if (!t) return null;
  const punto = t.includes("."), coma = t.includes(",");
  if (punto && coma) t = t.lastIndexOf(",") > t.lastIndexOf(".") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  else if (coma) t = /,\d{3}$/.test(t) && t.split(",").length > 2 ? t.replace(/,/g, "") : t.replace(",", ".");
  else if (punto && (t.split(".").length > 2 || /^-?[1-9]\d{0,2}\.\d{3}$/.test(t))) t = t.replace(/\./g, "");
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function compararCodigos(a: string, b: string): number {
  const pa = a.split(/[.,\s-]+/).filter(Boolean), pb = b.split(/[.,\s-]+/).filter(Boolean);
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

function grupoApu(fila: Valores): string {
  const g = (fila[CAMPO_GRUPO] ?? "").toLowerCase();
  if (g.startsWith("equi") || g.startsWith("herr")) return "Equipo";
  if (g.startsWith("mat")) return "Materiales";
  if (g.startsWith("trans")) return "Transporte";
  if (g.startsWith("mano")) return "Mano de obra";
  if (g.startsWith("cost") || g.startsWith("indir") || g.startsWith("aiu")) return "Costos indirectos";
  return "";
}

function porcentajeHerramienta(fila: Valores): number {
  const rendimiento = numero(fila["Rendimiento"]);
  return numero(fila["Porcentaje (costos indirectos)"]) ?? (rendimiento !== null && rendimiento > 0 && rendimiento < 1 ? rendimiento * 100 : 5);
}

type Estilo = Partial<ExcelJS.Style>;
type Molde = { altura?: number; estilos: Estilo[]; valores: ExcelJS.CellValue[]; merges: Array<[number, number]> };
const clonar = <T>(x: T): T => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
const COL = (l: string) => l.split("").reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

/** Utilidades para reconstruir filas copiando el formato de filas modelo de la plantilla. */
function editor(hoja: ExcelJS.Worksheet, columnas: number) {
  const merges = (): string[] => ((hoja.model as unknown as { merges?: string[] }).merges ?? []).slice();
  const molde = (r: number): Molde => {
    const fila = hoja.getRow(r);
    const propias: Array<[number, number]> = [];
    for (const m of merges()) {
      const [a, b] = m.split(":");
      const ra = Number(a.replace(/[A-Z]+/, "")), rb = Number(b.replace(/[A-Z]+/, ""));
      if (ra === r && rb === r) propias.push([COL(a.replace(/\d+/, "")), COL(b.replace(/\d+/, ""))]);
    }
    return {
      altura: fila.height,
      estilos: Array.from({ length: columnas }, (_, i) => clonar(fila.getCell(i + 1).style)),
      valores: Array.from({ length: columnas }, (_, i) => {
        const v = fila.getCell(i + 1).value;
        return v && typeof v === "object" && "formula" in (v as object) ? null : clonar(v);
      }),
      merges: propias,
    };
  };
  const limpiarDesde = (r: number) => {
    for (const m of merges()) {
      const ra = Number(m.split(":")[0].replace(/[A-Z]+/, ""));
      if (ra >= r) hoja.unMergeCells(m);
    }
    const dv = (hoja as unknown as { dataValidations?: { model: Record<string, unknown> } }).dataValidations;
    if (dv?.model) for (const k of Object.keys(dv.model)) if (Number(k.replace(/^[A-Z]+/, "").split(":")[0]) >= r) delete dv.model[k];
    // Se vacían las filas (valor, estilo y alto) en lugar de eliminarlas: spliceRows de ExcelJS deja restos.
    const ultima = Math.max(hoja.rowCount, hoja.actualRowCount);
    for (let i = r; i <= ultima; i++) {
      const fila = hoja.getRow(i);
      fila.height = undefined as unknown as number;
      fila.eachCell({ includeEmpty: true }, (celda) => {
        celda.value = null;
        celda.style = {};
      });
    }
  };
  /** Copia el modelo en la fila r: alto, estilos, combinadas y (opcional) los textos fijos. */
  const aplicar = (r: number, m: Molde, conTextos = true) => {
    const fila = hoja.getRow(r);
    fila.hidden = false;
    if (m.altura) fila.height = m.altura;
    m.estilos.forEach((s, i) => { if (s && Object.keys(s).length) fila.getCell(i + 1).style = clonar(s); });
    if (conTextos) m.valores.forEach((v, i) => { if (v !== null && v !== undefined && v !== "") fila.getCell(i + 1).value = clonar(v); });
    for (const [a, b] of m.merges) hoja.mergeCells(r, a, r, b);
  };
  const poner = (r: number, c: number | string, valor: unknown, formula?: string) => {
    const celda = hoja.getCell(r, typeof c === "string" ? COL(c) : c);
    const v = valor === undefined || valor === null || valor === "" ? null : valor;
    celda.value = formula ? ({ formula, result: (v ?? undefined) as number | string | undefined } as ExcelJS.CellFormulaValue) : (v as ExcelJS.CellValue);
  };
  return { molde, limpiarDesde, aplicar, poner };
}

function porCapitulo(filas: Valores[]) {
  const grupos: Array<{ nombre: string; filas: Valores[] }> = [];
  for (const fila of filas) {
    const nombre = (fila["Capítulo"] ?? "").trim() || "Sin capítulo";
    let g = grupos.find((x) => x.nombre === nombre);
    if (!g) { g = { nombre, filas: [] }; grupos.push(g); }
    g.filas.push(fila);
  }
  return grupos;
}

function partesCapitulo(nombre: string, filas: Valores[], indice: number): [string, string] {
  const m = nombre.match(/^\s*([\d.,]+)\s*[-.:)]?\s+(.+)$/);
  if (m) return [m[1].replace(/[.,]$/, ""), m[2]];
  const codigo = (filas.find((f) => f["Ítem"])?.["Ítem"] ?? "").split(/[.,]/)[0];
  return [codigo || String(indice + 1), nombre];
}

async function abrir(archivo: string) {
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.readFile(path.join(DIRECTORIO_PLANTILLAS, archivo));
  return libro;
}

function quitarHoja(libro: ExcelJS.Workbook, nombre: string) {
  const hoja = libro.getWorksheet(nombre);
  if (hoja) libro.removeWorksheet(hoja.id);
}

async function capitulos(datos: DatosExportarFormato) {
  const libro = await abrir("PPTO_capitulos_APU_plantilla.xlsx");
  quitarHoja(libro, "APU");
  const hoja = libro.getWorksheet("PRESUPUESTO")!;
  const e = editor(hoja, 8);
  const mCap = e.molde(6), mItem = e.molde(7), mSub = e.molde(15);
  const mRes = [46, 47, 48, 49, 50, 51, 52].map((r) => e.molde(r));
  const mPie = [56, 57, 58, 60].map((r) => e.molde(r));
  e.limpiarDesde(6);
  if (datos.proyecto?.entidad) hoja.getCell("A1").value = datos.proyecto.entidad.toUpperCase();
  if (datos.proyecto) hoja.getCell("A3").value = datos.proyecto.nombre.toUpperCase();

  let r = 6;
  const subtotales: Array<{ fila: number; valor: number }> = [];
  porCapitulo(datos.filas).forEach((g, i) => {
    const [num, nombre] = partesCapitulo(g.nombre, g.filas, i);
    e.aplicar(r, mCap, false); e.poner(r, 1, num); e.poner(r, 2, nombre.toUpperCase());
    r++;
    const ini = r;
    let suma = 0;
    for (const f of g.filas) {
      const cant = numero(f["Cantidad"]), vu = numero(f["Valor unitario"]);
      const parcial = cant !== null && vu !== null ? cant * vu : null;
      suma += parcial ?? 0;
      e.aplicar(r, mItem, false);
      e.poner(r, 1, f["Ítem"]); e.poner(r, 2, f["Descripción"]); e.poner(r, 3, f["Unidad"]);
      e.poner(r, 4, cant); e.poner(r, 5, vu);
      e.poner(r, 6, parcial ?? "", `IF(OR(D${r}="",E${r}=""),"",D${r}*E${r})`);
      if (f["Observaciones"]) e.poner(r, 8, f["Observaciones"]);
      r++;
    }
    e.aplicar(r, mSub, false); e.poner(r, 2, "SUBTOTAL");
    e.poner(r, 6, suma, `SUM(F${ini}:F${Math.max(ini, r - 1)})`);
    subtotales.push({ fila: r, valor: suma });
    r++;
  });
  const cd = r;
  const cdValor = subtotales.reduce((s, x) => s + x.valor, 0);
  const pct = (i: number) => (typeof mRes[i].valores[4] === "number" ? (mRes[i].valores[4] as number) : 0);
  const aiu = [1, 2, 3].map((i) => cdValor * pct(i));
  const total = cdValor + aiu.reduce((a, b) => a + b, 0);
  const inter = total * pct(5);
  const formulas = [subtotales.map((s) => `F${s.fila}`).join("+") || "0", `$F$${cd}*E${cd + 1}`, `$F$${cd}*E${cd + 2}`, `$F$${cd}*E${cd + 3}`, `SUM(F${cd}:F${cd + 3})`, `F${cd + 4}*E${cd + 5}`, `F${cd + 4}+F${cd + 5}`];
  const resultados = [cdValor, ...aiu, total, inter, total + inter];
  mRes.forEach((m, i) => {
    e.aplicar(cd + i, m);
    if (!m.merges.length) hoja.mergeCells(cd + i, 1, cd + i, 4);
    e.poner(cd + i, 6, resultados[i], formulas[i]);
  });
  const fin = cd + mRes.length;
  [fin + 3, fin + 4, fin + 5, fin + 7].forEach((rr, i) => e.aplicar(rr, mPie[i]));
  hoja.pageSetup.printArea = `A1:F${fin + 7}`;
  return libro;
}

async function contraste(datos: DatosExportarFormato) {
  const libro = await abrir("PPTO_contraste_precios_plantilla.xlsx");
  const hoja = libro.getWorksheet("PRESUPUESTO")!;
  const N = COL("AC");
  const e = editor(hoja, N);
  const mCap = e.molde(8), mItem = e.molde(9);
  const mRes = Array.from({ length: 9 }, (_, i) => e.molde(88 + i));
  const mPie = [98, 99, 101].map((r) => e.molde(r));
  e.limpiarDesde(7);
  if (datos.proyecto) hoja.getCell("A4").value = `PRESUPUESTO PARA LA CONSTRUCCIÓN DE ${datos.proyecto.nombre.toUpperCase()}`;

  let r = 7;
  let cd = 0;
  const filasItems: Array<{ r: number; total: number | null }> = [];
  const filasCap: Array<{ r: number; total: number }> = [];
  porCapitulo(datos.filas).forEach((g, i) => {
    const [num, nombre] = partesCapitulo(g.nombre, g.filas, i);
    const rc = r;
    e.aplicar(r, mCap, false); e.poner(r, "A", num); e.poner(r, "B", nombre.toUpperCase());
    r++;
    const ini = r;
    let suma = 0;
    for (const f of g.filas) {
      const cant = numero(f["Cantidad"]), vu = numero(f["Valor unitario"]);
      const total = cant !== null && vu !== null ? Math.round(cant * vu) : null;
      suma += total ?? 0;
      const refI = numero(f["VU referencia INVIAS"]), refO = numero(f["VU otras entidades"]);
      const t = (f["Referencia adoptada (INVIAS / Otra entidad)"] ?? "").trim().toUpperCase();
      const adoptada = !t ? "" : t.startsWith("INVIAS") ? "INVIAS" : "OTRA ENTIDAD";
      const ref = adoptada === "INVIAS" ? refI : adoptada ? refO : null;
      e.aplicar(r, mItem, false);
      e.poner(r, "A", f["Ítem"]); e.poner(r, "B", f["Descripción"]); e.poner(r, "C", f["Unidad"]);
      e.poner(r, "D", cant); e.poner(r, "E", vu);
      e.poner(r, "F", total ?? "", `IF(OR(D${r}="",E${r}=""),"",ROUND(D${r}*E${r},0))`);
      e.poner(r, "M", refI ?? "", `IF(T${r}="","",T${r})`);
      e.poner(r, "N", refO ?? "", `IF(Y${r}="","",Y${r})`);
      e.poner(r, "O", ref && vu !== null ? vu / ref - 1 : "", `IF(Z${r}="","",E${r}/IF(Z${r}="INVIAS",M${r},N${r})-1)`);
      e.poner(r, "Q", f["Código INVIAS"]); e.poner(r, "R", f["Descripción referencia INVIAS"]); e.poner(r, "S", refI !== null ? f["Unidad"] : "");
      e.poner(r, "T", refI); e.poner(r, "U", f["Entidad de referencia"]); e.poner(r, "V", f["Código entidad"]);
      e.poner(r, "X", refO !== null ? f["Unidad"] : ""); e.poner(r, "Y", refO); e.poner(r, "Z", adoptada);
      e.poner(r, "AA", ref && vu !== null && cant !== null ? (vu - ref) * cant : "", `IF(O${r}="","",(E${r}-IF(Z${r}="INVIAS",M${r},N${r}))*D${r})`);
      e.poner(r, "AB", f["Equivalencia (Igual / Similar / Sin referencia)"]); e.poner(r, "AC", f["Observación"]);
      filasItems.push({ r, total });
      r++;
    }
    cd += suma;
    e.poner(rc, "F", suma, `SUM(F${ini}:F${Math.max(ini, r - 1)})`);
    filasCap.push({ r: rc, total: suma });
  });
  const ultima = Math.max(7, r - 1);
  const rango = `SUMPRODUCT((ISNUMBER(D7:D${ultima}))*(ISNUMBER(E7:E${ultima})),D7:D${ultima},E7:E${ultima})`;
  e.poner(2, "G", cd, rango);
  for (const x of [...filasItems.map((f) => ({ r: f.r, total: f.total ?? 0 })), ...filasCap]) e.poner(x.r, "G", cd ? x.total / cd : "", `IF(F${x.r}="","",F${x.r}/$G$2)`);
  // Lista desplegable de la referencia adoptada y la equivalencia, como en la plantilla.
  for (const { r: f } of filasItems) {
    hoja.getCell(`Z${f}`).dataValidation = { type: "list", allowBlank: true, formulae: ['"INVIAS,OTRA ENTIDAD"'] };
    hoja.getCell(`AB${f}`).dataValidation = { type: "list", allowBlank: true, formulae: ['"Igual,Similar,Sin referencia"'] };
  }

  const rr = r + 1;
  const pct = (i: number) => (typeof mRes[i].valores[4] === "number" ? (mRes[i].valores[4] as number) : 0);
  const admin = cd * pct(1), imp = cd * pct(2), util = cd * pct(3), iva = util * pct(4), obra = cd + admin + imp + util + iva, dis = obra * pct(7);
  const res: Array<[string | null, number | null]> = [
    [rango, cd], [`F${rr}*E${rr + 1}`, admin], [`F${rr}*E${rr + 2}`, imp], [`F${rr}*E${rr + 3}`, util], [`F${rr + 3}*E${rr + 4}`, iva],
    [`SUM(F${rr}:F${rr + 4})`, obra], [null, null], [`F${rr + 5}*E${rr + 7}`, dis], [`F${rr + 5}+F${rr + 6}+F${rr + 7}`, obra + dis],
  ];
  mRes.forEach((m, i) => {
    e.aplicar(rr + i, m);
    const [f, v] = res[i];
    if (f) e.poner(rr + i, "F", v, f);
  });
  const fin = rr + mRes.length;
  e.aplicar(fin + 1, mPie[0]); e.aplicar(fin + 2, mPie[1]); e.aplicar(fin + 4, mPie[2]);
  hoja.pageSetup.printArea = `A1:AC${fin + 4}`;
  return libro;
}

async function apu(datos: DatosExportarFormato) {
  const libro = await abrir("PPTO_capitulos_APU_plantilla.xlsx");
  quitarHoja(libro, "PRESUPUESTO");
  const hoja = libro.getWorksheet("APU")!;
  const e = editor(hoja, 8);
  const M = new Map<number, Molde>();
  for (let r = 8; r <= 58; r++) M.set(r, e.molde(r));
  e.limpiarDesde(8);
  if (datos.proyecto?.entidad) hoja.getCell("B1").value = datos.proyecto.entidad.toUpperCase();
  if (datos.proyecto) hoja.getCell("B5").value = datos.proyecto.nombre.toUpperCase();

  const items: Array<{ clave: string; filas: Valores[] }> = [];
  for (const f of datos.filas) {
    const clave = (f["Ítem"] ?? "").trim() || "Sin ítem";
    let it = items.find((i) => i.clave === clave);
    if (!it) { it = { clave, filas: [] }; items.push(it); }
    it.filas.push(f);
  }
  items.sort((a, b) => compararCodigos(a.clave, b.clave));

  let r = 8;
  const copiar = (modelo: number, textos = true) => { e.aplicar(r, M.get(modelo)!, textos); return r++; };
  const parcial = (f: Valores) => numero(f["Valor parcial"]) ?? 0;

  items.forEach((item, k) => {
    const cab = item.filas[0];
    const de = (g: string) => item.filas.filter((f) => grupoApu(f) === g);
    const herramienta = de("Equipo").filter((f) => /herramienta\s+menor/i.test(f["Descripción del insumo"] ?? ""));
    const equipos = de("Equipo").filter((f) => !herramienta.includes(f));
    const mat = de("Materiales"), tr = de("Transporte"), mo = de("Mano de obra"), ind = de("Costos indirectos");

    const f8 = copiar(8); e.poner(f8, 8, `HOJA ${k + 1} DE ${items.length}`);
    copiar(9); copiar(10);
    const f11 = copiar(11, false);
    e.poner(f11, 2, `ITEM : ${[cab["Ítem"], cab["Descripción del ítem"]].filter(Boolean).join(" ")}`);
    e.poner(f11, 7, `UNIDAD : ${cab["Unidad del ítem"] ?? ""}`);
    copiar(12); copiar(13); copiar(14); copiar(15);

    const totalMO = mo.reduce((s, f) => s + parcial(f), 0);
    const filasEq: number[] = [], filasMat: number[] = [], filasTr: number[] = [], filasMO: number[] = [];
    const filasHerr: Array<[number, number]> = [];
    for (const f of herramienta) {
      const fila = copiar(16, false);
      const p = porcentajeHerramienta(f) / 100;
      e.poner(fila, 2, f["Descripción del insumo"] || "Herramienta menor (% de mano de obra)"); e.poner(fila, 7, p);
      filasEq.push(fila); filasHerr.push([fila, p]);
    }
    for (const f of equipos.length || herramienta.length ? equipos : [null]) {
      const fila = copiar(17, false);
      filasEq.push(fila);
      if (!f) continue;
      e.poner(fila, 2, f["Descripción del insumo"]); e.poner(fila, 5, f["Tipo o unidad"]);
      e.poner(fila, 6, numero(f["Tarifa o precio unitario"])); e.poner(fila, 7, numero(f["Rendimiento"]));
      e.poner(fila, 8, parcial(f), `IF(OR(F${fila}="",G${fila}="",G${fila}=0),"",F${fila}/G${fila})`);
    }
    const tEq = copiar(19);
    copiar(20); copiar(21); copiar(22);
    for (const f of mat.length ? mat : [null]) {
      const fila = copiar(23, false);
      filasMat.push(fila);
      if (!f) continue;
      e.poner(fila, 2, f["Descripción del insumo"]); e.poner(fila, 5, numero(f["Cantidad"]));
      e.poner(fila, 6, f["Tipo o unidad"]); e.poner(fila, 7, numero(f["Tarifa o precio unitario"]));
      e.poner(fila, 8, parcial(f), `IF(OR(E${fila}="",G${fila}=""),"",E${fila}*G${fila})`);
    }
    const tMat = copiar(30);
    copiar(31); copiar(32); copiar(33);
    for (const f of tr.length ? tr : [null]) {
      const fila = copiar(34, false);
      if (!M.get(34)!.merges.length) hoja.mergeCells(fila, 2, fila, 4);
      filasTr.push(fila);
      if (!f) continue;
      e.poner(fila, 2, f["Descripción del insumo"]); e.poner(fila, 5, numero(f["Cantidad"]));
      e.poner(fila, 6, numero(f["Distancia (transporte)"])); e.poner(fila, 7, numero(f["Tarifa o precio unitario"]));
      e.poner(fila, 8, parcial(f), `IF(OR(E${fila}="",F${fila}="",G${fila}=""),"",E${fila}*F${fila}*G${fila})`);
    }
    const tTr = copiar(37);
    copiar(38); copiar(39); copiar(40);
    for (const f of mo.length ? mo : [null]) {
      const fila = copiar(41, false);
      filasMO.push(fila);
      if (!f) continue;
      e.poner(fila, 2, f["Descripción del insumo"]);
      e.poner(fila, 4, numero(f["Jornal (mano de obra)"]) ?? numero(f["Tarifa o precio unitario"]));
      e.poner(fila, 5, numero(f["Factor de prestaciones"])); e.poner(fila, 6, numero(f["Cantidad"])); e.poner(fila, 7, numero(f["Rendimiento"]));
      e.poner(fila, 8, parcial(f), `IF(OR(D${fila}="",G${fila}="",G${fila}=0),"",D${fila}*IF(E${fila}="",1,E${fila})*IF(F${fila}="",1,F${fila})/G${fila})`);
    }
    const tMO = copiar(44);
    for (const [fila, p] of filasHerr) e.poner(fila, 8, totalMO * p, `H${tMO}*G${fila}`);
    const suma = (l: Valores[]) => l.reduce((s, f) => s + parcial(f), 0);
    const vEq = suma(equipos) + filasHerr.reduce((s, [, p]) => s + totalMO * p, 0);
    const totales: Array<[number, number[], number]> = [[tEq, filasEq, vEq], [tMat, filasMat, suma(mat)], [tTr, filasTr, suma(tr)], [tMO, filasMO, totalMO]];
    for (const [fila, filas, v] of totales) e.poner(fila, 8, v, `SUM(H${filas[0]}:H${filas[filas.length - 1]})`);
    copiar(45);
    const directo = vEq + suma(mat) + suma(tr) + totalMO;
    const fDir = copiar(46);
    e.poner(fDir, 8, directo, `H${tMO}+H${tTr}+H${tMat}+H${tEq}`);
    copiar(47); copiar(48); copiar(49);
    const aiu: Array<[string, number]> = ind.length
      ? ind.map((f) => [f["Descripción del insumo"] || "Indirecto", (numero(f["Porcentaje (costos indirectos)"]) ?? 0) / 100])
      : [["ADMINISTRACION", 0.25], ["IMPREVISTOS", 0.02], ["UTILIDADES", 0.05]];
    const filasAiu: number[] = [];
    aiu.forEach(([nombre, p], i) => {
      const fila = copiar(50 + Math.min(i, 2), false);
      e.poner(fila, 2, nombre.toUpperCase()); e.poner(fila, 5, p);
      e.poner(fila, 7, directo * p, `H${fDir}*E${fila}`);
      filasAiu.push(fila);
    });
    const indirectos = aiu.reduce((s, [, p]) => s + directo * p, 0);
    const fSum = copiar(53);
    e.poner(fSum, 7, indirectos, `SUM(G${filasAiu[0]}:H${filasAiu[filasAiu.length - 1]})`);
    const fInd = copiar(54);
    e.poner(fInd, 8, Math.round(indirectos), `ROUND(G${fSum},0)`);
    copiar(55);
    const f56 = copiar(56);
    e.poner(f56, 8, Math.round(indirectos) + directo, `+H${fInd}+H${fDir}`);
    const f57 = copiar(57);
    e.poner(f57, 8, Math.round(Math.round(indirectos) + directo), `ROUND(H${f56},0)`);
    copiar(58);
    if (k < items.length - 1) hoja.getRow(r).addPageBreak();
    r += 2;
  });
  if (!items.length) hoja.getCell("B8").value = "El formato no tiene insumos diligenciados.";
  hoja.pageSetup.printArea = `A1:H${Math.max(r, 9)}`;
  return libro;
}

async function simple(datos: DatosExportarFormato) {
  const libro = new ExcelJS.Workbook();
  const hoja = libro.addWorksheet("Registros", { views: [{ state: "frozen", ySplit: 4 }] });
  hoja.getCell("A1").value = datos.formato.nombre;
  hoja.getCell("A1").font = { bold: true, size: 13 };
  hoja.getCell("A2").value = datos.proyecto?.nombre ?? "";
  hoja.getCell("A2").font = { italic: true, color: { argb: "FF666666" } };
  const borde: Partial<ExcelJS.Borders> = Object.fromEntries(["top", "left", "bottom", "right"].map((k) => [k, { style: "thin", color: { argb: "FFD9D9D9" } }]));
  const cab = hoja.getRow(4);
  datos.formato.campos.forEach((c, i) => {
    const celda = cab.getCell(i + 1);
    celda.value = c;
    celda.font = { bold: true, color: { argb: "FFFFFFFF" } };
    celda.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFC2410C" } };
    celda.alignment = { wrapText: true, vertical: "middle" };
    celda.border = borde;
    hoja.getColumn(i + 1).width = Math.min(45, Math.max(12, c.length + 2));
  });
  datos.filas.forEach((f, k) => {
    const fila = hoja.getRow(5 + k);
    datos.formato.campos.forEach((c, i) => {
      const n = numero(f[c]);
      const celda = fila.getCell(i + 1);
      celda.value = n !== null && /^[\s$\d.,%-]+$/.test(f[c] ?? "") ? n : f[c] ?? "";
      celda.border = borde;
      celda.alignment = { vertical: "top", wrapText: true };
    });
  });
  hoja.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: datos.formato.campos.length } };
  return libro;
}

export async function exportarFormatoExcel(datos: DatosExportarFormato): Promise<Buffer> {
  const libro =
    datos.formato.id === "formato-referencia-ppto-capitulos" ? await capitulos(datos)
      : datos.formato.id === "formato-referencia-ppto-contraste" ? await contraste(datos)
        : datos.formato.id === "formato-referencia-apu" ? await apu(datos)
          : await simple(datos);
  libro.calcProperties = { fullCalcOnLoad: true };
  return Buffer.from(await libro.xlsx.writeBuffer());
}

