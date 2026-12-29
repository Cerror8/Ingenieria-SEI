import type { UsuarioSesion } from "../auth/session.js";
import { esAdministrativo } from "../auth/permisos.js";
import { NotificacionesRepositorio } from "./repositorio.js";

/** Tareas próximas a vencer visibles para el usuario (todas si es administrador). */
export class NotificacionesServicio {
  constructor(
    private readonly usuario: UsuarioSesion,
    private readonly repo: NotificacionesRepositorio = new NotificacionesRepositorio(),
  ) {}

  async listar() {
    const verTodas = esAdministrativo(this.usuario);
    const notificaciones = await this.repo.listar(this.usuario.id, verTodas);
    return {
      notificaciones,
      total: notificaciones.length,
      alcance: verTodas ? "todas" : "mias",
    };
  }
}
