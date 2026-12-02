import path from "node:path";
import { z } from "zod";
import { HttpError } from "../http.js";
import {
  carpetaConstruccionActual,
  normalizarCarpeta,
  type Estructura,
} from "../lib/estructura.js";

export const EXTENSIONES = new Set([
  ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".csv", ".ppt", ".pptx",
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".heic",
  ".txt", ".rtf", ".odt", ".ods", ".odp",
  ".zip", ".rar", ".7z", ".eml", ".msg",
]);

export const TIPOS = ["Actas", "Informes", "Antecedentes", "Evidencias", "Documentación técnica", "Comunicaciones", "Otros"];
export const ESTADOS = ["Aprobado", "En revisión", "Borrador", "Rechazado"] as const;
export type EstadoDocumento = (typeof ESTADOS)[number];

export const MANIFIESTO = "_sei-documentos.json";
export const LIMITE_PAQUETE = 100 * 1024 * 1024;
export const LIMITE_ARCHIVO = 20 * 1024 * 1024;
export const MAX_ENTRADAS = 200;

export const MIME_POR_EXTENSION: Record<string, string> = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".csv": "text/csv",
  ".ppt": "application/vnd.ms-powerpoint",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".heic": "image/heic",
  ".txt": "text/plain",
  ".rtf": "application/rtf",
  ".odt": "application/vnd.oasis.opendocument.text",
  ".ods": "application/vnd.oasis.opendocument.spreadsheet",
  ".odp": "application/vnd.oasis.opendocument.presentation",
  ".zip": "application/zip",
  ".rar": "application/vnd.rar",
  ".7z": "application/x-7z-compressed",
  ".eml": "message/rfc822",
  ".msg": "application/vnd.ms-outlook",
};

export const CAMPOS_DOCUMENTO = `
  id, nombre, tipo, carpeta, version, fecha, usuario, estado, proyecto_id AS "proyectoId",
  fecha_documento AS "fechaDocumento", numero_documento AS "numeroDocumento",
  edt_actividad_id AS "edtActividadId",
  archivo_nombre AS "archivoNombre", archivo_mime AS "archivoMime",
  archivo_tamano AS "archivoTamano"
`;

// Fecha interna ascendente (desconocidas al final) y número con orden natural:
// Acta 2 precede a Acta 10 sin depender de la collation de la base.
export const ORDEN_DOCUMENTOS = `fecha_documento ASC NULLS LAST,
  (numero_documento IS NULL),
  ARRAY(SELECT CASE WHEN segmento[1] ~ '^[0-9]+$'
           THEN lpad(ltrim(segmento[1], '0'), 80, '0') ELSE lower(segmento[1]) END
        FROM regexp_matches(numero_documento, '[0-9]+|[^0-9]+', 'g')
             WITH ORDINALITY AS partes(segmento, posicion)
        ORDER BY posicion) COLLATE "C",
  fecha ASC, id ASC`;

export const fechaDocumentoSchema = z.string().refine((valor) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor) || valor.startsWith("0000-")) return false;
  const fecha = new Date(`${valor}T00:00:00.000Z`);
  return Number.isFinite(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor;
}, "Indica una fecha real en formato YYYY-MM-DD");
export const numeroDocumentoSchema = z.string().trim().max(80).nullable()
  .transform((valor) => valor || null);
export const fechaDocumentoActualizacionSchema = z.union([fechaDocumentoSchema, z.literal(""), z.null()])
  .transform((valor) => valor || null);

export const entradaManifiestoSchema = z.object({
  id: z.string().trim().min(1).optional(),
  archivo: z.string().min(1),
  tipo: z.string().trim().min(1).max(60).optional(),
  carpeta: z.string().trim().max(300).nullable().optional(),
  nombre: z.string().trim().max(200).optional(),
  version: z.string().trim().max(20).optional(),
  estado: z.enum(["Aprobado", "En revisión", "Borrador", "Rechazado"]).optional(),
  fecha: fechaDocumentoSchema.nullable().optional(),
  fechaDocumento: fechaDocumentoSchema.nullable().optional(),
  numeroDocumento: numeroDocumentoSchema.optional(),
  usuario: z.string().optional(),
});
export type EntradaManifiesto = z.infer<typeof entradaManifiestoSchema>;

export type DocumentoExistente = {
  id: string;
  nombre: string;
  tipo: string;
  carpeta: string | null;
  version: string;
  estado: string;
  fechaDocumento: string | null;
  numeroDocumento: string | null;
  archivoNombre: string | null;
  ruta: string | null;
};

export type DocumentoParaZip = DocumentoExistente & {
  fecha: string;
  usuario: string;
};

export type DocumentoActual = {
  id: string;
  proyectoId: string;
  version: string;
  nombre: string;
  ruta: string | null;
  adjuntoTareaId: string | null;
};

export type ProyectoDocumental = {
  nombre: string;
  estructura: string | null;
};

export type ArchivoSubido = {
  path: string;
  filename: string;
  originalname: string;
  mimetype?: string;
  size: number;
};

export type DatosDocumento = {
  proyectoId: string;
  tipo: string;
  carpeta?: string | null;
  nombre?: string;
  version: string;
  estado: EstadoDocumento;
  fechaDocumento: string;
  numeroDocumento?: string | null;
  edtActividadId?: string | null;
};

export type CambiosDocumento = {
  tipo?: string;
  carpeta?: string | null;
  nombre?: string;
  version?: string;
  estado?: EstadoDocumento;
  fechaDocumento?: string | null;
  numeroDocumento?: string | null;
  edtActividadId?: string | null;
};

export function normalizarRuta(ruta: string): string {
  return ruta.replaceAll("\\", "/").replace(/^\.\//, "");
}

export function sanearSegmento(valor: string): string {
  return (
    valor
      .replace(/[\\/:*?"<>|]/g, "_")
      .replace(/[\u0000-\u001f]/g, "")
      .trim() || "archivo"
  );
}

export function rutaUnica(base: string, usadas: Set<string>): string {
  if (!usadas.has(base.toLowerCase())) {
    usadas.add(base.toLowerCase());
    return base;
  }

  const extension = path.extname(base);
  const tallo = base.slice(0, base.length - extension.length);
  let indice = 2;
  while (usadas.has(`${tallo} (${indice})${extension}`.toLowerCase())) indice += 1;
  const ruta = `${tallo} (${indice})${extension}`;
  usadas.add(ruta.toLowerCase());
  return ruta;
}

// El ZIP exportado lleva una carpeta raíz con el código del proyecto de origen.
// Al importar en otro proyecto esa raíz no coincide, así que también se descarta
// cualquier primer nivel que no pertenezca a la plantilla del proyecto destino.
export function sinRaizDePaquete(
  partes: string[],
  proyectoId: string,
  estructura: Estructura | null,
): string[] {
  const primera = partes[0]?.toLowerCase();
  if (!primera) return partes;
  if (primera === proyectoId.toLowerCase() || primera === estructura?.raiz.toLowerCase()) {
    return partes.slice(1);
  }
  const esNivelDePlantilla = estructura?.carpetas.some(
    (ruta) => ruta.split("/")[0].toLowerCase() === primera,
  );
  return partes.length > 1 && estructura && !esNivelDePlantilla ? partes.slice(1) : partes;
}

export function tipoDeRuta(
  ruta: string,
  proyectoId: string,
  estructura: Estructura | null,
  respaldo: string,
): string {
  const partes = sinRaizDePaquete(ruta.split("/"), proyectoId, estructura);
  return partes.find((parte) => TIPOS.includes(parte)) ?? respaldo;
}

export function carpetaDeCarga(valor: unknown, estructura: Estructura | null): string | null {
  if (valor == null || valor === "") return null;
  if (typeof valor !== "string") throw new HttpError(400, "La carpeta no es válida.");
  const ruta = valor.trim().replaceAll("\\", "/");
  if (!ruta) return null;
  const carpeta = normalizarCarpeta(ruta);
  // No convertir traversal, segmentos inválidos o rutas truncadas en carpetas válidas.
  if (!carpeta || carpeta !== ruta) throw new HttpError(400, `Carpeta no válida: ${ruta}`);
  if (!estructura) {
    throw new HttpError(400, "El proyecto no tiene una estructura documental definida.");
  }
  const actual = estructura.id === "construccion" ? carpetaConstruccionActual(carpeta) : carpeta;
  const valida = estructura.carpetas.find(
    (rutaPermitida) => rutaPermitida.toLowerCase() === actual.toLowerCase(),
  );
  if (!valida) {
    throw new HttpError(400, `La carpeta no pertenece a la estructura del proyecto: ${actual}`);
  }
  return valida;
}

export function rutaSeguraZip(valor: string): string {
  const ruta = normalizarRuta(valor);
  if (/[\u0000-\u001f<>:"|?*]/.test(ruta) ||
      ruta.split("/").some((parte) => !parte || parte === "." || parte === "..")) {
    throw new HttpError(400, `Ruta no válida en el ZIP: ${valor}`);
  }
  return ruta;
}

export function carpetaDeEntrada(
  ruta: string,
  proyectoId: string,
  estructura: Estructura | null,
  manifiesto?: EntradaManifiesto,
): string | null {
  const partes = sinRaizDePaquete(ruta.split("/"), proyectoId, estructura);
  partes.pop();

  // El manifiesto manda sobre la ruta física, pero su carpeta también se valida
  // contra la plantilla: nunca puede introducir una ruta fuera de la estructura.
  if (manifiesto?.carpeta !== undefined) return carpetaDeCarga(manifiesto.carpeta, estructura);
  return partes.length > 0 ? carpetaDeCarga(partes.join("/"), estructura) : null;
}

export function estadoValido(valor: string | undefined): EstadoDocumento | null {
  return valor && (ESTADOS as readonly string[]).includes(valor) ? (valor as EstadoDocumento) : null;
}

export function siguienteVersion(version: string): string {
  const resultado = /^v?(\d+)\.(\d+)$/i.exec(version.trim());
  return resultado ? `v${resultado[1]}.${Number(resultado[2]) + 1}` : version;
}

export function versionMayor(candidata: string, actual: string): boolean {
  const nueva = /^v?(\d+)\.(\d+)$/i.exec(candidata.trim());
  const previa = /^v?(\d+)\.(\d+)$/i.exec(actual.trim());
  if (!nueva || !previa) return candidata.trim() !== actual.trim();
  const [mayorNueva, menorNueva] = [Number(nueva[1]), Number(nueva[2])];
  const [mayorPrevia, menorPrevia] = [Number(previa[1]), Number(previa[2])];
  return mayorNueva > mayorPrevia || (mayorNueva === mayorPrevia && menorNueva > menorPrevia);
}
