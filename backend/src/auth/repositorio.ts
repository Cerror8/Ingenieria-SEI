import type { UsuarioSesion } from "./session.js";
import { pool, type Db } from "../db.js";
import { HttpError } from "../http.js";
import { CAMPOS_USUARIO, type DesafioFila, type UsuarioLogin } from "./modelos.js";

type Consulta = Db | typeof pool;

export class AuthRepositorio {
  constructor(private readonly db: Consulta = pool) {}

  async publico(id: string): Promise<UsuarioSesion> {
    const { rows } = await this.db.query<UsuarioSesion>(
      `SELECT ${CAMPOS_USUARIO} FROM usuarios WHERE id = $1`,
      [id],
    );
    return rows[0];
  }

  async login(email: string): Promise<UsuarioLogin | null> {
    const { rows } = await this.db.query<UsuarioLogin>(
      `SELECT ${CAMPOS_USUARIO}, password_hash AS "passwordHash", activo,
              pendiente_aprobacion AS "pendienteAprobacion"
         FROM usuarios
        WHERE lower(email) = lower($1) AND proveedor = 'local'`,
      [email],
    );
    return rows[0] ?? null;
  }

  async registrarSolicitudLocal(email: string, nombre: string, passwordHash: string) {
    const { rows } = await this.db.query<{ id: string; email: string; nombre: string; creadoEn: string }>(
      `INSERT INTO usuarios (email, nombre, proveedor, password_hash, rol, activo, pendiente_aprobacion)
       VALUES ($1, $2, 'local', $3, 'usuario', false, true)
       RETURNING id, email, nombre, creado_en AS "creadoEn"`,
      [email, nombre, passwordHash],
    ).catch((e: { code?: string }) => {
      if (e.code === "23505") {
        throw new HttpError(409, "Ya existe una cuenta o solicitud con ese correo.");
      }
      throw e;
    });
    return rows[0];
  }

  async marcarUltimoAcceso(id: string): Promise<void> {
    await this.db.query("UPDATE usuarios SET ultimo_acceso = now() WHERE id = $1", [id]);
  }

  async crearDesafio(usuarioId: string, tokenHash: string, expiraEn: Date): Promise<void> {
    await this.db.query("DELETE FROM desafios_2fa WHERE expira_en <= now() OR usuario_id = $1", [
      usuarioId,
    ]);
    await this.db.query(
      "INSERT INTO desafios_2fa (usuario_id, token_hash, expira_en) VALUES ($1, $2, $3)",
      [usuarioId, tokenHash, expiraEn],
    );
  }

  async desafio(tokenHash: string): Promise<DesafioFila | null> {
    const { rows } = await this.db.query<DesafioFila>(
      `SELECT d.id, d.usuario_id AS "usuarioId", d.intentos, d.expira_en AS "expiraEn",
              u.totp_secret AS "secreto", u.totp_habilitado_en AS "habilitadoEn",
              u.totp_codigos AS "codigos", u.activo,
              u.pendiente_aprobacion AS "pendienteAprobacion", u.nombre
         FROM desafios_2fa d
         JOIN usuarios u ON u.id = d.usuario_id
        WHERE d.token_hash = $1`,
      [tokenHash],
    );
    return rows[0] ?? null;
  }

  async eliminarDesafioPorHash(tokenHash: string): Promise<void> {
    await this.db.query("DELETE FROM desafios_2fa WHERE token_hash = $1", [tokenHash]);
  }

  async eliminarDesafio(id: string): Promise<void> {
    await this.db.query("DELETE FROM desafios_2fa WHERE id = $1", [id]);
  }

  async eliminarDesafiosUsuario(usuarioId: string): Promise<void> {
    await this.db.query("DELETE FROM desafios_2fa WHERE usuario_id = $1", [usuarioId]);
  }

  async incrementarIntentos(id: string): Promise<void> {
    await this.db.query("UPDATE desafios_2fa SET intentos = intentos + 1 WHERE id = $1", [id]);
  }

  async cuentaPassword(usuarioId: string): Promise<{
    proveedor: string;
    passwordHash: string | null;
  } | null> {
    const { rows } = await this.db.query<{ proveedor: string; passwordHash: string | null }>(
      `SELECT proveedor, password_hash AS "passwordHash" FROM usuarios WHERE id = $1`,
      [usuarioId],
    );
    return rows[0] ?? null;
  }

  async passwordHash(usuarioId: string): Promise<string | null> {
    const { rows } = await this.db.query<{ passwordHash: string | null }>(
      `SELECT password_hash AS "passwordHash" FROM usuarios WHERE id = $1`,
      [usuarioId],
    );
    return rows[0]?.passwordHash ?? null;
  }

  async cuentaSecreto(usuarioId: string): Promise<{
    secreto: string | null;
    habilitadoEn: string | null;
    codigos: string[] | null;
  } | null> {
    const { rows } = await this.db.query<{
      secreto: string | null;
      habilitadoEn: string | null;
      codigos: string[] | null;
    }>(
      `SELECT totp_secret AS "secreto",
              totp_habilitado_en AS "habilitadoEn",
              totp_codigos AS "codigos"
         FROM usuarios WHERE id = $1`,
      [usuarioId],
    );
    return rows[0] ?? null;
  }

  async guardarCodigos(usuarioId: string, codigos: string[]): Promise<void> {
    await this.db.query("UPDATE usuarios SET totp_codigos = $2 WHERE id = $1", [
      usuarioId,
      codigos,
    ]);
  }

  async google(googleId: string, email: string): Promise<{
    id: string;
    activo: boolean;
    pendienteAprobacion: boolean;
  } | null> {
    const { rows } = await this.db.query<{
      id: string;
      activo: boolean;
      pendienteAprobacion: boolean;
    }>(
      `SELECT id, activo, pendiente_aprobacion AS "pendienteAprobacion"
         FROM usuarios
        WHERE google_id = $1 OR lower(email) = lower($2)
        LIMIT 1`,
      [googleId, email],
    );
    return rows[0] ?? null;
  }

  async vincularGoogle(id: string, googleId: string, nombre: string, fotoUrl: string | null): Promise<{ id: string }> {
    const { rows } = await this.db.query<{ id: string }>(
      `UPDATE usuarios
          SET google_id = COALESCE(google_id, $2),
              nombre = CASE WHEN perfil_editado THEN nombre ELSE $3 END,
              foto_url = CASE WHEN perfil_editado THEN foto_url ELSE $4 END
        WHERE id = $1
        RETURNING id`,
      [id, googleId, nombre, fotoUrl],
    );
    return rows[0];
  }

  async solicitudGoogle(perfil: { email: string; nombre: string; fotoUrl: string | null; googleId: string }): Promise<void> {
    await this.db.query(
      `INSERT INTO usuarios
         (email, nombre, foto_url, proveedor, google_id, rol, activo, pendiente_aprobacion)
       VALUES ($1, $2, $3, 'google', $4, 'usuario', false, true)`,
      [perfil.email, perfil.nombre, perfil.fotoUrl, perfil.googleId],
    );
  }

  async totpActivo(usuarioId: string): Promise<boolean> {
    const { rows } = await this.db.query<{ habilitado: boolean }>(
      `SELECT (totp_habilitado_en IS NOT NULL) AS habilitado FROM usuarios WHERE id = $1`,
      [usuarioId],
    );
    return Boolean(rows[0]?.habilitado);
  }

  async actualizarPerfil(
    usuarioId: string,
    datos: { nombre: string; fotoUrl: string | null; telefono: string | null | undefined; whatsappOptIn: boolean | undefined },
  ): Promise<UsuarioSesion> {
    const { rows } = await this.db.query<UsuarioSesion>(
      `UPDATE usuarios
          SET nombre = $2,
              foto_url = $3,
              telefono = CASE WHEN $4 THEN $5 ELSE telefono END,
              whatsapp_opt_in = COALESCE($6, whatsapp_opt_in),
              perfil_editado = true
        WHERE id = $1
        RETURNING ${CAMPOS_USUARIO}`,
      [
        usuarioId,
        datos.nombre,
        datos.fotoUrl,
        datos.telefono !== undefined,
        datos.telefono ?? null,
        datos.whatsappOptIn ?? null,
      ],
    );
    return rows[0];
  }

  async actualizarEmail(usuarioId: string, email: string): Promise<UsuarioSesion> {
    const { rows } = await this.db.query<UsuarioSesion>(
      `UPDATE usuarios SET email = $2 WHERE id = $1 RETURNING ${CAMPOS_USUARIO}`,
      [usuarioId, email],
    ).catch((e: { code?: string }) => {
      if (e.code === "23505") throw new HttpError(409, "Ya existe una cuenta con ese correo.");
      throw e;
    });
    return rows[0];
  }

  async actualizarPassword(usuarioId: string, hash: string): Promise<void> {
    await this.db.query(`UPDATE usuarios SET password_hash = $2 WHERE id = $1`, [usuarioId, hash]);
  }

  async estado2fa(usuarioId: string): Promise<{ habilitado: boolean; codigosRestantes: number } | null> {
    const { rows } = await this.db.query<{ habilitado: boolean; codigosRestantes: number }>(
      `SELECT (totp_habilitado_en IS NOT NULL) AS habilitado,
              COALESCE(cardinality(totp_codigos), 0) AS "codigosRestantes"
         FROM usuarios WHERE id = $1`,
      [usuarioId],
    );
    return rows[0] ?? null;
  }

  async guardarSecretoPendiente(usuarioId: string, secreto: string): Promise<void> {
    await this.db.query(
      "UPDATE usuarios SET totp_secret = $2, totp_codigos = NULL WHERE id = $1",
      [usuarioId, secreto],
    );
  }

  async cuentaActivacion(usuarioId: string): Promise<{ secreto: string | null; habilitado: boolean } | null> {
    const { rows } = await this.db.query<{ secreto: string | null; habilitado: boolean }>(
      `SELECT totp_secret AS secreto, (totp_habilitado_en IS NOT NULL) AS habilitado
         FROM usuarios WHERE id = $1`,
      [usuarioId],
    );
    return rows[0] ?? null;
  }

  async activarTotp(usuarioId: string, codigos: string[]): Promise<void> {
    await this.db.query(
      `UPDATE usuarios
          SET totp_habilitado_en = now(), totp_codigos = $2
        WHERE id = $1`,
      [usuarioId, codigos],
    );
  }

  async desactivarTotp(usuarioId: string): Promise<void> {
    await this.db.query(
      `UPDATE usuarios
          SET totp_secret = NULL, totp_habilitado_en = NULL, totp_codigos = NULL
        WHERE id = $1`,
      [usuarioId],
    );
  }
}
