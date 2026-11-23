import { pool, type Db } from "../db.js";
import { HttpError } from "../http.js";
import {
  CAMPOS_USUARIO,
  CAMPOS_USUARIO_EDITADO,
  type UsuarioAsignable,
  type UsuarioBase,
  type UsuarioFila,
  type UsuarioListado,
} from "./modelos.js";

type Consulta = Db | typeof pool;

export class UsuariosRepositorio {
  constructor(private readonly db: Consulta = pool) {}

  async asignables(): Promise<UsuarioAsignable[]> {
    const { rows } = await this.db.query<UsuarioAsignable>(
      `SELECT id, nombre, foto_url AS "fotoUrl", rol
         FROM usuarios
        WHERE activo = true
        ORDER BY nombre`,
    );
    return rows;
  }

  async listar(): Promise<UsuarioListado[]> {
    const { rows } = await this.db.query<UsuarioListado>(
      `SELECT ${CAMPOS_USUARIO},
              COUNT(t.id)::int AS "tareasAsignadas",
              COUNT(t.id) FILTER (WHERE t.columna = 'completado')::int AS "tareasCompletadas"
         FROM usuarios u
         LEFT JOIN tareas_tablero t ON t.responsable_id = u.id
        GROUP BY u.id
        ORDER BY u.pendiente_aprobacion DESC, u.rol, u.nombre`,
    );
    return rows;
  }

  async crear(email: string, nombre: string, passwordHash: string, rol: string): Promise<UsuarioFila> {
    const { rows } = await this.db
      .query<UsuarioFila>(
        `INSERT INTO usuarios (email, nombre, proveedor, password_hash, rol)
         VALUES ($1, $2, 'local', $3, $4)
         RETURNING ${CAMPOS_USUARIO_EDITADO}`,
        [email, nombre, passwordHash, rol],
      )
      .catch((e: { code?: string }) => {
        if (e.code === "23505") throw new HttpError(409, "Ya existe un usuario con ese correo.");
        throw e;
      });
    return rows[0];
  }

  async actual(id: string): Promise<UsuarioBase | null> {
    const { rows } = await this.db.query<UsuarioBase>(
      `SELECT id, email, nombre, foto_url AS "fotoUrl", proveedor, rol, activo
         FROM usuarios WHERE id = $1`,
      [id],
    );
    return rows[0] ?? null;
  }

  async otrosAdminsActivos(id: string): Promise<number> {
    const { rows } = await this.db.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
         FROM usuarios
        WHERE rol = 'admin' AND activo = true AND id <> $1`,
      [id],
    );
    return rows[0]?.total ?? 0;
  }

  async actualizar(
    id: string,
    datos: { nombre?: string; rol?: string; activo?: boolean },
  ): Promise<UsuarioFila> {
    const { rows } = await this.db.query<UsuarioFila>(
      `UPDATE usuarios
          SET nombre = COALESCE($2, nombre),
              rol = COALESCE($3, rol),
              activo = COALESCE($4, activo),
              pendiente_aprobacion = CASE WHEN $4::boolean THEN false ELSE pendiente_aprobacion END
        WHERE id = $1
        RETURNING ${CAMPOS_USUARIO_EDITADO}`,
      [id, datos.nombre ?? null, datos.rol ?? null, datos.activo ?? null],
    );
    return rows[0];
  }

  async solicitud(id: string): Promise<UsuarioFila | null> {
    const { rows } = await this.db.query<UsuarioFila>(
      `SELECT id, email, nombre, foto_url AS "fotoUrl", proveedor, rol, activo,
              pendiente_aprobacion AS "pendienteAprobacion",
              ultimo_acceso AS "ultimoAcceso", creado_en AS "creadoEn"
         FROM usuarios
        WHERE id = $1 AND pendiente_aprobacion = true`,
      [id],
    );
    return rows[0] ?? null;
  }

  async aprobar(id: string, rol: string): Promise<UsuarioFila> {
    const { rows } = await this.db.query<UsuarioFila>(
      `UPDATE usuarios
          SET activo = true, pendiente_aprobacion = false, rol = $2
        WHERE id = $1
        RETURNING ${CAMPOS_USUARIO_EDITADO}`,
      [id, rol],
    );
    return rows[0];
  }

  async restablecerTotp(id: string): Promise<{ nombre: string } | null> {
    const { rows } = await this.db.query<{ nombre: string }>(
      `UPDATE usuarios
          SET totp_secret = NULL, totp_habilitado_en = NULL, totp_codigos = NULL
        WHERE id = $1
        RETURNING nombre`,
      [id],
    );
    return rows[0] ?? null;
  }

  async limpiarDesafios(id: string): Promise<void> {
    await this.db.query("DELETE FROM desafios_2fa WHERE usuario_id = $1", [id]);
  }

  async eliminarSolicitud(id: string): Promise<{ nombre: string; email: string } | null> {
    const { rows } = await this.db.query<{ nombre: string; email: string }>(
      `DELETE FROM usuarios
        WHERE id = $1 AND pendiente_aprobacion = true
        RETURNING nombre, email`,
      [id],
    );
    return rows[0] ?? null;
  }
}
