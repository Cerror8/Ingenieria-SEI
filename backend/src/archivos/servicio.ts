import { HttpError } from "../http.js";
import { almacenEnBlob } from "../lib/almacen.js";
import { MAXIMO_POR_CARPETA, carpetaSchema, validarRutaSubida, type CarpetaSubida } from "./modelos.js";

/** Subidas directas a Vercel Blob desde el navegador. */
export class ArchivosServicio {
  config() {
    return { directo: almacenEnBlob };
  }

  autorizar(pathname: string, clientPayload: string | null | undefined, usuarioId?: string) {
    let carpeta: CarpetaSubida;
    try {
      const payload = JSON.parse(clientPayload ?? "{}") as { carpeta?: unknown };
      carpeta = carpetaSchema.parse(payload.carpeta);
    } catch {
      throw new HttpError(400, "Solicitud de subida no válida");
    }

    validarRutaSubida(pathname, carpeta, usuarioId);

    return {
      maximumSizeInBytes: MAXIMO_POR_CARPETA[carpeta],
      addRandomSuffix: false,
    };
  }
}
