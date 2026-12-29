import { pool, type Db } from "../db.js";
import { recalcularAvanceProyecto } from "../lib/avance.js";
import { calcularCurvaS, registrarCorteAvance, type CurvaS } from "../lib/curvaS.js";
import { sembrarChecklist, type TipoContrato } from "../lib/edtFases.js";
import { CAMPOS_DOCUMENTO, ORDEN_DOCUMENTOS } from "../documentos/modelos.js";
import { CAMPOS_INDICADOR } from "../indicadores/modelos.js";
import {
  CAMPOS_ACTIVIDAD,
  CAMPOS_DESEMBOLSO,
  CAMPOS_PROYECTO,
  COLUMNAS_EDITABLES,
  PROYECTO_EJEMPLO,
  type CambiosProyecto,
  type DatosDesembolso,
  type ProyectoFila,
  type Relacionados,
} from "./modelos.js";

type Consulta = Db | typeof pool;

export type FilaProyectoNueva = {
  id: string;
  nombre: string;
  linea: string;
  responsable: string;
  estado: string;
  avance: number;
  presupuesto: number;
  ejecucionPct: number;
  fechaInicio: string;
  fechaFin: string;
  dependencia: string;
  objetivo: string;
  liderId: string | null;
  estructura: string | null;
  tipoContrato: TipoContrato;
  nombreCorto: string;
  numeroContrato: string;
  organizadores: string;
  entidadContratante: string;
  entidadContratista: string;
  correoContacto: string;
  celularContacto: string;
  fechaAsignacion: string;
  creadoPor: string;
  presupuestoNegociacion: number;
  presupuestoEjecucion: number;
  presupuestoAlerta: number;
};

export type FilaActividadNueva = {
  id: string;
  proyectoId: string;
  nombre: string;
  responsable: string;
  mesInicio: number;
  mesFin: number;
  avance: number;
  estado: string;
  hito: boolean;
  faseId: string | null;
};

export type ActividadFila = {
  id: string;
  nombre: string;
  responsable: string;
  mesInicio: number;
  mesFin: number;
  avance: number;
  estado: string;
  hito: boolean;
  proyectoId: string;
  faseId: string | null;
  edtActividadId: string | null;
  fechaCumplimiento: string | null;
  faseNombre: string | null;
  faseOrden: number | null;
};

export class ProyectosRepositorio {
  constructor(private readonly db: Consulta = pool) {}

  async listar(): Promise<ProyectoFila[]> {
    const { rows } = await this.db.query<ProyectoFila>(
      `SELECT ${CAMPOS_PROYECTO} FROM proyectos ORDER BY id`,
    );
    return rows;
  }

  async listarAsignados(usuarioId: string): Promise<ProyectoFila[]> {
    const { rows } = await this.db.query<ProyectoFila>(
      `SELECT ${CAMPOS_PROYECTO} FROM proyectos
        WHERE id IN (SELECT proyecto_id FROM proyecto_miembros WHERE usuario_id = $1)
        ORDER BY id`,
      [usuarioId],
    );
    return rows;
  }

  async obtener(id: string): Promise<ProyectoFila | null> {
    const { rows } = await this.db.query<ProyectoFila>(
      `SELECT ${CAMPOS_PROYECTO} FROM proyectos WHERE id = $1`,
      [id],
    );
    return rows[0] ?? null;
  }

  async obtenerEnTx(db: Db, id: string): Promise<ProyectoFila | null> {
    const { rows } = await db.query<ProyectoFila>(
      `SELECT ${CAMPOS_PROYECTO} FROM proyectos WHERE id = $1 FOR UPDATE`,
      [id],
    );
    return rows[0] ?? null;
  }

  async basico(id: string): Promise<{ id: string; nombre: string } | null> {
    const { rows } = await this.db.query<{ id: string; nombre: string }>(
      "SELECT id, nombre FROM proyectos WHERE id = $1",
      [id],
    );
    return rows[0] ?? null;
  }

  async existe(id: string): Promise<boolean> {
    const { rows } = await this.db.query("SELECT 1 FROM proyectos WHERE id = $1", [id]);
    return Boolean(rows[0]);
  }

  async detalle(id: string) {
    const [
      { rows: indicadores },
      { rows: documentos },
      { rows: actividades },
      { rows: desembolsos },
    ] = await Promise.all([
      this.db.query(`SELECT ${CAMPOS_INDICADOR} FROM indicadores WHERE proyecto_id = $1 ORDER BY creado_en, id`, [id]),
      this.db.query(`SELECT ${CAMPOS_DOCUMENTO} FROM documentos WHERE proyecto_id = $1 ORDER BY ${ORDEN_DOCUMENTOS}`, [id]),
      this.db.query(
        `SELECT ${CAMPOS_ACTIVIDAD}
           FROM actividades a
           LEFT JOIN edt_fases f ON f.id = a.fase_id
           LEFT JOIN edt_actividades ea ON ea.id = a.edt_actividad_id
          WHERE a.proyecto_id = $1
          ORDER BY a.fase_id NULLS LAST, f.orden, a.mes_inicio, a.id`,
        [id],
      ),
      this.db.query(`SELECT ${CAMPOS_DESEMBOLSO} FROM desembolsos WHERE proyecto_id = $1 ORDER BY fecha, creado_en`, [id]),
    ]);
    return { indicadores, documentos, actividades, desembolsos };
  }

  async curva(proyectoId: string): Promise<CurvaS | null> {
    return calcularCurvaS(this.db, proyectoId);
  }

  async liderActivo(id: string): Promise<boolean> {
    const { rows } = await this.db.query(
      "SELECT 1 FROM usuarios WHERE id = $1 AND activo = true",
      [id],
    );
    return Boolean(rows[0]);
  }

  async fechasEfectivas(
    fechaInicio: string | null,
    fechaFin: string | null,
  ): Promise<{ fechaInicio: string; fechaFin: string }> {
    const { rows } = await this.db.query<{ fechaInicio: string; fechaFin: string }>(
      `SELECT COALESCE($1::date, (now() AT TIME ZONE 'America/Bogota')::date) AS "fechaInicio",
              COALESCE($2::date, COALESCE($1::date, (now() AT TIME ZONE 'America/Bogota')::date) + 364) AS "fechaFin"`,
      [fechaInicio, fechaFin],
    );
    return rows[0];
  }

  async crear(db: Db, fila: FilaProyectoNueva): Promise<ProyectoFila> {
    const { rows } = await db.query<ProyectoFila>(
      `INSERT INTO proyectos
         (id, nombre, linea, responsable, estado, avance, presupuesto, ejecucion_pct,
          fecha_inicio, fecha_fin, dias_restantes, dependencia, objetivo, lider_id, estructura,
          tipo_contrato, nombre_corto, numero_contrato, organizadores, entidad_contratante,
          entidad_contratista, fecha_asignacion, creado_por, presupuesto_negociacion,
          presupuesto_ejecucion, presupuesto_alerta, correo_contacto, celular_contacto)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10::date,
         GREATEST(0, $10::date - (now() AT TIME ZONE 'America/Bogota')::date),
         $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21::date, $22, $23, $24, $25, $26, $27)
       RETURNING ${CAMPOS_PROYECTO}`,
      [
        fila.id,
        fila.nombre,
        fila.linea,
        fila.responsable,
        fila.estado,
        fila.avance,
        fila.presupuesto,
        fila.ejecucionPct,
        fila.fechaInicio,
        fila.fechaFin,
        fila.dependencia,
        fila.objetivo,
        fila.liderId,
        fila.estructura,
        fila.tipoContrato,
        fila.nombreCorto,
        fila.numeroContrato,
        fila.organizadores,
        fila.entidadContratante,
        fila.entidadContratista,
        fila.fechaAsignacion,
        fila.creadoPor,
        fila.presupuestoNegociacion,
        fila.presupuestoEjecucion,
        fila.presupuestoAlerta,
        fila.correoContacto,
        fila.celularContacto,
      ],
    );
    return rows[0];
  }

  async sembrarChecklist(db: Db, proyectoId: string, tipo: TipoContrato) {
    return sembrarChecklist(db, proyectoId, tipo);
  }

  async registrarCorte(db: Consulta, proyectoId: string): Promise<void> {
    await registrarCorteAvance(db, proyectoId);
  }

  async recalcularAvance(proyectoId: string): Promise<void> {
    await recalcularAvanceProyecto(this.db, proyectoId);
  }

  async totalDocumentos(proyectoId: string): Promise<number> {
    const { rows } = await this.db.query<{ total: number }>(
      "SELECT COUNT(*)::int AS total FROM documentos WHERE proyecto_id = $1",
      [proyectoId],
    );
    return rows[0].total;
  }

  async actualizar(db: Db, id: string, datos: CambiosProyecto): Promise<ProyectoFila> {
    const valores: unknown[] = [id];
    const cambios: string[] = [];
    for (const campo of Object.keys(datos) as Array<keyof CambiosProyecto>) {
      if (datos[campo] === undefined) continue;
      valores.push(datos[campo]);
      cambios.push(`${COLUMNAS_EDITABLES[campo]} = $${valores.length}`);
      if (campo === "avance") {
        // Un cambio explícito del avance vuelve a marcar el seguimiento como manual.
        cambios.push("avance_origen = 'Manual'");
      }
      if (campo === "fechaFin") {
        cambios.push(`dias_restantes = GREATEST(0, $${valores.length}::date - (now() AT TIME ZONE 'America/Bogota')::date)`);
      }
    }
    const { rows } = await db.query<ProyectoFila>(
      `UPDATE proyectos SET ${cambios.join(", ")} WHERE id = $1 RETURNING ${CAMPOS_PROYECTO}`,
      valores,
    );
    return rows[0];
  }

  async auditarEdicion(
    db: Db,
    usuario: string,
    proyectoId: string,
    previo: ProyectoFila,
    nuevo: ProyectoFila,
  ): Promise<void> {
    // La auditoría usa la misma transacción: nunca queda una edición sin su histórico.
    await db.query(
      `INSERT INTO auditoria (usuario, accion, entidad, registro, valor_previo, valor_nuevo)
       VALUES ($1, 'Edición', 'Proyecto', $2, $3, $4)`,
      [usuario, proyectoId, JSON.stringify(previo), JSON.stringify(nuevo)],
    );
  }

  async contarRelacionados(
    proyecto: { id: string; nombre: string },
    db: Consulta = this.db,
  ): Promise<Relacionados> {
    // El productor actual de informes guarda el id; también hay referencias libres por nombre.
    const { rows } = await db.query<Relacionados>(
      `SELECT
         (SELECT COUNT(*)::int FROM documentos WHERE proyecto_id = $1) AS documentos,
         (SELECT COUNT(*)::int FROM indicadores WHERE proyecto_id = $1) AS indicadores,
         (SELECT COUNT(*)::int FROM actividades WHERE proyecto_id = $1) AS actividades,
         (SELECT COUNT(*)::int FROM edt_actividades WHERE proyecto_id = $1) AS edt,
         (SELECT COUNT(*)::int FROM tareas_tablero WHERE proyecto_id = $1) AS tareas,
         (SELECT COUNT(*)::int FROM informes WHERE proyecto = $1 OR proyecto = $2) AS informes`,
      [proyecto.id, proyecto.nombre],
    );
    return rows[0];
  }

  async bloquearInformes(db: Db): Promise<void> {
    // Informes no tiene FK: estabiliza sus escrituras durante el conteo y la eliminación.
    // El bloqueo de la fila del proyecto protege las otras cinco relaciones mediante sus FK.
    await db.query("LOCK TABLE informes IN SHARE MODE");
  }

  async cascada(db: Db, proyectoId: string, nombre: string): Promise<void> {
    // Cascada explícita: los archivos binarios de documentos quedan huérfanos en el almacenamiento.
    await db.query("DELETE FROM documentos WHERE proyecto_id = $1", [proyectoId]);
    await db.query("DELETE FROM informes WHERE proyecto = $1 OR proyecto = $2", [proyectoId, nombre]);
    await db.query("DELETE FROM indicadores WHERE proyecto_id = $1", [proyectoId]);
    await db.query("DELETE FROM actividades WHERE proyecto_id = $1", [proyectoId]);
    await db.query("DELETE FROM tareas_tablero WHERE proyecto_id = $1", [proyectoId]);
    await db.query("DELETE FROM edt_actividades WHERE proyecto_id = $1", [proyectoId]);
    await db.query("DELETE FROM edt_fases WHERE proyecto_id = $1", [proyectoId]);
    await db.query("DELETE FROM tableros WHERE proyecto_id = $1", [proyectoId]);
  }

  async eliminarProyecto(db: Db, id: string): Promise<void> {
    await db.query("DELETE FROM proyectos WHERE id = $1", [id]);
  }

  async auditarEliminacion(
    db: Db,
    usuario: string,
    proyectoId: string,
    proyecto: ProyectoFila,
    relacionados: Relacionados,
    cascada: boolean,
  ): Promise<void> {
    await db.query(
      `INSERT INTO auditoria (usuario, accion, entidad, registro, valor_previo, valor_nuevo)
       VALUES ($1, 'Eliminación', 'Proyecto', $2, $3, $4)`,
      [
        usuario,
        proyectoId,
        JSON.stringify({ proyecto, relacionados }),
        cascada ? "— (cascada)" : "—",
      ],
    );
  }

  async crearActividad(fila: FilaActividadNueva): Promise<ActividadFila> {
    const { rows } = await this.db.query<{ id: string }>(
      `INSERT INTO actividades
         (id, nombre, responsable, mes_inicio, mes_fin, avance, estado, hito, proyecto_id, fase_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id`,
      [
        fila.id,
        fila.nombre,
        fila.responsable,
        fila.mesInicio,
        fila.mesFin,
        fila.avance,
        fila.estado,
        fila.hito,
        fila.proyectoId,
        fila.faseId,
      ],
    );
    return (await this.actividad(rows[0].id, fila.proyectoId))!;
  }

  async actividad(id: string, proyectoId: string): Promise<ActividadFila | null> {
    const { rows } = await this.db.query<ActividadFila>(
      `SELECT ${CAMPOS_ACTIVIDAD}
         FROM actividades a
         LEFT JOIN edt_fases f ON f.id = a.fase_id
         LEFT JOIN edt_actividades ea ON ea.id = a.edt_actividad_id
        WHERE a.id = $1 AND a.proyecto_id = $2`,
      [id, proyectoId],
    );
    return rows[0] ?? null;
  }

  async actualizarActividad(fila: FilaActividadNueva): Promise<ActividadFila> {
    await this.db.query(
      `UPDATE actividades SET
         nombre = $3, responsable = $4, mes_inicio = $5, mes_fin = $6,
         avance = $7, estado = $8, hito = $9, fase_id = $10
       WHERE id = $1 AND proyecto_id = $2`,
      [
        fila.id,
        fila.proyectoId,
        fila.nombre,
        fila.responsable,
        fila.mesInicio,
        fila.mesFin,
        fila.avance,
        fila.estado,
        fila.hito,
        fila.faseId,
      ],
    );
    return (await this.actividad(fila.id, fila.proyectoId))!;
  }

  async faseDelProyecto(faseId: string, proyectoId: string): Promise<boolean> {
    const { rows } = await this.db.query(
      "SELECT 1 FROM edt_fases WHERE id = $1 AND proyecto_id = $2",
      [faseId, proyectoId],
    );
    return Boolean(rows[0]);
  }

  async eliminarActividad(id: string, proyectoId: string): Promise<boolean> {
    const { rowCount } = await this.db.query(
      "DELETE FROM actividades WHERE id = $1 AND proyecto_id = $2",
      [id, proyectoId],
    );
    return Boolean(rowCount);
  }

  async crearDesembolso(proyectoId: string, datos: DatosDesembolso) {
    const { rows } = await this.db.query(
      `INSERT INTO desembolsos (proyecto_id, fecha, concepto, valor, clase, numero_acta)
       VALUES ($1, $2::date, $3, $4, $5, $6)
       RETURNING ${CAMPOS_DESEMBOLSO}`,
      [
        proyectoId,
        datos.fecha,
        datos.concepto,
        datos.valor,
        datos.clase,
        datos.clase === "Acta parcial" ? datos.numeroActa : null,
      ],
    );
    return rows[0];
  }

  async eliminarDesembolso(id: string, proyectoId: string): Promise<boolean> {
    const { rowCount } = await this.db.query(
      "DELETE FROM desembolsos WHERE id = $1 AND proyecto_id = $2",
      [id, proyectoId],
    );
    return Boolean(rowCount);
  }

  async asignarLider(id: string, usuarioId: string): Promise<ProyectoFila> {
    const { rows } = await this.db.query<ProyectoFila>(
      `UPDATE proyectos SET lider_id = $2 WHERE id = $1 RETURNING ${CAMPOS_PROYECTO}`,
      [id, usuarioId],
    );
    return rows[0];
  }

  async crearEjemplo(usuario: { id: string; nombre: string }): Promise<ProyectoFila> {
    const { rows } = await this.db.query<ProyectoFila>(
      `INSERT INTO proyectos
         (id, nombre, linea, responsable, estado, avance, presupuesto, ejecucion_pct,
          fecha_inicio, fecha_fin, dias_restantes, dependencia, objetivo, estructura,
          tipo_contrato, nombre_corto, numero_contrato, organizadores, entidad_contratante,
          entidad_contratista, fecha_asignacion, creado_por, lider_id, presupuesto_negociacion,
          presupuesto_ejecucion, presupuesto_alerta)
       VALUES ($1, $2, $3, $4, 'En ejecución', 38, 480000000, 32,
         (now() AT TIME ZONE 'America/Bogota')::date - 120,
         (now() AT TIME ZONE 'America/Bogota')::date + 245,
         245, $5, $6, $7, $8, $9, $10, $11, $12, $13,
         (now() AT TIME ZONE 'America/Bogota')::date - 130,
         $14, $15, 500000000, 460000000, 440000000)
       RETURNING ${CAMPOS_PROYECTO}`,
      [
        PROYECTO_EJEMPLO.id,
        PROYECTO_EJEMPLO.nombre,
        PROYECTO_EJEMPLO.linea,
        PROYECTO_EJEMPLO.responsable,
        PROYECTO_EJEMPLO.dependencia,
        PROYECTO_EJEMPLO.objetivo,
        PROYECTO_EJEMPLO.estructura,
        PROYECTO_EJEMPLO.tipoContrato,
        PROYECTO_EJEMPLO.nombreCorto,
        PROYECTO_EJEMPLO.numeroContrato,
        PROYECTO_EJEMPLO.organizadores,
        PROYECTO_EJEMPLO.entidadContratante,
        PROYECTO_EJEMPLO.entidadContratista,
        usuario.nombre,
        usuario.id,
      ],
    );
    return rows[0];
  }
}
