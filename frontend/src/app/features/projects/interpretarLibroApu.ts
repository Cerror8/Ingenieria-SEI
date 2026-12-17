import type { NuevoApuCatalogo, RecursoApuApi } from "../../api/client";

type Xlsx = typeof import("xlsx-js-style");
type Libro = import("xlsx-js-style").WorkBook;
type Hoja = import("xlsx-js-style").WorkSheet;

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

export async function interpretarLibroApu(archivo: File): Promise<{ apus: NuevoApuCatalogo[]; advertencia: string | null }> {
  const XLSX = await import("xlsx-js-style");
  const libro = XLSX.read(await archivo.arrayBuffer(), { type: "array", cellFormula: true });
  const regionales = desdeIndiceRegional(libro);
  const apus = regionales.length ? regionales : desdeTablaGenerica(libro, XLSX);
  const unicos = new Map<string, NuevoApuCatalogo>();
  for (const apu of apus) unicos.set(apu.codigo, apu);
  const resultado = [...unicos.values()];
  if (!resultado.length) throw new Error("No encontré una hoja de APUs reconocible. Debe incluir código, descripción, unidad y valor unitario.");
  const pendientes = resultado.filter((apu) => apu.valorUnitario <= 0).length;
  return {
    apus: resultado,
    advertencia: pendientes ? `${pendientes} APU(s) del archivo no traen precio; se cargarán como pendientes.` : null,
  };
}
