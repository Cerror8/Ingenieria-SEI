import { pool, type Db } from "../db.js";
import { RAICES, type RaizPersonal } from "./modelos.js";

type Consulta = Db | typeof pool;

export type CarpetaPersonal = {
  id: string;
  raiz: RaizPersonal;
  nombre: string;
  ruta: string;
  creadoEn: Date;
  archivos: number;
};

export type ArchivoPersonal = {
  id: string;
  carpetaId: string;
  nombre: string;
  archivoNombre: string | null;
  archivoRuta: string;
  archivoMime: string | null;
  archivoTamano: number | null;
  fechaDocumento?: string | null;
  creadoEn: Date;
};

export class PersonalRepositorio {
  constructor(private readonly db: Consulta = pool) {}

  async asegurarRaices(usuarioId: string) {
    for (const raiz of RAICES) {
      await this.db.query(
        `INSERT INTO personal_carpetas (usuario_id, raiz, nombre, ruta)
         VALUES ($1, $2, '', '')
         ON CONFLICT (usuario_id, raiz, ruta) DO NOTHING`,
        [usuarioId, raiz],
      );
    }
  }

  async listarCarpetas(usuarioId: string): Promise<CarpetaPersonal[]> {
    const { rows } = await this.db.query<CarpetaPersonal>(
      `SELECT c.id, c.raiz, c.nombre, c.ruta, c.creado_en AS "creadoEn",
              (SELECT count(*) FROM personal_archivos a WHERE a.carpeta_id = c.id) AS archivos
         FROM personal_carpetas c
        WHERE c.usuario_id = $1
        ORDER BY c.raiz, c.ruta`,
      [usuarioId],
    );
    return rows;
  }

  async listarArchivos(usuarioId: string): Promise<ArchivoPersonal[]> {
    const { rows } = await this.db.query<ArchivoPersonal>(
      `SELECT id, carpeta_id AS "carpetaId", nombre, archivo_nombre AS "archivoNombre",
              archivo_ruta AS "archivoRuta", archivo_mime AS "archivoMime",
              archivo_tamano AS "archivoTamano", creado_en AS "creadoEn",
              to_char(fecha_documento, 'YYYY-MM-DD') AS "fechaDocumento"
         FROM personal_archivos
        WHERE usuario_id = $1
        ORDER BY creado_en DESC`,
      [usuarioId],
    );
    return rows;
  }

  async carpeta(usuarioId: string, id: string): Promise<CarpetaPersonal | null> {
    const { rows } = await this.db.query<CarpetaPersonal>(
      `SELECT c.id, c.raiz, c.nombre, c.ruta, c.creado_en AS "creadoEn",
              (SELECT count(*) FROM personal_archivos a WHERE a.carpeta_id = c.id) AS archivos
         FROM personal_carpetas c
        WHERE c.id = $1 AND c.usuario_id = $2`,
      [id, usuarioId],
    );
    return rows[0] ?? null;
  }

  async crearCarpeta(usuarioId: string, raiz: RaizPersonal, ruta: string, nombre: string) {
    const { rows } = await this.db.query<CarpetaPersonal>(
      `INSERT INTO personal_carpetas (usuario_id, raiz, nombre, ruta)
       VALUES ($1, $2, $3, $4)
       RETURNING id, raiz, nombre, ruta, creado_en AS "creadoEn", 0 AS archivos`,
      [usuarioId, raiz, nombre, ruta],
    );
    return rows[0];
  }

  async carpetasEnRuta(usuarioId: string, raiz: RaizPersonal, ruta: string) {
    const { rows } = await this.db.query<{ id: string; ruta: string }>(
      `SELECT id, ruta FROM personal_carpetas
        WHERE usuario_id = $1 AND raiz = $2
          AND (ruta = $3 OR left(ruta, length($3) + 1) = $3 || '/')`,
      [usuarioId, raiz, ruta],
    );
    return rows;
  }

  async archivosEnCarpetas(usuarioId: string, ids: string[]) {
    if (!ids.length) return [];
    const { rows } = await this.db.query<{ id: string; archivoRuta: string }>(
      `SELECT id, archivo_ruta AS "archivoRuta"
         FROM personal_archivos
        WHERE usuario_id = $1 AND carpeta_id = ANY($2::uuid[])`,
      [usuarioId, ids],
    );
    return rows;
  }

  async insertarArchivo(fila: {
    usuarioId: string;
    carpetaId: string;
    nombre: string;
    archivoNombre: string;
    archivoRuta: string;
    archivoMime: string | null;
    archivoTamano: number;
    fechaDocumento: string;
  }): Promise<ArchivoPersonal> {
    const { rows } = await this.db.query<ArchivoPersonal>(
      `INSERT INTO personal_archivos
         (usuario_id, carpeta_id, nombre, archivo_nombre, archivo_ruta, archivo_mime, archivo_tamano, fecha_documento)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date)
       RETURNING id, carpeta_id AS "carpetaId", nombre, archivo_nombre AS "archivoNombre",
                 archivo_ruta AS "archivoRuta", archivo_mime AS "archivoMime",
                 archivo_tamano AS "archivoTamano", creado_en AS "creadoEn",
                 to_char(fecha_documento, 'YYYY-MM-DD') AS "fechaDocumento"`,
      [
        fila.usuarioId,
        fila.carpetaId,
        fila.nombre,
        fila.archivoNombre,
        fila.archivoRuta,
        fila.archivoMime,
        fila.archivoTamano,
        fila.fechaDocumento,
      ],
    );
    return rows[0];
  }

  async archivo(usuarioId: string, id: string): Promise<ArchivoPersonal | null> {
    const { rows } = await this.db.query<ArchivoPersonal>(
      `SELECT id, carpeta_id AS "carpetaId", nombre, archivo_nombre AS "archivoNombre",
              archivo_ruta AS "archivoRuta", archivo_mime AS "archivoMime",
              archivo_tamano AS "archivoTamano", creado_en AS "creadoEn",
              to_char(fecha_documento, 'YYYY-MM-DD') AS "fechaDocumento"
         FROM personal_archivos
        WHERE id = $1 AND usuario_id = $2`,
      [id, usuarioId],
    );
    return rows[0] ?? null;
  }

  async eliminarArchivo(usuarioId: string, id: string) {
    await this.db.query(
      "DELETE FROM personal_archivos WHERE id = $1 AND usuario_id = $2",
      [id, usuarioId],
    );
  }

  async eliminarCarpeta(usuarioId: string, raiz: RaizPersonal, ruta: string) {
    await this.db.query(
      `DELETE FROM personal_carpetas
        WHERE usuario_id = $1 AND raiz = $2
          AND (ruta = $3 OR left(ruta, length($3) + 1) = $3 || '/')`,
      [usuarioId, raiz, ruta],
    );
  }
}
