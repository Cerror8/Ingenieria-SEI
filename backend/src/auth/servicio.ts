import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import QRCode from "qrcode";
import { registrarAuditoria } from "../audit.js";
import { withTx, type Db } from "../db.js";
import { HttpError } from "../http.js";
import { avisarSolicitudAcceso } from "../lib/correo.js";
import {
  consumirCodigoRespaldo,
  generarCodigosRespaldo,
  generarSecreto,
  hashCodigoRespaldo,
  urlOtpauth,
  verificarTotp,
} from "../lib/totp.js";
import { dominioPermitido, type PerfilGoogle } from "./google.js";
import {
  Error2fa,
  MAX_INTENTOS_2FA,
  TTL_DESAFIO_2FA,
  type DesafioFila,
  type UsuarioLogin,
} from "./modelos.js";
import { AuthRepositorio } from "./repositorio.js";
import { hashToken, type UsuarioSesion } from "./session.js";

type Transaccion = <T>(fn: (db: Db) => Promise<T>) => Promise<T>;

type DatosPerfil = {
  nombre: string;
  fotoUrl?: string | null;
  telefono?: string | null;
  whatsappOptIn?: boolean;
};

type ResultadoGoogle =
  | { tipo: "dominio" }
  | { tipo: "bloqueo"; motivo: "pendiente" | "inactivo" }
  | { tipo: "2fa"; token: string }
  | { tipo: "ok"; usuarioId: string };

/** Casos de uso de autenticación: registro, acceso local, 2FA, Google y perfil. */
export class AuthServicio {
  constructor(
    private readonly repo: AuthRepositorio = new AuthRepositorio(),
    private readonly transaccion: Transaccion = withTx,
  ) {}

  async registro(datos: { email: string; nombre: string; password: string }) {
    const email = datos.email.toLowerCase();
    const passwordHash = await bcrypt.hash(datos.password, 12);
    const solicitud = await this.repo.registrarSolicitudLocal(email, datos.nombre, passwordHash);

    await registrarAuditoria({
      usuario: "Registro público",
      accion: "Solicitud",
      entidad: "Usuario",
      registro: datos.nombre,
      nuevo: `Correo: ${email} · Pendiente de aprobación`,
    });

    avisarSolicitudAcceso({ nombre: datos.nombre, email, proveedor: "local" });

    return { solicitud };
  }

  async login(datos: { email: string; password: string }) {
    const usuario = await this.repo.login(datos.email);
    if (!usuario) throw new HttpError(401, "Correo o contraseña incorrectos");

    const coincide = await bcrypt.compare(datos.password, usuario.passwordHash);
    if (!coincide) throw new HttpError(401, "Correo o contraseña incorrectos");

    if (usuario.pendienteAprobacion) {
      throw new HttpError(403, "Tu solicitud está pendiente de aprobación por un administrador.");
    }
    if (!usuario.activo) {
      throw new HttpError(403, "Tu cuenta está inactiva. Contacta a un administrador.");
    }

    if (usuario.totpHabilitado) {
      return { requiere2fa: true as const, token: await this.crearDesafio(usuario.id) };
    }

    await this.repo.marcarUltimoAcceso(usuario.id);
    return { requiere2fa: false as const, usuario: this.publicoDeLogin(usuario) };
  }

  async canjear2fa(token: string, codigo: string) {
    const hash = hashToken(token);
    const desafio = await this.repo.desafio(hash);

    if (!desafio || new Date(desafio.expiraEn).getTime() <= Date.now()) {
      await this.repo.eliminarDesafioPorHash(hash);
      throw new Error2fa(401, "La verificación expiró. Inicia sesión de nuevo.", true);
    }

    if (desafio.intentos >= MAX_INTENTOS_2FA) {
      await this.repo.eliminarDesafio(desafio.id);
      throw new Error2fa(429, "Demasiados códigos incorrectos. Inicia sesión de nuevo.", true);
    }

    if (!desafio.activo || desafio.pendienteAprobacion) {
      await this.repo.eliminarDesafio(desafio.id);
      throw new Error2fa(403, "Tu cuenta no puede iniciar sesión. Contacta a un administrador.", true);
    }

    const valido = await this.validarSegundoFactor(desafio, codigo);
    if (!valido) {
      await this.repo.incrementarIntentos(desafio.id);
      throw new Error2fa(401, "Código incorrecto. Revisa tu aplicación autenticadora.", false);
    }

    await this.repo.eliminarDesafio(desafio.id);
    await this.repo.marcarUltimoAcceso(desafio.usuarioId);

    return { usuario: await this.repo.publico(desafio.usuarioId) };
  }

  async ingresarConGoogle(perfil: PerfilGoogle): Promise<ResultadoGoogle> {
    if (!dominioPermitido(perfil.email)) return { tipo: "dominio" };

    let bloqueo: "pendiente" | "inactivo" | null = null;
    let solicitudCreada: { nombre: string; email: string; proveedor: string } | null = null;

    const usuario = await this.transaccion(async (db) => {
      const tx = new AuthRepositorio(db);
      const existente = await tx.google(perfil.googleId, perfil.email);

      if (existente) {
        if (!existente.activo) {
          if (existente.pendienteAprobacion) {
            bloqueo = "pendiente";
            await tx.vincularGoogle(existente.id, perfil.googleId, perfil.nombre, perfil.fotoUrl);
          } else {
            bloqueo = "inactivo";
          }
          return null;
        }
        return tx.vincularGoogle(existente.id, perfil.googleId, perfil.nombre, perfil.fotoUrl);
      }

      // Una cuenta de Google desconocida se registra como solicitud pendiente.
      await tx.solicitudGoogle(perfil);
      bloqueo = "pendiente";
      solicitudCreada = { nombre: perfil.nombre, email: perfil.email, proveedor: "google" };
      return null;
    });

    if (solicitudCreada) avisarSolicitudAcceso(solicitudCreada);

    if (!usuario) return { tipo: "bloqueo", motivo: bloqueo ?? "inactivo" };

    if (await this.repo.totpActivo(usuario.id)) {
      return { tipo: "2fa", token: await this.crearDesafio(usuario.id) };
    }

    await this.repo.marcarUltimoAcceso(usuario.id);
    return { tipo: "ok", usuarioId: usuario.id };
  }

  async actualizarPerfil(actual: UsuarioSesion, datos: DatosPerfil) {
    const fotoUrl = datos.fotoUrl ? datos.fotoUrl : null;
    const telefono = datos.telefono === undefined ? undefined : datos.telefono?.trim() || null;

    const usuario = await this.repo.actualizarPerfil(actual.id, {
      nombre: datos.nombre,
      fotoUrl,
      telefono,
      whatsappOptIn: datos.whatsappOptIn,
    });
    return { usuario };
  }

  async cambiarCorreo(actual: UsuarioSesion, datos: { email: string; password: string }) {
    if (actual.proveedor !== "local") {
      throw new HttpError(400, "El correo de una cuenta de Google se administra desde Google.");
    }

    const email = datos.email.toLowerCase();
    const hash = await this.repo.passwordHash(actual.id);
    if (!hash || !(await bcrypt.compare(datos.password, hash))) {
      throw new HttpError(401, "La contraseña actual no es correcta.");
    }

    if (email === actual.email.toLowerCase()) return { usuario: actual };

    const usuario = await this.repo.actualizarEmail(actual.id, email);

    await registrarAuditoria({
      usuario: actual.nombre,
      accion: "Actualización",
      entidad: "Usuario",
      registro: actual.nombre,
      previo: `Correo: ${actual.email}`,
      nuevo: `Correo: ${email}`,
    });

    return { usuario };
  }

  async cambiarPassword(actual: UsuarioSesion, datos: { actual: string; nueva: string }) {
    if (actual.proveedor !== "local") {
      throw new HttpError(400, "Tu cuenta ingresa con Google y no tiene contraseña local.");
    }

    const hash = await this.repo.passwordHash(actual.id);
    if (!hash || !(await bcrypt.compare(datos.actual, hash))) {
      throw new HttpError(401, "La contraseña actual no es correcta.");
    }
    if (datos.nueva === datos.actual) {
      throw new HttpError(400, "La nueva contraseña debe ser diferente de la actual.");
    }

    const nuevoHash = await bcrypt.hash(datos.nueva, 12);
    await this.repo.actualizarPassword(actual.id, nuevoHash);

    await registrarAuditoria({
      usuario: actual.nombre,
      accion: "Actualización",
      entidad: "Usuario",
      registro: actual.nombre,
      nuevo: "Contraseña actualizada",
    });

    return { ok: true as const };
  }

  async estado2fa(actual: UsuarioSesion) {
    const fila = await this.repo.estado2fa(actual.id);
    return {
      habilitado: Boolean(fila?.habilitado),
      codigosRestantes: fila?.codigosRestantes ?? 0,
    };
  }

  async iniciar2fa(actual: UsuarioSesion, password?: string) {
    if (actual.totpHabilitado) {
      throw new HttpError(409, "La verificación en dos pasos ya está activa.");
    }
    await this.confirmarPasswordLocal(actual.id, password);

    const secreto = generarSecreto();
    await this.repo.guardarSecretoPendiente(actual.id, secreto);

    const uri = urlOtpauth(secreto, actual.email);
    const qr = await QRCode.toDataURL(uri, {
      margin: 1,
      width: 240,
      color: { dark: "#1F2937", light: "#FFFFFF" },
    });

    return { secreto, urlOtpauth: uri, qr };
  }

  async activar2fa(actual: UsuarioSesion, codigo: string) {
    const cuenta = await this.repo.cuentaActivacion(actual.id);
    if (cuenta?.habilitado) {
      throw new HttpError(409, "La verificación en dos pasos ya está activa.");
    }
    if (!cuenta?.secreto) {
      throw new HttpError(400, "Primero inicia la configuración del segundo factor.");
    }

    if (!verificarTotp(cuenta.secreto, codigo)) {
      throw new HttpError(400, "El código no coincide. Revisa la hora del dispositivo e inténtalo otra vez.");
    }

    const codigos = generarCodigosRespaldo();
    await this.repo.activarTotp(actual.id, codigos.map(hashCodigoRespaldo));

    await registrarAuditoria({
      usuario: actual.nombre,
      accion: "Actualización",
      entidad: "Usuario",
      registro: actual.nombre,
      nuevo: "Verificación en dos pasos activada",
    });

    return { ok: true as const, codigos };
  }

  async desactivar2fa(actual: UsuarioSesion, datos: { password?: string; codigo: string }) {
    await this.confirmarPasswordLocal(actual.id, datos.password);
    await this.verificarSegundoFactor(actual.id, datos.codigo);

    await this.repo.desactivarTotp(actual.id);
    await this.repo.eliminarDesafiosUsuario(actual.id);

    await registrarAuditoria({
      usuario: actual.nombre,
      accion: "Actualización",
      entidad: "Usuario",
      registro: actual.nombre,
      nuevo: "Verificación en dos pasos desactivada",
    });

    return { ok: true as const };
  }

  async regenerarCodigos(actual: UsuarioSesion, datos: { password?: string; codigo: string }) {
    await this.confirmarPasswordLocal(actual.id, datos.password);
    await this.verificarSegundoFactor(actual.id, datos.codigo);

    const codigos = generarCodigosRespaldo();
    await this.repo.guardarCodigos(actual.id, codigos.map(hashCodigoRespaldo));

    await registrarAuditoria({
      usuario: actual.nombre,
      accion: "Actualización",
      entidad: "Usuario",
      registro: actual.nombre,
      nuevo: "Códigos de respaldo regenerados",
    });

    return { codigos };
  }

  private async crearDesafio(usuarioId: string): Promise<string> {
    const token = crypto.randomBytes(32).toString("hex");
    await this.repo.crearDesafio(usuarioId, hashToken(token), new Date(Date.now() + TTL_DESAFIO_2FA));
    return token;
  }

  private async validarSegundoFactor(desafio: DesafioFila, codigo: string): Promise<boolean> {
    if (desafio.secreto && verificarTotp(desafio.secreto, codigo)) return true;
    if (!desafio.codigos?.length) return false;

    const restantes = consumirCodigoRespaldo(desafio.codigos, codigo);
    if (!restantes) return false;

    await this.repo.guardarCodigos(desafio.usuarioId, restantes);
    return true;
  }

  private async confirmarPasswordLocal(usuarioId: string, password: string | undefined) {
    const cuenta = await this.repo.cuentaPassword(usuarioId);
    if (!cuenta) throw new HttpError(404, "Usuario no encontrado");
    if (cuenta.proveedor !== "local") return;

    if (!password) throw new HttpError(400, "Escribe tu contraseña para confirmar el cambio.");
    const valida = cuenta.passwordHash && (await bcrypt.compare(password, cuenta.passwordHash));
    if (!valida) throw new HttpError(401, "La contraseña no es correcta.");
  }

  private async verificarSegundoFactor(usuarioId: string, codigo: string) {
    const cuenta = await this.repo.cuentaSecreto(usuarioId);
    if (!cuenta?.habilitadoEn || !cuenta.secreto) {
      throw new HttpError(400, "La verificación en dos pasos no está activa.");
    }

    if (verificarTotp(cuenta.secreto, codigo)) return;

    const restantes = consumirCodigoRespaldo(cuenta.codigos, codigo);
    if (!restantes) throw new HttpError(401, "Código incorrecto. Revisa tu aplicación autenticadora.");

    await this.repo.guardarCodigos(usuarioId, restantes);
  }

  private publicoDeLogin(usuario: UsuarioLogin) {
    return {
      id: usuario.id,
      email: usuario.email,
      nombre: usuario.nombre,
      fotoUrl: usuario.fotoUrl,
      telefono: usuario.telefono,
      whatsappOptIn: usuario.whatsappOptIn,
      proveedor: usuario.proveedor,
      rol: usuario.rol,
      totpHabilitado: false,
      ultimoAcceso: new Date().toISOString(),
    };
  }
}
