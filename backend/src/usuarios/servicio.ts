import bcrypt from "bcryptjs";
import { registrarAuditoria } from "../audit.js";
import type { UsuarioSesion } from "../auth/session.js";
import { HttpError } from "../http.js";
import { avisarCuentaAprobada } from "../lib/correo.js";
import type { CambiosUsuario, DatosUsuario } from "./modelos.js";
import { UsuariosRepositorio } from "./repositorio.js";

/** Casos de uso de administración de usuarios. */
export class UsuariosServicio {
  constructor(
    private readonly usuario: UsuarioSesion,
    private readonly repo: UsuariosRepositorio = new UsuariosRepositorio(),
  ) {}

  async asignables() {
    return { usuarios: await this.repo.asignables() };
  }

  async listar() {
    return { usuarios: await this.repo.listar() };
  }

  async crear(datos: DatosUsuario) {
    const email = datos.email.toLowerCase();
    const passwordHash = await bcrypt.hash(datos.password, 12);

    const usuario = await this.repo.crear(email, datos.nombre, passwordHash, datos.rol);

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Creación",
      entidad: "Usuario",
      registro: datos.nombre,
      nuevo: `Correo: ${email} · Rol: ${datos.rol}`,
    });

    return { usuario: { ...usuario, tareasAsignadas: 0, tareasCompletadas: 0 } };
  }

  async actualizar(id: string, datos: CambiosUsuario) {
    const actual = await this.repo.actual(id);
    if (!actual) throw new HttpError(404, "Usuario no encontrado");

    if (id === this.usuario.id && datos.activo === false) {
      throw new HttpError(400, "No puedes desactivar tu propia cuenta.");
    }
    if (id === this.usuario.id && datos.rol && datos.rol !== "admin") {
      throw new HttpError(400, "No puedes quitarte tu propio rol de administrador.");
    }

    const dejaDeSerAdmin =
      actual.rol === "admin" &&
      actual.activo &&
      ((datos.rol !== undefined && datos.rol !== "admin") || datos.activo === false);

    if (dejaDeSerAdmin && !(await this.repo.otrosAdminsActivos(id))) {
      throw new HttpError(400, "Debe quedar al menos un administrador activo.");
    }

    const usuario = await this.repo.actualizar(id, datos);

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Actualización",
      entidad: "Usuario",
      registro: actual.nombre,
      previo: `Rol: ${actual.rol} · Activo: ${actual.activo ? "sí" : "no"}`,
      nuevo: `Rol: ${usuario.rol} · Activo: ${usuario.activo ? "sí" : "no"}`,
    });

    return { usuario };
  }

  async aprobar(id: string, rol: string) {
    const solicitud = await this.repo.solicitud(id);
    if (!solicitud) throw new HttpError(404, "No hay una solicitud pendiente para ese usuario.");

    const usuario = await this.repo.aprobar(id, rol);

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Aprobación",
      entidad: "Usuario",
      registro: solicitud.nombre,
      previo: "Solicitud pendiente",
      nuevo: `Acceso activo · Rol: ${rol}`,
    });

    avisarCuentaAprobada({ nombre: solicitud.nombre, email: solicitud.email, rol });

    return { usuario: { ...usuario, tareasAsignadas: 0, tareasCompletadas: 0 } };
  }

  async restablecerTotp(id: string) {
    const fila = await this.repo.restablecerTotp(id);
    if (!fila) throw new HttpError(404, "Usuario no encontrado");

    await this.repo.limpiarDesafios(id);

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Actualización",
      entidad: "Usuario",
      registro: fila.nombre,
      nuevo: "Verificación en dos pasos restablecida por un administrador",
    });

    return { ok: true as const };
  }

  async rechazarSolicitud(id: string) {
    const fila = await this.repo.eliminarSolicitud(id);
    if (!fila) throw new HttpError(404, "No hay una solicitud pendiente para ese usuario.");

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Rechazo",
      entidad: "Usuario",
      registro: fila.nombre,
      previo: `Solicitud de ${fila.email}`,
      nuevo: "Solicitud rechazada",
    });

    return { ok: true as const };
  }
}
