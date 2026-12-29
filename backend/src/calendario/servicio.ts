import { registrarAuditoria } from "../audit.js";
import type { UsuarioSesion } from "../auth/session.js";
import { HttpError } from "../http.js";
import type { CambiosEvento, DatosEvento } from "./modelos.js";
import { CalendarioRepositorio } from "./repositorio.js";

/** Casos de uso del calendario personal: tareas con fecha y eventos propios. */
export class CalendarioServicio {
  constructor(
    private readonly usuario: UsuarioSesion,
    private readonly repo: CalendarioRepositorio = new CalendarioRepositorio(),
  ) {}

  async listar(desde: string, hasta: string, alcance: "mias" | "equipo" = "mias") {
    if (desde > hasta) throw new HttpError(400, "El rango de fechas es inválido");

    const [tareas, personales, eventos] = await Promise.all([
      this.repo.tareasTablero(desde, hasta, alcance === "equipo" ? null : this.usuario.id),
      this.repo.tareasPersonales(this.usuario.id, desde, hasta),
      this.repo.eventos(this.usuario.id, desde, hasta),
    ]);

    const tareasCombinadas = [...tareas, ...personales].sort(
      (a, b) =>
        String(a.fechaLimite).localeCompare(String(b.fechaLimite)) ||
        a.titulo.localeCompare(b.titulo),
    );

    return { tareas: tareasCombinadas, eventos };
  }

  async crearEvento(datos: DatosEvento) {
    const evento = await this.repo.crearEvento({
      titulo: datos.titulo,
      descripcion: datos.descripcion,
      fechaInicio: datos.fechaInicio,
      fechaFin: datos.fechaFin,
      todoElDia: datos.todoElDia,
      usuarioId: this.usuario.id,
    });

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Creación",
      entidad: "Evento de calendario",
      registro: datos.titulo,
      nuevo: datos.titulo,
    });

    return { evento };
  }

  async actualizarEvento(id: string, datos: CambiosEvento) {
    const actual = await this.repo.evento(id, this.usuario.id);
    if (!actual) throw new HttpError(404, "Evento no encontrado");

    const inicio = datos.fechaInicio ?? actual.fechaInicio;
    const fin = datos.fechaFin ?? actual.fechaFin;
    if (new Date(fin) < new Date(inicio)) {
      throw new HttpError(400, "La fecha de fin debe ser posterior al inicio");
    }

    const evento = await this.repo.actualizarEvento(id, this.usuario.id, datos);

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Actualización",
      entidad: "Evento de calendario",
      registro: evento.titulo,
    });

    return { evento };
  }

  async eliminarEvento(id: string) {
    const evento = await this.repo.eliminarEvento(id, this.usuario.id);
    if (!evento) throw new HttpError(404, "Evento no encontrado");

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Eliminación",
      entidad: "Evento de calendario",
      registro: evento.titulo,
    });

    return { ok: true as const };
  }
}
