import { pool, type Db } from "../db.js";
import type { CambiosContacto, ContactoExterno, DatosContacto } from "./modelos.js";

type Consulta = Db | typeof pool;

const CAMPOS = `
  id, nombre, email, organizacion, activo,
  creado_por AS "creadoPor", creado_en AS "creadoEn"
`;

export class ContactosRepositorio {
  constructor(private readonly db: Consulta = pool) {}

  async listar(busca: string): Promise<ContactoExterno[]> {
    const { rows } = await this.db.query<ContactoExterno>(
      `SELECT ${CAMPOS}
         FROM contactos_externos
        WHERE ($1 = '' OR nombre ILIKE '%' || $1 || '%' OR email ILIKE '%' || $1 || '%'
               OR organizacion ILIKE '%' || $1 || '%')
        ORDER BY activo DESC, nombre`,
      [busca],
    );
    return rows;
  }

  async existeEmail(email: string, exceptoId?: string): Promise<boolean> {
    const { rows } = exceptoId
      ? await this.db.query(
          "SELECT 1 FROM contactos_externos WHERE lower(email) = lower($1) AND id <> $2",
          [email, exceptoId],
        )
      : await this.db.query("SELECT 1 FROM contactos_externos WHERE lower(email) = lower($1)", [
          email,
        ]);
    return Boolean(rows[0]);
  }

  async crear(datos: DatosContacto, creadoPor: string): Promise<ContactoExterno> {
    const { rows } = await this.db.query<ContactoExterno>(
      `INSERT INTO contactos_externos (nombre, email, organizacion, creado_por)
       VALUES ($1, $2, $3, $4)
       RETURNING ${CAMPOS}`,
      [datos.nombre, datos.email, datos.organizacion, creadoPor],
    );
    return rows[0];
  }

  async buscar(id: string): Promise<{ nombre: string; email: string } | null> {
    const { rows } = await this.db.query<{ nombre: string; email: string }>(
      "SELECT nombre, email FROM contactos_externos WHERE id = $1",
      [id],
    );
    return rows[0] ?? null;
  }

  async actualizar(id: string, datos: CambiosContacto): Promise<ContactoExterno | null> {
    const { rows } = await this.db.query<ContactoExterno>(
      `UPDATE contactos_externos
          SET nombre = COALESCE($2, nombre),
              email = COALESCE($3, email),
              organizacion = COALESCE($4, organizacion),
              activo = COALESCE($5, activo),
              actualizado_en = now()
        WHERE id = $1
        RETURNING ${CAMPOS}`,
      [id, datos.nombre, datos.email, datos.organizacion, datos.activo],
    );
    return rows[0] ?? null;
  }

  async sincronizarResponsableEdt(id: string, nombre: string | null): Promise<void> {
    await this.db.query(
      `UPDATE edt_actividades
          SET responsable = $2::text
        WHERE contacto_externo_id = $1 AND $2::text IS NOT NULL`,
      [id, nombre],
    );
  }
}
