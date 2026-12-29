import type { NuevoApuCatalogo, RecursoApuApi } from "../../api/client";

type Xlsx = typeof import("xlsx-js-style");

/** En el navegador el módulo llega directo; en Node (pruebas) llega como "default". */
const cargarXlsx = async (): Promise<Xlsx> => {
  const modulo = (await import("xlsx-js-style")) as Xlsx & { default?: Xlsx };
  return modulo.default ?? modulo;
};
type Libro = import("xlsx-js-style").WorkBook;
type Hoja = import("xlsx-js-style").WorkSheet;

/** El libro no tiene un formato conocido: la interfaz puede ofrecer leerlo con la IA. */
export class FormatoApuNoReconocido extends Error {
  constructor(public archivo: string) {
    super("No encontré APU en un formato conocido (índice INVIAS, bloques ITEM/EQUIPO/MATERIALES o tabla con código, descripción, unidad y precio).");
  }
}

const texto = (hoja: Hoja, celda: string) => {
  const valor = hoja[celda]?.v;
  if (valor == null) return "";
  if (typeof valor === "object" && "richText" in valor && Array.isArray(valor.richText)) {
    return valor.richText.map((parte: { text?: string }) => parte.text ?? "").join("").trim();
  }
  return String(valor).trim();
};

const numero = (hoja: Hoja, celda: string) => {
  const valor = hoja[celda]?.v;
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : 0;
  const normalizado = String(valor ?? "").replace(/\s/g, "").replace(/\.(?=\d{3}(?:\D|$))/g, "").replace(",", ".");
  const parseado = Number(normalizado);
  return Number.isFinite(parseado) ? parseado : 0;
};

const plano = (valor: string) => valor.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const codigoHoja = (codigo: string) => codigo.replace(/\./g, ",");

function buscarHojaApu(libro: Libro, codigo: string, hojaBase: Hoja | undefined) {
  const exacta = libro.Sheets[codigo] ?? libro.Sheets[codigoHoja(codigo)];
  if (exacta) return exacta;
  const codigoBase = hojaBase ? texto(hojaBase, "B33") : "";
  return codigoBase && codigoHoja(codigoBase) === codigoHoja(codigo) ? hojaBase : undefined;
}

function recursosDetallados(hoja: Hoja): NuevoApuCatalogo["recursos"] {
  const recursos: NuevoApuCatalogo["recursos"] = [];
  const agregar = (
    tipo: RecursoApuApi["tipo"],
    desde: number,
    hasta: number,
    refConsumo: (fila: number) => string,
    refPrecio: (fila: number) => string,
    inversion = false,
  ) => {
    for (let fila = desde; fila <= hasta; fila++) {
      const codigo = texto(hoja, `B${fila}`);
      const descripcion = texto(hoja, `C${fila}`);
      if (!codigo || !descripcion || /^subtotal/i.test(codigo)) continue;
      let rendimiento = numero(hoja, refConsumo(fila));
      if (inversion) rendimiento = rendimiento > 0 ? 1 / rendimiento : 0;
      const valorUnitario = Math.round(numero(hoja, refPrecio(fila)));
      if (!(rendimiento > 0) || !(valorUnitario > 0)) continue;
      recursos.push({
        tipo,
        codigo,
        descripcion,
        unidad: tipo === "Material" ? texto(hoja, `J${fila}`) : tipo === "Mano de obra" ? "jornada" : "",
        rendimiento,
        valorUnitario,
        categoria: codigo === "HERMENINV" ? "Herramienta menor" : "",
      });
    }
  };
  agregar("Equipo", 38, 52, (fila) => `L${fila}`, (fila) => `K${fila}`);
  agregar("Material", 58, 73, (fila) => `K${fila}`, (fila) => `L${fila}`);
  agregar("Transporte", 79, 83, (fila) => `L${fila}`, (fila) => `M${fila}`);
  agregar("Mano de obra", 89, 98, (fila) => `L${fila}`, (fila) => `K${fila}`, true);
  return recursos;
}

function desdeIndiceRegional(libro: Libro): NuevoApuCatalogo[] {
  const hojaIndice = libro.SheetNames.find((nombre) => nombre.startsWith("APU") && nombre !== "APU BASE");
  if (!hojaIndice) return [];
  const indice = libro.Sheets[hojaIndice];
  const base = libro.Sheets["APU BASE"];
  const apus: NuevoApuCatalogo[] = [];
  for (let fila = 4; fila <= 1000; fila++) {
    const codigo = texto(indice, `C${fila}`);
    if (!codigo) continue;
    const detalle = buscarHojaApu(libro, codigo, base);
    apus.push({
      codigo,
      descripcion: texto(indice, `E${fila}`),
      unidad: texto(indice, `D${fila}`),
      valorUnitario: Math.round(numero(detalle ?? indice, detalle ? "N101" : `F${fila}`)),
      hojaFuente: detalle ? (detalle === base ? "APU BASE" : codigoHoja(codigo)) : hojaIndice,
      recursos: detalle ? recursosDetallados(detalle) : [],
    });
  }
  return apus.filter((apu) => apu.codigo && apu.descripcion);
}

function desdeTablaGenerica(libro: Libro, XLSX: Xlsx): NuevoApuCatalogo[] {
  const salida: NuevoApuCatalogo[] = [];
  const aliases = {
    codigo: ["codigo", "item", "numero item", "codigo apu"],
    descripcion: ["descripcion", "actividad", "nombre del apu", "concepto"],
    unidad: ["unidad", "und", "u medida"],
    precio: ["valor unitario", "precio unitario", "costo directo", "valor apu", "precio apu"],
  };
  for (const nombreHoja of libro.SheetNames) {
    if (!plano(nombreHoja).includes("apu")) continue;
    const hoja = libro.Sheets[nombreHoja];
    const rango = XLSX.utils.decode_range(hoja["!ref"] ?? "A1:A1");
    for (let r = rango.s.r; r <= Math.min(rango.e.r, rango.s.r + 24); r++) {
      const cabeceras = new Map<string, number>();
      for (let c = rango.s.c; c <= rango.e.c; c++) {
        const etiqueta = plano(texto(hoja, XLSX.utils.encode_cell({ r, c })));
        for (const [campo, candidatos] of Object.entries(aliases)) {
          if (!cabeceras.has(campo) && candidatos.some((candidato) => etiqueta === candidato || etiqueta.includes(candidato))) cabeceras.set(campo, c);
        }
      }
      if (!["codigo", "descripcion", "unidad", "precio"].every((campo) => cabeceras.has(campo))) continue;
      for (let fila = r + 1; fila <= rango.e.r; fila++) {
        const valor = (campo: string) => {
          const columna = cabeceras.get(campo);
          return columna === undefined ? "" : texto(hoja, XLSX.utils.encode_cell({ r: fila, c: columna }));
        };
        const codigo = valor("codigo");
        const descripcion = valor("descripcion");
        const unitPriceCell = cabeceras.get("precio");
        const valorUnitario = unitPriceCell === undefined ? 0 : Math.round(numero(hoja, XLSX.utils.encode_cell({ r: fila, c: unitPriceCell })));
        if (!codigo || !descripcion || !valorUnitario) continue;
        salida.push({ codigo, descripcion, unidad: valor("unidad"), valorUnitario, hojaFuente: nombreHoja, recursos: [] });
      }
      if (salida.length) break;
    }
  }
  return salida;
}


type Fila = unknown[];
type GrupoApu = RecursoApuApi["tipo"];

const celdaTexto = (valor: unknown) => (valor == null ? "" : String(valor).replace(/\s+/g, " ").trim());
const celdaNumero = (valor: unknown) => {
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : 0;
  const limpio = celdaTexto(valor).replace(/\$/g, "").replace(/\.(?=\d{3}(?:\D|$))/g, "").replace(",", ".");
  const numeroLeido = Number(limpio);
  return Number.isFinite(numeroLeido) ? numeroLeido : 0;
};

const SECCIONES: Record<string, GrupoApu> = {
  "equipo": "Equipo", "equipos": "Equipo", "herramienta y equipo": "Equipo",
  "materiales": "Material", "transporte": "Transporte", "transportes": "Transporte",
  "mano de obra": "Mano de obra",
};

/**
 * Formato "anexo APU" por bloques (p. ej. PPTO Alcantarillado pluvial CRR 8): cada ítem empieza con
 * "ITEM : …", trae "UNIDAD :" y las secciones EQUIPO, MATERIALES, TRANSPORTE y MANO DE OBRA con su
 * propia fila de encabezados. Las columnas se ubican por encabezado, así que sirve si empiezan en A o en B.
 * Valor unitario = TOTAL COSTOS DIRECTOS (la administración se aplica después en el presupuesto de obra).
 */
function desdeBloquesApu(libro: Libro, XLSX: Xlsx): NuevoApuCatalogo[] {
  const salida: NuevoApuCatalogo[] = [];
  libro.SheetNames.forEach((nombreHoja, indiceHoja) => {
    const hoja = libro.Sheets[nombreHoja];
    if (!hoja?.["!ref"]) return;
    // Las celdas con error de fórmula no son cifras: se vacían antes de leer.
    for (const [direccion, celda] of Object.entries(hoja)) {
      if (!direccion.startsWith("!") && (celda as { t?: string }).t === "e") delete hoja[direccion];
    }
    const filas = XLSX.utils.sheet_to_json<Fila>(hoja, { header: 1, raw: true, defval: null, blankrows: true });
    const prefijo = /^\s*(\d+)/.exec(nombreHoja)?.[1] ?? plano(nombreHoja).slice(0, 3).toUpperCase() ?? String(indiceHoja + 1);
    let consecutivo = 0;
    let actual: NuevoApuCatalogo | null = null;
    let grupo: GrupoApu | null = null;
    let columnas: { desc: number; precio: number; parcial: number; unidad: number; jornal: number; prestaciones: number; tipo: number } | null = null;
    let leyendoDescripcion = false;

    const cerrar = () => {
      if (actual && actual.descripcion) {
        if (!(actual.valorUnitario > 0)) {
          actual.valorUnitario = Math.round(actual.recursos.reduce((suma, r) => suma + r.rendimiento * r.valorUnitario, 0));
        }
        salida.push(actual);
      }
      actual = null; grupo = null; columnas = null; leyendoDescripcion = false;
    };

    for (const fila of filas) {
      const textos = fila.map(celdaTexto);
      const unidos = plano(textos.filter(Boolean).join(" "));
      if (!unidos) continue;
      const inicioItem = textos.findIndex((t) => /^item\s*:/i.test(t));
      // Algunos libros traen filas de insumo cuyo texto empieza por "ITEM :" (llevan cantidad y precio):
      // dentro de una sección abierta se leen como insumo, no como un APU nuevo.
      const cifrasEnFila = fila.filter((valor) => typeof valor === "number" && valor !== 0).length;
      if (inicioItem >= 0 && grupo && columnas && cifrasEnFila >= 2) {
        textos[inicioItem] = textos[inicioItem].replace(/^item\s*:\s*/i, "");
        fila[inicioItem] = textos[inicioItem];
      } else if (inicioItem >= 0) {
        cerrar();
        consecutivo += 1;
        const resto = textos[inicioItem].replace(/^item\s*:\s*/i, "");
        const codigoPropio = /^(\d+(?:[.,]\d+)+)\s+(.*)$/.exec(resto);
        const iUnidad = textos.findIndex((t) => /^unidad\s*:?$/i.test(t));
        const unidad = iUnidad >= 0 ? textos.slice(iUnidad + 1).find(Boolean) ?? "" : "";
        actual = {
          codigo: codigoPropio ? codigoPropio[1].replace(/,/g, ".") : `${prefijo}.${consecutivo}`,
          descripcion: (codigoPropio ? codigoPropio[2] : resto).trim(),
          unidad: unidad.slice(0, 40),
          valorUnitario: 0,
          hojaFuente: nombreHoja,
          recursos: [],
        };
        leyendoDescripcion = true;
        continue;
      }
      if (!actual) continue;
      const apu: NuevoApuCatalogo = actual;

      const seccion = textos.length ? SECCIONES[plano(textos.find(Boolean) ?? "")] : undefined;
      if (seccion && textos.filter(Boolean).length === 1) {
        grupo = seccion; columnas = null; leyendoDescripcion = false;
        continue;
      }
      if (/total costos directos/.test(unidos)) {
        const valor = columnas ? celdaNumero(fila[columnas.parcial]) : 0;
        const respaldo = [...fila].reverse().map(celdaNumero).find((n) => n > 0) ?? 0;
        apu.valorUnitario = Math.round(valor > 0 ? valor : respaldo);
        grupo = null; columnas = null;
        continue;
      }
      if (/precio unitario total|costos indirectos/.test(unidos)) { grupo = null; columnas = null; continue; }
      if (leyendoDescripcion) {
        // Renglones de continuación de la descripción antes de la primera sección.
        const primero = textos.find(Boolean) ?? "";
        if (textos.filter(Boolean).length === 1 && !/proponente|fecha/i.test(primero)) {
          apu.descripcion = `${apu.descripcion} ${primero}`.trim().slice(0, 4000);
        }
        continue;
      }
      if (!grupo) continue;
      if (!columnas) {
        const buscar = (...patrones: RegExp[]) => textos.findIndex((t) => patrones.some((p) => p.test(plano(t))));
        const desc = buscar(/^descripcion$/, /^material$/);
        const parcial = buscar(/parcial/);
        if (desc < 0 || parcial < 0) continue;
        columnas = {
          desc,
          parcial,
          precio: buscar(/^tarifa$/, /precio/, /valor unitario/, /^\$ ?\/ ?tn$/),
          unidad: buscar(/^unidad$/),
          jornal: buscar(/^jornal$/),
          prestaciones: buscar(/^prestaciones$/),
          tipo: buscar(/^tipo$/),
        };
        continue;
      }
      if (/^total /.test(unidos)) { columnas = null; grupo = null; continue; }
      const descripcionBase = textos[columnas.desc];
      const parcial = celdaNumero(fila[columnas.parcial]);
      if (!descripcionBase || !(parcial > 0)) continue;
      // Texto auxiliar junto a la descripción (p. ej. "AA" en la cuadrilla o "Principal" en el acero).
      const extra = textos.slice(columnas.desc + 1, Math.min(...[columnas.parcial, columnas.precio, columnas.jornal, columnas.unidad, columnas.tipo].filter((c) => c > columnas!.desc)))
        .filter((t) => t && !/^\d+([.,]\d+)?$/.test(t)).join(" ");
      let precio = columnas.precio >= 0 ? celdaNumero(fila[columnas.precio]) : 0;
      if (grupo === "Mano de obra" && columnas.jornal >= 0) {
        const jornal = celdaNumero(fila[columnas.jornal]);
        const factor = columnas.prestaciones >= 0 ? celdaNumero(fila[columnas.prestaciones]) : 1;
        precio = jornal * (factor > 0 ? factor : 1);
      }
      const unidad = columnas.unidad >= 0 ? textos[columnas.unidad] : columnas.tipo >= 0 ? textos[columnas.tipo] : grupo === "Mano de obra" ? "jornal" : "";
      const conPrecio = precio > 0 && !/^%$/.test(unidad);
      apu.recursos.push({
        tipo: grupo,
        codigo: "",
        descripcion: `${descripcionBase}${extra ? ` ${extra}` : ""}`.slice(0, 1500),
        unidad: unidad.slice(0, 40),
        rendimiento: conPrecio ? Number((parcial / precio).toFixed(6)) || 0.000001 : 1,
        valorUnitario: Math.round(conPrecio ? precio : parcial),
        categoria: /herramienta menor|herramienta menr/i.test(descripcionBase) ? "Herramienta menor" : /desperdicio/i.test(descripcionBase) ? "Desperdicio" : "",
      });
    }
    cerrar();
  });
  return salida.filter((apu) => apu.descripcion && (apu.valorUnitario > 0 || apu.recursos.length));
}

/** Texto compacto de una hoja (para que la IA lea formatos que no se reconocen). */
export function textoDeHoja(XLSX: Xlsx, hoja: Hoja, maxCaracteres = 55_000): string {
  const filas = XLSX.utils.sheet_to_json<Fila>(hoja, { header: 1, raw: true, defval: null, blankrows: false });
  const lineas: string[] = [];
  let total = 0;
  filas.forEach((fila, indice) => {
    const celdas = fila.map((valor) => typeof valor === "number" ? String(Math.round(valor * 10000) / 10000) : celdaTexto(valor)).filter(Boolean);
    if (!celdas.length) return;
    const linea = `F${indice + 1}: ${celdas.join(" | ")}`;
    if (total + linea.length > maxCaracteres) return;
    lineas.push(linea); total += linea.length + 1;
  });
  return lineas.join("\n");
}

export async function interpretarLibroApu(archivo: File): Promise<{ apus: NuevoApuCatalogo[]; advertencia: string | null }> {
  const XLSX = await cargarXlsx();
  const libro = XLSX.read(await archivo.arrayBuffer(), { type: "array", cellFormula: true });
  const regionales = desdeIndiceRegional(libro);
  const bloques = regionales.length ? [] : desdeBloquesApu(libro, XLSX);
  const apus = regionales.length ? regionales : bloques.length ? bloques : desdeTablaGenerica(libro, XLSX);
  const unicos = new Map<string, NuevoApuCatalogo>();
  for (const apu of apus) unicos.set(apu.codigo, apu);
  const resultado = [...unicos.values()];
  if (!resultado.length) throw new FormatoApuNoReconocido(archivo.name);
  const pendientes = resultado.filter((apu) => apu.valorUnitario <= 0).length;
  // El costo directo del libro manda; se avisa cuando no coincide con la suma de sus insumos (ajustes manuales).
  const descuadrados = resultado.filter((apu) => {
    if (!apu.recursos.length || apu.valorUnitario <= 0) return false;
    const suma = apu.recursos.reduce((total, r) => total + r.rendimiento * r.valorUnitario, 0);
    return Math.abs(suma - apu.valorUnitario) > Math.max(5, apu.valorUnitario * 0.01);
  });
  const avisos = [
    pendientes ? `${pendientes} APU(s) del archivo no traen precio; se cargarán como pendientes.` : "",
    descuadrados.length
      ? `${descuadrados.length} APU(s) tienen un costo directo distinto a la suma de sus insumos en el Excel (${descuadrados.slice(0, 4).map((a) => a.codigo).join(", ")}${descuadrados.length > 4 ? "…" : ""}); se conserva el valor del libro, revísalos.`
      : "",
  ].filter(Boolean);
  return { apus: resultado, advertencia: avisos.length ? avisos.join(" ") : null };
}

/** Hojas candidatas a contener APU, como texto, para enviarlas a la IA una por una. */
export async function hojasParaIA(archivo: File): Promise<Array<{ hoja: string; texto: string }>> {
  const XLSX = await cargarXlsx();
  const libro = XLSX.read(await archivo.arrayBuffer(), { type: "array" });
  return libro.SheetNames
    .map((hoja) => ({ hoja, texto: textoDeHoja(XLSX, libro.Sheets[hoja]) }))
    .filter(({ texto }) => texto.length > 200 && /precio|apu|unitario|rendimiento|material/i.test(texto))
    .slice(0, 15);
}
