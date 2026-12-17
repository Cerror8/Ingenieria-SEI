import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import XLSX from "xlsx-js-style";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDir, "..", "..");
const requireBackend = createRequire(path.join(projectRoot, "backend", "package.json"));
const dotenv = requireBackend("dotenv");
const { Pool } = requireBackend("pg");
dotenv.config({ path: path.join(projectRoot, "backend", ".env"), quiet: true });

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("Falta la configuración local de base de datos.");
const url = new URL(databaseUrl);
const pool = new Pool({
  connectionString: databaseUrl,
  ...(process.env.PGSSL === "true" || ["require", "verify-ca", "verify-full"].includes(url.searchParams.get("sslmode"))
    ? { ssl: { rejectUnauthorized: false } }
    : {}),
});

const root = process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? "D:/Ingenieria SEI/Comienzo ING";
const apuFolder = fs.readdirSync(root, { withFileTypes: true }).find((entry) => entry.isDirectory() && entry.name.startsWith("APU_"));
if (!apuFolder) throw new Error("No se encontró la carpeta regional de APU.");
const apuRoot = path.join(root, apuFolder.name);
const regions = [
  ["5201", "Centro"],
  ["5202", "Centro Occidente"],
  ["5203", "Costa"],
  ["5204", "Norte"],
  ["5205", "Sur"],
];
const publicacion = "2026-I";
const texto = (valor) => {
  if (valor == null) return "";
  if (typeof valor === "object" && Array.isArray(valor.richText)) return valor.richText.map((parte) => parte.text).join("");
  if (typeof valor === "object" && "text" in valor) return String(valor.text);
  return String(valor).trim();
};
const numero = (sheet, ref) => {
  const valor = sheet?.[ref]?.v;
  const result = typeof valor === "number" ? valor : Number(texto(valor).replace(",", "."));
  return Number.isFinite(result) ? result : 0;
};
const celda = (sheet, ref) => texto(sheet?.[ref]?.v);
const canon = (codigo) => String(codigo).replaceAll(".", ",");

function catalogoRecursos(workbook, sheetName, codeCol, unitCol, descCol, categoryCol, priceCol) {
  const sheet = workbook.Sheets[sheetName];
  const result = new Map();
  if (!sheet) return result;
  const range = XLSX.utils.decode_range(sheet["!ref"] ?? "A1:A1");
  for (let r = range.s.r + 1; r <= range.e.r; r++) {
    const codigo = celda(sheet, `${codeCol}${r + 1}`);
    if (!codigo) continue;
    result.set(codigo, {
      unidad: celda(sheet, `${unitCol}${r + 1}`),
      descripcion: celda(sheet, `${descCol}${r + 1}`),
      categoria: categoryCol ? celda(sheet, `${categoryCol}${r + 1}`) : "",
      precio: numero(sheet, `${priceCol}${r + 1}`),
    });
  }
  return result;
}

function recursosDeItem(sheet, catalogs) {
  const recursos = [];
  const agregar = (tipo, first, last, cantidadRef, precioRef, inverted = false, source = null) => {
    for (let row = first; row <= last; row++) {
      const codigo = celda(sheet, `B${row}`);
      const descripcion = celda(sheet, `C${row}`);
      if (!codigo || !descripcion || /^SUBTOTAL/i.test(codigo)) continue;
      const catalogo = source?.get(codigo);
      let rendimiento = numero(sheet, cantidadRef(row));
      const valorUnitario = numero(sheet, precioRef(row));
      if (inverted) rendimiento = rendimiento > 0 ? 1 / rendimiento : 0;
      if (codigo === "HERMENINV") rendimiento = numero(sheet, `L${row}`);
      if (!(rendimiento > 0) || !(valorUnitario >= 0)) continue;
      recursos.push({
        tipo,
        codigo,
        descripcion,
        unidad: tipo === "Material" ? celda(sheet, `J${row}`) || catalogo?.unidad || ""
          : tipo === "Mano de obra" ? "jornada"
            : catalogo?.unidad || "",
        rendimiento: Math.min(rendimiento, 1_000_000),
        valorUnitario: Math.round(valorUnitario),
        categoria: codigo === "HERMENINV" ? "Herramienta menor" : catalogo?.categoria ?? "",
        aporteCalculado: Math.round(rendimiento * valorUnitario),
      });
    }
  };
  agregar("Equipo", 38, 52, (r) => `L${r}`, (r) => `K${r}`, false, catalogs.equipo);
  agregar("Material", 58, 73, (r) => `K${r}`, (r) => `L${r}`, false, catalogs.material);
  agregar("Transporte", 79, 83, (r) => `L${r}`, (r) => `M${r}`, false, catalogs.transporte);
  agregar("Mano de obra", 89, 98, (r) => `L${r}`, (r) => `K${r}`, true, catalogs.manoObra);
  return recursos;
}

function prepararLibro(file, region) {
  const workbook = XLSX.readFile(file, { cellFormula: true });
  const hojaApus = workbook.SheetNames.find((name) => name.startsWith("APU") && name !== "APU BASE");
  if (!hojaApus) throw new Error(`El libro ${path.basename(file)} no contiene la hoja índice APU.`);
  const tabla = workbook.Sheets[hojaApus];
  const catalogs = {
    equipo: catalogoRecursos(workbook, "EQUIPO", "C", "D", "E", "F", "G"),
    material: catalogoRecursos(workbook, "MATERIALES", "C", "D", "E", "G", "F"),
    transporte: catalogoRecursos(workbook, "TRANSPORTE", "C", "D", "E", null, "F"),
    manoObra: catalogoRecursos(workbook, "MANO DE OBRA", "C", "D", "D", null, "E"),
  };
  const range = XLSX.utils.decode_range(tabla["!ref"]);
  const apus = [];
  for (let r = range.s.r + 3; r <= range.e.r; r++) {
    const codigo = celda(tabla, `C${r + 1}`);
    if (!codigo) continue;
    const nombre = celda(tabla, `E${r + 1}`);
    const unidad = celda(tabla, `D${r + 1}`);
    let hoja = workbook.Sheets[codigo] ?? workbook.Sheets[canon(codigo)];
    const codeBase = celda(workbook.Sheets["APU BASE"], "B33");
    if (!hoja && canon(codeBase) === canon(codigo)) hoja = workbook.Sheets["APU BASE"];
    const costoDirecto = Math.round(numero(hoja, "N101"));
    const items = hoja ? recursosDeItem(hoja, catalogs) : [];
    apus.push({
      region,
      codigo,
      descripcion: nombre,
      unidad,
      valorUnitario: costoDirecto,
      publicacion,
      archivoFuente: path.basename(file),
      hojaFuente: hoja ? (hoja === workbook.Sheets["APU BASE"] ? "APU BASE" : (canon(codigo) in workbook.Sheets ? canon(codigo) : codigo)) : "",
      recursos: items,
      sumaRecursos: items.reduce((sum, item) => sum + item.aporteCalculado, 0),
    });
  }
  return { apus, hojasIndice: apus.length };
}

async function guardarRegion(region, apus) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const batchSize = 500;
    for (let inicio = 0; inicio < apus.length; inicio += batchSize) {
      const lote = apus.slice(inicio, inicio + batchSize);
      const values = [];
      const params = [];
      for (const apu of lote) {
        const n = params.length;
        params.push(apu.region, apu.codigo, apu.descripcion.slice(0, 4000), apu.unidad.slice(0, 40), apu.valorUnitario, apu.publicacion, apu.archivoFuente, apu.hojaFuente);
        values.push(`($${n+1},$${n+2},$${n+3},$${n+4},$${n+5},$${n+6},$${n+7},$${n+8})`);
      }
      const upsert = await db.query(
        `INSERT INTO catalogo_apu (region,codigo,descripcion,unidad,valor_unitario,publicacion,archivo_fuente,hoja_fuente)
         VALUES ${values.join(",")}
         ON CONFLICT (region,codigo,publicacion) DO UPDATE SET descripcion=EXCLUDED.descripcion,
           unidad=EXCLUDED.unidad,valor_unitario=EXCLUDED.valor_unitario,archivo_fuente=EXCLUDED.archivo_fuente,
           hoja_fuente=EXCLUDED.hoja_fuente,actualizado_en=now()
         RETURNING id,codigo`,
        params,
      );
      const idPorCodigo = new Map(upsert.rows.map((row) => [row.codigo, row.id]));
      const ids = [...idPorCodigo.values()];
      await db.query("DELETE FROM catalogo_apu_recursos WHERE apu_id = ANY($1::uuid[])", [ids]);
      const recursos = lote.flatMap((apu) => apu.recursos.map((recurso, index) => ({ ...recurso, apuId: idPorCodigo.get(apu.codigo), posicion: index + 1 })));
      for (let r = 0; r < recursos.length; r += 4000) {
        const fragmento = recursos.slice(r, r + 4000);
        const resourceParams = [];
        const tuples = [];
        for (const recurso of fragmento) {
          const n = resourceParams.length;
          resourceParams.push(recurso.apuId, recurso.tipo, recurso.codigo.slice(0, 100), recurso.descripcion.slice(0, 1500), recurso.unidad.slice(0, 40), recurso.rendimiento, recurso.valorUnitario, recurso.categoria.slice(0, 160), recurso.posicion);
          tuples.push(`($${n+1},$${n+2},$${n+3},$${n+4},$${n+5},$${n+6},$${n+7},$${n+8},$${n+9})`);
        }
        await db.query(
          `INSERT INTO catalogo_apu_recursos (apu_id,tipo,codigo,descripcion,unidad,rendimiento,valor_unitario,categoria,posicion) VALUES ${tuples.join(",")}`,
          resourceParams,
        );
      }
    }
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

try {
  const dryRun = process.argv.includes("--dry-run");
  const resumen = [];
  for (const [codigoRegion, region] of regions) {
    const fileName = fs.readdirSync(apuRoot).find((name) => name.startsWith(`APU_${codigoRegion}_`) && name.toLowerCase().endsWith(".xlsx"));
    if (!fileName) throw new Error(`Falta el archivo APU de región ${region} (${codigoRegion}).`);
    const file = path.join(apuRoot, fileName);
    const { apus } = prepararLibro(file, region);
    const conDesglose = apus.filter((apu) => apu.recursos.length > 0 && apu.valorUnitario > 0);
    const pendientes = apus.filter((apu) => !apu.valorUnitario || !apu.recursos.length);
    const diferencias = conDesglose.filter((apu) => Math.abs(apu.valorUnitario - apu.sumaRecursos) > 100);
    if (!dryRun) await guardarRegion(region, apus);
    resumen.push({ region, apus: apus.length, recursos: apus.reduce((total, apu) => total + apu.recursos.length, 0), conDesglose: conDesglose.length, pendientes: pendientes.length, diferenciasMayoresA100Pesos: diferencias.length });
    console.log(`${dryRun ? "Vista previa" : "Importado"}: ${region} · ${apus.length} APUs · ${resumen.at(-1).recursos} recursos · ${pendientes.length} pendientes · ${diferencias.length} diferencias para revisar`);
    if (global.gc) global.gc();
  }
  console.log(JSON.stringify({ modo: dryRun ? "vista previa" : "importación", resumen }, null, 2));
} finally {
  await pool.end();
}
