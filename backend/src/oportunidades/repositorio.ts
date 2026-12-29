import { pool, type Db } from "../db.js";
import { puede, ROLES } from "../auth/permisos.js";
import type { ProcesoSecop } from "../lib/secop.js";
import {
  CONFIGURACION_INICIAL,
  TAMANO_PAGINA,
  type AnalisisIA,
  type ConfiguracionOportunidades,
  type Decision,
  type FiltrosListado,
  type Oportunidad,
} from "./modelos.js";

type Consulta = Db | typeof pool;

/** Un proceso está abierto si no tiene estado final y su plazo de ofertas no ha vencido. */
const ABIERTA_SQL = `(
  o.estado !~* '(adjudicado|cancelado|desierto|terminado|celebrado|borrador)'
  AND (o.fecha_cierre IS NULL OR o.fecha_cierre > now())
)`;

const CAMPOS = `
  o.id, o.referencia, o.entidad, o.departamento, o.ciudad, o.objeto, o.descripcion,
  o.modalidad, o.tipo_contrato AS "tipoContrato", o.estado, o.precio_base::float8 AS "precioBase",
  o.duracion, o.fecha_publicacion AS "fechaPublicacion", o.fecha_cierre AS "fechaCierre",
  o.url, o.detectado_en AS "detectadoEn", o.decision, o.decision_por AS "decisionPor", o.nota,
  o.ia_puntaje AS "iaPuntaje", o.ia_analisis AS "iaAnalisis", o.ia_en AS "iaEn",
  ${ABIERTA_SQL} AS abierta
`;

export type ResumenOportunidades = {
  abiertas: number;
  nuevasHoy: number;
  cierranPronto: number;
  vamosAOfertar: number;
};

export class OportunidadesRepositorio {
  constructor(private readonly db: Consulta = pool) {}

  async configuracion(): Promise<ConfiguracionOportunidades & { ultimaSincronizacion: string | null }> {
    const { rows } = await this.db.query<{
      tipos: string[];
      departamentos: string[];
      palabras_clave: string[];
      excluir: string[];
      incluir_otros: boolean;
      ultima_sync: string | null;
    }>(
      `SELECT tipos, departamentos, palabras_clave, excluir, incluir_otros, ultima_sync
         FROM oportunidades_config WHERE id = 1`,
    );
    const fila = rows[0];
    if (!fila) return { ...CONFIGURACION_INICIAL, ultimaSincronizacion: null };
    return {
      tipos: fila.tipos,
      departamentos: fila.departamentos,
      palabrasClave: fila.palabras_clave,
      excluir: fila.excluir,
      incluirOtrosDepartamentos: fila.incluir_otros,
      ultimaSincronizacion: fila.ultima_sync,
    };
  }

  async guardarConfiguracion(config: ConfiguracionOportunidades, usuario: string): Promise<void> {
    await this.db.query(
      `INSERT INTO oportunidades_config
         (id, tipos, departamentos, palabras_clave, excluir, incluir_otros, actualizado_por, actualizado_en)
       VALUES (1, $1, $2, $3, $4, $5, $6, now())
       ON CONFLICT (id) DO UPDATE SET
         tipos = EXCLUDED.tipos, departamentos = EXCLUDED.departamentos,
         palabras_clave = EXCLUDED.palabras_clave, excluir = EXCLUDED.excluir,
         incluir_otros = EXCLUDED.incluir_otros, actualizado_por = EXCLUDED.actualizado_por,
         actualizado_en = now()`,
      [config.tipos, config.departamentos, config.palabrasClave, config.excluir, config.incluirOtrosDepartamentos, usuario],
    );
  }

  async registrarSincronizacion(momento: Date, resultado: unknown): Promise<void> {
    const c = CONFIGURACION_INICIAL;
    await this.db.query(
      `INSERT INTO oportunidades_config (id, tipos, departamentos, palabras_clave, excluir, incluir_otros, ultima_sync, ultimo_resultado)
       VALUES (1, $1, $2, $3, $4, $5, $6, $7::jsonb)
       ON CONFLICT (id) DO UPDATE SET ultima_sync = EXCLUDED.ultima_sync, ultimo_resultado = EXCLUDED.ultimo_resultado`,
      [c.tipos, c.departamentos, c.palabrasClave, c.excluir, c.incluirOtrosDepartamentos, momento, JSON.stringify(resultado)],
    );
  }

  /** Inserta o actualiza procesos; devuelve los ids que no existían antes. */
  async guardarProcesos(procesos: ProcesoSecop[]): Promise<string[]> {
    const nuevos: string[] = [];
    for (const p of procesos) {
      const { rows } = await this.db.query<{ id: string; insertado: boolean }>(
        `INSERT INTO oportunidades_secop
           (id, referencia, entidad, nit_entidad, departamento, ciudad, objeto, descripcion, modalidad,
            tipo_contrato, fase, estado, estado_apertura, precio_base, duracion, fecha_publicacion,
            fecha_ultima_publicacion, fecha_cierre, categoria, url)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
         ON CONFLICT (id) DO UPDATE SET
           referencia = EXCLUDED.referencia, entidad = EXCLUDED.entidad, objeto = EXCLUDED.objeto,
           descripcion = EXCLUDED.descripcion, modalidad = EXCLUDED.modalidad, fase = EXCLUDED.fase,
           estado = EXCLUDED.estado, estado_apertura = EXCLUDED.estado_apertura,
           precio_base = EXCLUDED.precio_base, duracion = EXCLUDED.duracion,
           fecha_ultima_publicacion = EXCLUDED.fecha_ultima_publicacion,
           fecha_cierre = EXCLUDED.fecha_cierre, url = EXCLUDED.url, actualizado_en = now()
         RETURNING id, (xmax = 0) AS insertado`,
        [
          p.id, p.referencia, p.entidad, p.nitEntidad, p.departamento, p.ciudad, p.objeto, p.descripcion,
          p.modalidad, p.tipoContrato, p.fase, p.estado, p.estadoApertura, p.precioBase, p.duracion,
          p.fechaPublicacion, p.fechaUltimaPublicacion, p.fechaCierre, p.categoria, p.url,
        ],
      );
      if (rows[0]?.insertado) nuevos.push(rows[0].id);
    }
    return nuevos;
  }

  async listar(filtros: FiltrosListado): Promise<{ oportunidades: Oportunidad[]; total: number }> {
    const condiciones: string[] = [];
    const valores: unknown[] = [];
    const agregar = (sql: string, valor: unknown) => {
      valores.push(valor);
      condiciones.push(sql.replace("$?", `$${valores.length}`));
    };

    if (filtros.estado === "abiertas") condiciones.push(ABIERTA_SQL);
    if (filtros.decision) agregar("o.decision = $?", filtros.decision);
    if (filtros.tipo) agregar("o.tipo_contrato = $?", filtros.tipo);
    if (filtros.departamento) agregar("o.departamento = $?", filtros.departamento);
    if (filtros.q) {
      // Las cuatro columnas comparten el mismo parámetro.
      valores.push(`%${filtros.q}%`);
      const n = valores.length;
      condiciones.push(
        `(o.objeto ILIKE $${n} OR o.entidad ILIKE $${n} OR o.referencia ILIKE $${n} OR o.ciudad ILIKE $${n})`,
      );
    }

    const where = condiciones.length ? `WHERE ${condiciones.join(" AND ")}` : "";
    const { rows: conteo } = await this.db.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM oportunidades_secop o ${where}`,
      valores,
    );

    valores.push(TAMANO_PAGINA, (filtros.pagina - 1) * TAMANO_PAGINA);
    const { rows } = await this.db.query<Oportunidad>(
      `SELECT ${CAMPOS}
         FROM oportunidades_secop o
         ${where}
        ORDER BY (o.decision = 'Vamos a ofertar') DESC,
                 o.fecha_publicacion DESC NULLS LAST, o.detectado_en DESC
        LIMIT $${valores.length - 1} OFFSET $${valores.length}`,
      valores,
    );
    return { oportunidades: rows, total: conteo[0]?.total ?? 0 };
  }

  async obtener(id: string): Promise<Oportunidad | null> {
    const { rows } = await this.db.query<Oportunidad>(
      `SELECT ${CAMPOS} FROM oportunidades_secop o WHERE o.id = $1`,
      [id],
    );
    return rows[0] ?? null;
  }

  async porIds(ids: string[]): Promise<Oportunidad[]> {
    if (!ids.length) return [];
    const { rows } = await this.db.query<Oportunidad>(
      `SELECT ${CAMPOS} FROM oportunidades_secop o WHERE o.id = ANY($1::text[])
        ORDER BY o.fecha_publicacion DESC NULLS LAST`,
      [ids],
    );
    return rows;
  }

  async resumen(): Promise<ResumenOportunidades> {
    const { rows } = await this.db.query<ResumenOportunidades>(
      `SELECT count(*) FILTER (WHERE ${ABIERTA_SQL})::int AS abiertas,
              count(*) FILTER (WHERE o.detectado_en > now() - interval '24 hours')::int AS "nuevasHoy",
              count(*) FILTER (WHERE ${ABIERTA_SQL} AND o.decision <> 'Descartada'
                                 AND o.fecha_cierre <= now() + interval '3 days')::int AS "cierranPronto",
              count(*) FILTER (WHERE o.decision = 'Vamos a ofertar' AND ${ABIERTA_SQL})::int AS "vamosAOfertar"
         FROM oportunidades_secop o`,
    );
    return rows[0] ?? { abiertas: 0, nuevasHoy: 0, cierranPronto: 0, vamosAOfertar: 0 };
  }

  async valoresFiltro(): Promise<{ tipos: string[]; departamentos: string[] }> {
    const { rows } = await this.db.query<{ tipos: string[] | null; departamentos: string[] | null }>(
      `SELECT array_agg(DISTINCT tipo_contrato ORDER BY tipo_contrato) FILTER (WHERE tipo_contrato <> '') AS tipos,
              array_agg(DISTINCT departamento ORDER BY departamento) FILTER (WHERE departamento <> '') AS departamentos
         FROM oportunidades_secop`,
    );
    return { tipos: rows[0]?.tipos ?? [], departamentos: rows[0]?.departamentos ?? [] };
  }

  /** Abiertas detectadas después de `desde`, para la campana y los correos. */
  async nuevasAbiertasDesde(desde: Date | string, limite = 50): Promise<Oportunidad[]> {
    const { rows } = await this.db.query<Oportunidad>(
      `SELECT ${CAMPOS} FROM oportunidades_secop o
        WHERE o.detectado_en > $1 AND ${ABIERTA_SQL} AND o.decision <> 'Descartada'
        ORDER BY o.fecha_publicacion DESC NULLS LAST
        LIMIT $2`,
      [desde, limite],
    );
    return rows;
  }

  async cierranPronto(dias: number, limite = 20): Promise<Oportunidad[]> {
    const { rows } = await this.db.query<Oportunidad>(
      `SELECT ${CAMPOS} FROM oportunidades_secop o
        WHERE ${ABIERTA_SQL} AND o.decision <> 'Descartada'
          AND o.fecha_cierre <= now() + make_interval(days => $1)
        ORDER BY o.fecha_cierre
        LIMIT $2`,
      [dias, limite],
    );
    return rows;
  }

  async sinAnalizarRecientes(limite: number): Promise<Oportunidad[]> {
    const { rows } = await this.db.query<Oportunidad>(
      `SELECT ${CAMPOS} FROM oportunidades_secop o
        WHERE o.ia_puntaje IS NULL AND ${ABIERTA_SQL} AND o.decision <> 'Descartada'
        ORDER BY o.detectado_en DESC
        LIMIT $1`,
      [limite],
    );
    return rows;
  }

  async decidir(id: string, decision: Decision, nota: string | undefined, usuario: string): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `UPDATE oportunidades_secop
          SET decision = $2, nota = COALESCE($3, nota), decision_por = $4, decision_en = now()
        WHERE id = $1`,
      [id, decision, nota ?? null, usuario],
    );
    return (rowCount ?? 0) > 0;
  }

  async guardarAnalisis(id: string, analisis: AnalisisIA, modelo: string): Promise<void> {
    await this.db.query(
      `UPDATE oportunidades_secop
          SET ia_puntaje = $2, ia_analisis = $3::jsonb, ia_modelo = $4, ia_en = now()
        WHERE id = $1`,
      [id, analisis.puntaje, JSON.stringify(analisis), modelo],
    );
  }

  async vistoEn(usuarioId: string): Promise<string | null> {
    const { rows } = await this.db.query<{ visto_en: string }>(
      "SELECT visto_en FROM oportunidades_vistas WHERE usuario_id = $1",
      [usuarioId],
    );
    return rows[0]?.visto_en ?? null;
  }

  async marcarVisto(usuarioId: string): Promise<void> {
    await this.db.query(
      `INSERT INTO oportunidades_vistas (usuario_id, visto_en) VALUES ($1, now())
       ON CONFLICT (usuario_id) DO UPDATE SET visto_en = now()`,
      [usuarioId],
    );
  }

  /** Usuarios activos con permiso «secop» (administrador y licitador): reciben los avisos y el resumen de SECOP. */
  async usuariosActivos(): Promise<Array<{ id: string; nombre: string; email: string; rol: string }>> {
    const { rows } = await this.db.query<{ id: string; nombre: string; email: string; rol: string }>(
      `SELECT id, nombre, lower(email) AS email, rol
         FROM usuarios
        WHERE activo = true AND COALESCE(pendiente_aprobacion, false) = false
          AND rol = ANY($1::text[])
        ORDER BY nombre`,
      [ROLES.filter((rol) => puede({ rol }, "secop"))],
    );
    return rows;
  }

  /** Agenda de hoy (hora de Colombia) y tareas vencidas o que vencen hoy, por usuario. */
  async agendaDeHoy(usuarioId: string): Promise<{
    eventos: Array<{ titulo: string; fechaInicio: string; todoElDia: boolean }>;
    tareas: Array<{ titulo: string; fechaLimite: string; diasRestantes: number }>;
  }> {
    const { rows: eventos } = await this.db.query<{ titulo: string; fechaInicio: string; todoElDia: boolean }>(
      `SELECT titulo, fecha_inicio AS "fechaInicio", todo_el_dia AS "todoElDia"
         FROM eventos_calendario
        WHERE usuario_id = $1
          AND (fecha_inicio AT TIME ZONE 'America/Bogota')::date <= (now() AT TIME ZONE 'America/Bogota')::date
          AND (fecha_fin AT TIME ZONE 'America/Bogota')::date >= (now() AT TIME ZONE 'America/Bogota')::date
        ORDER BY todo_el_dia DESC, fecha_inicio
        LIMIT 15`,
      [usuarioId],
    );
    const { rows: tareas } = await this.db.query<{ titulo: string; fechaLimite: string; diasRestantes: number }>(
      `SELECT titulo, fecha_limite AS "fechaLimite",
              (fecha_limite - (now() AT TIME ZONE 'America/Bogota')::date)::int AS "diasRestantes"
         FROM tareas_tablero
        WHERE responsable_id = $1 AND columna <> 'completado' AND fecha_limite IS NOT NULL
          AND fecha_limite <= (now() AT TIME ZONE 'America/Bogota')::date
        ORDER BY fecha_limite
        LIMIT 15`,
      [usuarioId],
    );
    return { eventos, tareas };
  }
}
