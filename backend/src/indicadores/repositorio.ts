import { pool, type Db } from "../db.js";
import {
  ACCIONES_AUDITORIA,
  CAMPOS_INDICADOR,
  type FilaIndicador,
  type OrigenIndicador,
} from "./modelos.js";

type Consulta = Db | typeof pool;

export type FilaParaCrear = {
  id: string;
  nombre: string;
  meta: string;
  avance: string;
  cumplimiento: number;
  estado: string;
  responsable: string;
  fecha: string;
  proyectoId: string;
  origen: OrigenIndicador;
  faseId: string | null;
};

export type FilaParaActualizar = {
  nombre: string | null;
  meta: string | null;
  avance: string | null;
  cumplimiento: number | null;
  estado: string | null;
  responsable: string | null;
  fecha: string | null;
  origen: OrigenIndicador;
  faseId: string | null;
};

export class IndicadoresRepositorio {
  constructor(private readonly db: Consulta = pool) {}

  async listar(proyectoId: string | null): Promise<FilaIndicador[]> {
    const { rows } = proyectoId
      ? await this.db.query<FilaIndicador>(
          `SELECT ${CAMPOS_INDICADOR} FROM indicadores WHERE proyecto_id = $1 ORDER BY creado_en, id`,
          [proyectoId],
        )
      : await this.db.query<FilaIndicador>(
          `SELECT ${CAMPOS_INDICADOR} FROM indicadores ORDER BY creado_en, id`,
        );
    return rows;
  }

  async proyectoExiste(proyectoId: string): Promise<boolean> {
    const { rows } = await this.db.query("SELECT 1 FROM proyectos WHERE id = $1", [proyectoId]);
    return Boolean(rows[0]);
  }

  async fasePertenece(proyectoId: string, faseId: string): Promise<boolean> {
    const { rows } = await this.db.query(
      "SELECT 1 FROM edt_fases WHERE id = $1 AND proyecto_id = $2",
      [faseId, proyectoId],
    );
    return Boolean(rows[0]);
  }

  async actividadesPertenecientes(
    proyectoId: string,
    faseId: string,
    actividadesIds: string[],
  ): Promise<number> {
    const { rows } = await this.db.query<{ total: number }>(
      `SELECT COUNT(DISTINCT id)::int AS total
         FROM edt_actividades
        WHERE id = ANY($1::uuid[]) AND proyecto_id = $2 AND fase_id = $3`,
      [actividadesIds, proyectoId, faseId],
    );
    return rows[0]?.total ?? 0;
  }

  async crear(fila: FilaParaCrear): Promise<void> {
    await this.db.query(
      `INSERT INTO indicadores
         (id, nombre, meta, avance, cumplimiento, estado, responsable, fecha, proyecto_id, origen, edt_fase_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9, $10, $11)`,
      [
        fila.id,
        fila.nombre,
        fila.meta,
        fila.avance,
        fila.cumplimiento,
        fila.estado,
        fila.responsable,
        fila.fecha,
        fila.proyectoId,
        fila.origen,
        fila.faseId,
      ],
    );
  }

  async ligarActividades(indicadorId: string, actividadesIds: string[]): Promise<void> {
    if (!actividadesIds.length) return;
    await this.db.query(
      `INSERT INTO indicadores_actividades (indicador_id, actividad_id)
       SELECT $1, unnest($2::uuid[])`,
      [indicadorId, actividadesIds],
    );
  }

  async reemplazarActividades(indicadorId: string, actividadesIds: string[]): Promise<void> {
    await this.db.query("DELETE FROM indicadores_actividades WHERE indicador_id = $1", [indicadorId]);
    await this.ligarActividades(indicadorId, actividadesIds);
  }

  async obtener(id: string, paraActualizar = false): Promise<FilaIndicador | null> {
    const { rows } = await this.db.query<FilaIndicador>(
      `SELECT ${CAMPOS_INDICADOR} FROM indicadores WHERE id = $1${paraActualizar ? " FOR UPDATE" : ""}`,
      [id],
    );
    return rows[0] ?? null;
  }

  async actualizar(id: string, fila: FilaParaActualizar): Promise<void> {
    await this.db.query(
      `UPDATE indicadores SET
         nombre = COALESCE($2, nombre),
         meta = COALESCE($3, meta),
         avance = COALESCE($4, avance),
         cumplimiento = COALESCE($5, cumplimiento),
         estado = COALESCE($6, estado),
         responsable = COALESCE($7, responsable),
         fecha = COALESCE($8::date, fecha),
         origen = $9,
         edt_fase_id = $10
       WHERE id = $1`,
      [
        id,
        fila.nombre,
        fila.meta,
        fila.avance,
        fila.cumplimiento,
        fila.estado,
        fila.responsable,
        fila.fecha,
        fila.origen,
        fila.faseId,
      ],
    );
  }

  async eliminar(id: string): Promise<void> {
    await this.db.query("DELETE FROM indicadores WHERE id = $1", [id]);
  }

  /** La auditoría se escribe con la misma conexión para que comparta la transacción. */
  async auditar(
    accion: (typeof ACCIONES_AUDITORIA)[keyof typeof ACCIONES_AUDITORIA],
    usuario: string,
    proyectoId: string,
    previo: string,
    nuevo: string,
  ): Promise<void> {
    await this.db.query(
      `INSERT INTO auditoria (usuario, accion, entidad, registro, valor_previo, valor_nuevo)
       VALUES ($1, $2, 'Indicador', $3, $4, $5)`,
      [usuario, accion, proyectoId, previo, nuevo],
    );
  }
}
