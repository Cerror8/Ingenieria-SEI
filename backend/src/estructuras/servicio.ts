import { HttpError } from "../http.js";
import { ESTRUCTURAS, estructuraPorId } from "../lib/estructura.js";

/** Catálogo estático de estructuras documentales del SEI. */
export class EstructurasServicio {
  listar() {
    return { estructuras: ESTRUCTURAS };
  }

  detalle(id: string) {
    const estructura = estructuraPorId(id);
    if (!estructura) throw new HttpError(404, "Estructura no encontrada");
    return { estructura };
  }
}
