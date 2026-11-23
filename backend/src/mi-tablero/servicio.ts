import { registrarAuditoria } from "../audit.js";
import type { UsuarioSesion } from "../auth/session.js";
import { HttpError } from "../http.js";
import type { CambiosTareaPersonal, DatosTareaPersonal } from "./modelos.js";
import { MiTableroRepositorio } from "./repositorio.js";

/** Casos de uso del tablero personal: tareas de proyecto asignadas y tareas propias. */
export class MiTableroServicio {
  constructor(
    private readonly usuario: UsuarioSesion,
    private readonly repo: MiTableroRepositorio = new MiTableroRepositorio(),
  ) {}

  private async validarProyecto(proyectoId: string | null | undefined): Promise<string | null> {
    if (!proyectoId) return null;
    if (!(await this.repo.proyectoExiste(proyectoId))) {
      throw new HttpError(400, "El proyecto seleccionado no existe.");
    }
    return proyectoId;
  }

  async listar() {
    const [tareasProyecto, tareasPersonales, proyectos] = await Promise.all([
      this.repo.tareasProyecto(this.usuario.id),
      this.repo.tareasPersonales(this.usuario.id),
      this.repo.proyectos(this.usuario.id),
    ]);
    return { tareasProyecto, tareasPersonales, proyectos };
  }

  async crearPersonal(datos: DatosTareaPersonal) {
    const proyectoId = await this.validarProyecto(datos.proyectoId);
    const completadaEn = datos.columna === "completado" ? new Date() : null;

    const tarea = await this.repo.crearPersonal(this.usuario.id, datos, proyectoId, completadaEn);

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Creación",
      entidad: "Tarea personal",
      registro: datos.titulo,
      nuevo: datos.etiqueta || "Personal",
    });

    return { tarea };
  }

  async actualizarPersonal(id: string, datos: CambiosTareaPersonal) {
    const actual = await this.repo.personalActual(id, this.usuario.id);
    if (!actual) throw new HttpError(404, "Tarea personal no encontrada");

    const proyectoId =
      datos.proyectoId !== undefined ? await this.validarProyecto(datos.proyectoId) : null;

    const tarea = await this.repo.actualizarPersonal(id, this.usuario.id, datos, proyectoId);

    if (datos.columna && datos.columna !== actual.columna) {
      await registrarAuditoria({
        usuario: this.usuario.nombre,
        accion: "Actualización",
        entidad: "Tarea personal",
        registro: tarea.titulo,
        previo: actual.columna,
        nuevo: datos.columna,
      });
    } else {
      await registrarAuditoria({
        usuario: this.usuario.nombre,
        accion: "Actualización",
        entidad: "Tarea personal",
        registro: tarea.titulo,
      });
    }

    return { tarea };
  }

  async eliminarPersonal(id: string) {
    const tarea = await this.repo.eliminarPersonal(id, this.usuario.id);
    if (!tarea) throw new HttpError(404, "Tarea personal no encontrada");

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Eliminación",
      entidad: "Tarea personal",
      registro: tarea.titulo,
    });

    return { ok: true as const };
  }
}
