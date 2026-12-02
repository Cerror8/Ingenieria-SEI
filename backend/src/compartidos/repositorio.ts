import { pool, type Db } from "../db.js";
import { CAMPOS_DOCUMENTO, ORDEN_DOCUMENTOS } from "../documentos/modelos.js";

type Consulta = Db | typeof pool;

export type ProyectoCompartido = {
  id: string;
  nombre: string;
  liderId: string | null;
  estructura: string | null;
};

export type FilaCompartido = {
  id: string;
  proyectoId: string;
  carpeta: string;
  etiqueta: string;
  tokenUltimos: string;
  permiteSubida: boolean;
  expiraEn: Date | null;
  revocadoEn: Date | null;
  ultimoAccesoEn: Date | null;
  creadoPor: string;
  creadoEn: Date;
  accesos: number;
  subidas: number;
};

export type FilaCompartidoPublica = FilaCompartido & {
  tokenHash: string;
  proyectoNombre: string;
  liderId: string | null;
  estructura: string | null;
};

export type DocumentoCompartido = {
  id: string;
  nombre: string;
  tipo: string;
  carpeta: string | null;
  version: string;
  fecha: string;
  estado: string;
  fechaDocumento: string | null;
  numeroDocumento: string | null;
  archivoNombre: string | null;
  archivoMime: string | null;
  archivoTamano: number | null;
};

export type ArchivoCompartido = {
  ruta: string | null;
  nombre: string;
  mime: string | null;
};

export type AccesoCompartido = {
  accion: string;
  detalle: string;
  ip: string;
  agente: string;
  creadoEn: Date;
};

const CAMPOS_COMPARTIDO = `
  c.id, c.proyecto_id AS "proyectoId", c.carpeta, c.etiqueta,
  c.token_ultimos AS "tokenUltimos", c.permite_subida AS "permiteSubida",
  c.expira_en AS "expiraEn", c.revocado_en AS "revocadoEn",
  c.ultimo_acceso_en AS "ultimoAccesoEn", c.creado_por AS "creadoPor",
  c.creado_en AS "creadoEn",
  (SELECT count(*) FROM carpeta_compartidos_accesos a WHERE a.compartido_id = c.id) AS "accesos",
  (SELECT count(*) FROM carpeta_compartidos_accesos a
    WHERE a.compartido_id = c.id AND a.accion = 'Subida') AS "subidas"
`;

const CONDICION_CARPETA = `(d.carpeta = $2 OR left(d.carpeta, length($2) + 1) = $2 || '/')`;

export class CompartidosRepositorio {
  constructor(private readonly db: Consulta = pool) {}

  async proyecto(proyectoId: string): Promise<ProyectoCompartido | null> {
    const { rows } = await this.db.query<ProyectoCompartido>(
      `SELECT id, nombre, lider_id AS "liderId", estructura
         FROM proyectos WHERE id = $1`,
      [proyectoId],
    );
    return rows[0] ?? null;
  }

  async crear(fila: {
    proyectoId: string;
    carpeta: string;
    etiqueta: string;
    tokenHash: string;
    tokenUltimos: string;
    permiteSubida: boolean;
    expiraEn: Date | null;
    creadoPor: string;
  }): Promise<FilaCompartido> {
    const { rows } = await this.db.query(
      `INSERT INTO carpeta_compartidos
         (proyecto_id, carpeta, etiqueta, token_hash, token_ultimos,
          permite_subida, expira_en, creado_por)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id`,
      [
        fila.proyectoId,
        fila.carpeta,
        fila.etiqueta,
        fila.tokenHash,
        fila.tokenUltimos,
        fila.permiteSubida,
        fila.expiraEn,
        fila.creadoPor,
      ],
    );
    const creado = await this.obtener(rows[0].id);
    return creado!;
  }

  async obtener(id: string): Promise<FilaCompartido | null> {
    const { rows } = await this.db.query<FilaCompartido>(
      `SELECT ${CAMPOS_COMPARTIDO}
         FROM carpeta_compartidos c
        WHERE c.id = $1`,
      [id],
    );
    return rows[0] ?? null;
  }

  async listar(proyectoId: string, carpeta: string | null): Promise<FilaCompartido[]> {
    const valores: string[] = [proyectoId];
    let filtro = "c.proyecto_id = $1";
    if (carpeta) {
      valores.push(carpeta);
      filtro += " AND c.carpeta = $2";
    }
    const { rows } = await this.db.query<FilaCompartido>(
      `SELECT ${CAMPOS_COMPARTIDO}
         FROM carpeta_compartidos c
        WHERE ${filtro}
        ORDER BY c.creado_en DESC`,
      valores,
    );
    return rows;
  }

  async porTokenHash(tokenHash: string): Promise<FilaCompartidoPublica | null> {
    const { rows } = await this.db.query<FilaCompartidoPublica>(
      `SELECT ${CAMPOS_COMPARTIDO}, c.token_hash AS "tokenHash",
              p.nombre AS "proyectoNombre", p.lider_id AS "liderId", p.estructura
         FROM carpeta_compartidos c
         JOIN proyectos p ON p.id = c.proyecto_id
        WHERE c.token_hash = $1`,
      [tokenHash],
    );
    return rows[0] ?? null;
  }

  async gestion(id: string): Promise<{ id: string; proyectoId: string; liderId: string | null; etiqueta: string } | null> {
    const { rows } = await this.db.query<{
      id: string;
      proyectoId: string;
      liderId: string | null;
      etiqueta: string;
    }>(
      `SELECT c.id, c.proyecto_id AS "proyectoId", p.lider_id AS "liderId", c.etiqueta
         FROM carpeta_compartidos c
         JOIN proyectos p ON p.id = c.proyecto_id
        WHERE c.id = $1`,
      [id],
    );
    return rows[0] ?? null;
  }

  async revocar(id: string) {
    await this.db.query(
      `UPDATE carpeta_compartidos
          SET revocado_en = now(), actualizado_en = now()
        WHERE id = $1`,
      [id],
    );
  }

  async documentos(proyectoId: string, carpeta: string): Promise<DocumentoCompartido[]> {
    const { rows } = await this.db.query<DocumentoCompartido>(
      `SELECT ${CAMPOS_DOCUMENTO}
         FROM documentos d
        WHERE d.proyecto_id = $1 AND ${CONDICION_CARPETA}
        ORDER BY ${ORDEN_DOCUMENTOS}`,
      [proyectoId, carpeta],
    );
    return rows;
  }

  async archivo(proyectoId: string, carpeta: string, documentoId: string): Promise<ArchivoCompartido | null> {
    const { rows } = await this.db.query<ArchivoCompartido>(
      `SELECT d.archivo_ruta AS ruta, d.archivo_nombre AS nombre, d.archivo_mime AS mime
         FROM documentos d
        WHERE d.id = $1 AND d.proyecto_id = $3 AND ${CONDICION_CARPETA}`,
      [documentoId, carpeta, proyectoId],
    );
    return rows[0] ?? null;
  }

  async tocarAcceso(id: string) {
    await this.db.query(
      `UPDATE carpeta_compartidos SET ultimo_acceso_en = now() WHERE id = $1`,
      [id],
    );
  }

  async registrarAcceso(
    compartidoId: string,
    accion: "Acceso" | "Descarga" | "Subida",
    detalle: string,
    solicitud: { ip: string; agente: string },
  ) {
    await this.db.query(
      `INSERT INTO carpeta_compartidos_accesos (compartido_id, accion, detalle, ip, agente)
       VALUES ($1, $2, $3, $4, $5)`,
      [compartidoId, accion, detalle.slice(0, 255), solicitud.ip.slice(0, 80), solicitud.agente.slice(0, 300)],
    );
  }

  async accesos(compartidoId: string, limite = 100): Promise<AccesoCompartido[]> {
    const { rows } = await this.db.query<AccesoCompartido>(
      `SELECT accion, detalle, ip, agente, creado_en AS "creadoEn"
         FROM carpeta_compartidos_accesos
        WHERE compartido_id = $1
        ORDER BY creado_en DESC
        LIMIT $2`,
      [compartidoId, limite],
    );
    return rows;
  }
}
