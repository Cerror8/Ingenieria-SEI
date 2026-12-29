import * as XLSX from "xlsx-js-style";
import * as pdfjs from "pdfjs-dist";
import { convertToHtml } from "mammoth/mammoth.browser";

/** Lectura de PDF y Word como libros de SheetJS (filas y celdas), compartida por Formatos. */
pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();

export async function leerPdf(buffer: ArrayBuffer): Promise<XLSX.WorkBook> {
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise;
  const filas: string[][] = [];
  for (let numero = 1; numero <= pdf.numPages; numero += 1) {
    const pagina = await pdf.getPage(numero);
    const contenido = await pagina.getTextContent();
    const renglones = new Map<number, Array<{ x: number; texto: string }>>();
    for (const item of contenido.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const y = Math.round(item.transform[5] / 3) * 3;
      const grupo = renglones.get(y) ?? [];
      grupo.push({ x: item.transform[4], texto: item.str.trim() });
      renglones.set(y, grupo);
    }
    for (const [, partes] of [...renglones].sort(([a], [b]) => b - a)) {
      const texto = partes.sort((a, b) => a.x - b.x).map((parte) => parte.texto).join("   ");
      const celdas = texto.split(/\s{2,}|\t/).map((celda) => celda.trim()).filter(Boolean);
      if (celdas.length) filas.push(celdas);
    }
    if (numero < pdf.numPages) filas.push([]);
  }
  const hoja = XLSX.utils.aoa_to_sheet(filas);
  return { SheetNames: ["PDF"], Sheets: { PDF: hoja } };
}

export async function leerDocx(buffer: ArrayBuffer): Promise<XLSX.WorkBook> {
  const { value } = await convertToHtml({ arrayBuffer: buffer });
  const documento = new DOMParser().parseFromString(value, "text/html");
  const hojas: XLSX.WorkBook["Sheets"] = {};
  const nombres: string[] = [];
  [...documento.querySelectorAll("table")].forEach((tabla, indice) => {
    const filas = [...tabla.querySelectorAll("tr")].map((fila) =>
      [...fila.querySelectorAll("th,td")].map((celda) => (celda.textContent ?? "").replace(/\s+/g, " ").trim()),
    );
    if (!filas.some((fila) => fila.some(Boolean))) return;
    const nombre = `Tabla ${indice + 1}`;
    nombres.push(nombre);
    hojas[nombre] = XLSX.utils.aoa_to_sheet(filas);
  });
  if (!nombres.length) {
    const filas = (documento.body.textContent ?? "").split(/\r?\n/).map((fila) => fila.split(/\t|\s{2,}/).map((celda) => celda.trim()).filter(Boolean)).filter((fila) => fila.length);
    if (filas.length) {
      nombres.push("Texto");
      hojas.Texto = XLSX.utils.aoa_to_sheet(filas);
    }
  }
  return { SheetNames: nombres, Sheets: hojas };
}


/** Texto plano de un archivo (Excel, CSV, PDF, Word o texto) para que la IA lo pase a un formato. */
export async function textoDeArchivo(archivo: File, maxCaracteres = 55_000): Promise<string> {
  const nombre = archivo.name.toLowerCase();
  if (/\.(txt|md)$/.test(nombre)) return (await archivo.text()).slice(0, maxCaracteres);
  const buffer = await archivo.arrayBuffer();
  const libro = nombre.endsWith(".pdf")
    ? await leerPdf(buffer)
    : nombre.endsWith(".docx")
      ? await leerDocx(buffer)
      : XLSX.read(buffer, { type: "array" });
  const partes: string[] = [];
  let total = 0;
  for (const hoja of libro.SheetNames) {
    const filas = XLSX.utils.sheet_to_json<unknown[]>(libro.Sheets[hoja], { header: 1, raw: true, defval: null, blankrows: false });
    partes.push(`### Hoja: ${hoja}`);
    for (const [indice, fila] of filas.entries()) {
      const celdas = fila
        .map((v) => (typeof v === "number" ? String(Math.round(v * 10000) / 10000) : v === null || v === undefined ? "" : String(v).replace(/\s+/g, " ").trim()))
        .filter(Boolean);
      if (!celdas.length) continue;
      const linea = `F${indice + 1}: ${celdas.join(" | ")}`;
      if (total + linea.length > maxCaracteres) return partes.join("\n");
      partes.push(linea);
      total += linea.length + 1;
    }
  }
  return partes.join("\n");
}
