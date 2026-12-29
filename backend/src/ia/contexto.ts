import { pool } from "../db.js";
import { HttpError } from "../http.js";
import { CAMPOS_INDICADOR } from "../indicadores/modelos.js";
import { CAMPOS_PROYECTO, type ProyectoFila } from "../proyectos/modelos.js";

/**
 * Arma, con datos reales de la base, el texto que se entrega a la IA como contexto.
 * Solo se envían cifras y descripciones del proyecto; nunca datos de usuarios ni archivos.
 */

const pesos = (valor: number | null | undefined) =>
  `$${Math.round(Number(valor ?? 0)).toLocaleString("es-CO")}`;

const recortar = (texto: string, max: number) =>
  texto.length > max ? `${texto.slice(0, max)}…` : texto;

export type Periodo = { desde: string; hasta: string };

export async function contextoGeneral(): Promise<string> {
  const { rows } = await pool.query<ProyectoFila>(
    `SELECT ${CAMPOS_PROYECTO} FROM proyectos ORDER BY fecha_fin NULLS LAST, id LIMIT 60`,
  );
  if (!rows.length) return "No hay proyectos registrados en la plataforma.";
  const lineas = rows.map(
    (p) =>
      `- ${p.id} · ${p.nombre} | línea: ${p.linea} | estado: ${p.estado} | avance físico: ${p.avance}% | ` +
      `ejecución presupuestal: ${p.ejecucionPct}% | valor: ${pesos(p.presupuesto)} | ` +
      `inicio ${p.fechaInicio ?? "—"} · fin ${p.fechaFin ?? "—"} | días restantes: ${p.diasRestantes ?? "—"}`,
  );
  return `PROYECTOS REGISTRADOS (${rows.length}):\n${lineas.join("\n")}`;
}

export async function contextoProyecto(
  proyectoId: string,
  periodo?: Periodo,
  opciones: { externo?: boolean } = {},
): Promise<string> {
  const { rows: proyectos } = await pool.query<ProyectoFila>(
    `SELECT ${CAMPOS_PROYECTO} FROM proyectos WHERE id = $1`,
    [proyectoId],
  );
  const p = proyectos[0];
  if (!p) throw new HttpError(404, "Proyecto no encontrado");

  const [fases, vencidas, tareas, indicadores, desembolsos, informes] = await Promise.all([
    pool.query<{ nombre: string; total: number; completadas: number; enEjecucion: number }>(
      `SELECT f.nombre,
              COUNT(a.id) FILTER (WHERE a.no_aplica = false)::int AS total,
              COUNT(a.id) FILTER (WHERE a.no_aplica = false AND a.estado = 'Completado')::int AS completadas,
              COUNT(a.id) FILTER (WHERE a.no_aplica = false AND a.estado = 'En ejecución')::int AS "enEjecucion"
         FROM edt_fases f
         LEFT JOIN edt_actividades a ON a.fase_id = f.id
        WHERE f.proyecto_id = $1
        GROUP BY f.id, f.nombre, f.orden
        ORDER BY f.orden, f.nombre`,
      [proyectoId],
    ),
    pool.query<{ actividad: string; fecha: string; responsable: string | null; estado: string }>(
      `SELECT actividad, fecha_cumplimiento::text AS fecha, responsable, estado
         FROM edt_actividades
        WHERE proyecto_id = $1 AND no_aplica = false AND estado <> 'Completado'
          AND fecha_cumplimiento IS NOT NULL AND fecha_cumplimiento < CURRENT_DATE
        ORDER BY fecha_cumplimiento
        LIMIT 15`,
      [proyectoId],
    ),
    pool.query<{ titulo: string; columna: string; responsable: string; fecha: string | null; prioridad: string }>(
      `SELECT titulo, columna, responsable, fecha_limite::text AS fecha, prioridad
         FROM tareas_tablero
        WHERE proyecto_id = $1 AND columna <> 'completado'
        ORDER BY fecha_limite NULLS LAST, prioridad
        LIMIT 20`,
      [proyectoId],
    ),
    pool.query<{ nombre: string; meta: string; cumplimiento: number; estado: string }>(
      `SELECT ${CAMPOS_INDICADOR} FROM indicadores WHERE proyecto_id = $1 ORDER BY creado_en LIMIT 20`,
      [proyectoId],
    ),
    pool.query<{ fecha: string; concepto: string; valor: number; clase: string; numero_acta: string | null }>(
      `SELECT fecha::text, concepto, valor, clase, numero_acta
         FROM desembolsos WHERE proyecto_id = $1 ORDER BY fecha DESC LIMIT 15`,
      [proyectoId],
    ),
    pool.query<{ tipo: string; periodo: string; contenido: string }>(
      `SELECT tipo, periodo, contenido
         FROM informes
        WHERE proyecto = $1
          AND ($2::date IS NULL OR COALESCE(periodo_fin, fecha) >= $2::date)
          AND ($3::date IS NULL OR COALESCE(periodo_inicio, fecha) <= $3::date)
        ORDER BY COALESCE(periodo_inicio, fecha) DESC
        LIMIT 8`,
      [proyectoId, periodo?.desde ?? null, periodo?.hasta ?? null],
    ),
  ]);

  const partes: string[] = [];
  partes.push(
    [
      `PROYECTO ${p.id} — ${p.nombre}`,
      `Línea: ${p.linea} · Tipo de contrato: ${p.tipoContrato} · Estado: ${p.estado}`,
      `Contrato N.º ${p.numeroContrato || "—"} · Contratante: ${p.entidadContratante || "—"} · Contratista: ${p.entidadContratista || "—"}`,
      `Objeto: ${recortar(p.objetivo || "—", 600)}`,
      `Fechas: asignación ${p.fechaAsignacion ?? "—"} · inicio ${p.fechaInicio ?? "—"} · fin ${p.fechaFin ?? "—"} · días restantes ${p.diasRestantes ?? "—"}`,
      `Valor del contrato: ${pesos(p.presupuesto)} · negociación ${pesos(p.presupuestoNegociacion)} · ` +
        `ejecución ${pesos(p.presupuestoEjecucion)} · alerta ${pesos(p.presupuestoAlerta)}`,
      `Avance físico: ${p.avance}% (origen ${p.avanceOrigen}) · Ejecución presupuestal: ${p.ejecucionPct}%`,
    ].join("\n"),
  );

  if (fases.rows.length) {
    partes.push(
      "AVANCE EDT POR FASE:\n" +
        fases.rows
          .map((f) => `- ${f.nombre}: ${f.completadas}/${f.total} completadas, ${f.enEjecucion} en ejecución`)
          .join("\n"),
    );
  }
  if (vencidas.rows.length) {
    partes.push(
      "ACTIVIDADES EDT VENCIDAS SIN COMPLETAR:\n" +
        vencidas.rows
          .map((a) => `- ${recortar(a.actividad, 140)} (vencía ${a.fecha}, ${a.estado}, resp. ${a.responsable ?? "sin asignar"})`)
          .join("\n"),
    );
  }
  if (tareas.rows.length && !opciones.externo) {
    partes.push(
      "TAREAS ABIERTAS:\n" +
        tareas.rows
          .map((t) => `- ${recortar(t.titulo, 140)} [${t.columna}, prioridad ${t.prioridad}] resp. ${t.responsable}${t.fecha ? `, límite ${t.fecha}` : ""}`)
          .join("\n"),
    );
  }
  if (indicadores.rows.length) {
    partes.push(
      "INDICADORES:\n" +
        indicadores.rows.map((i) => `- ${i.nombre}: meta ${i.meta}, cumplimiento ${i.cumplimiento}% (${i.estado})`).join("\n"),
    );
  }
  // Un externo no ve tableros internos ni desembolsos del proyecto.
  if (desembolsos.rows.length && !opciones.externo) {
    partes.push(
      "DESEMBOLSOS Y ACTAS (recientes):\n" +
        desembolsos.rows
          .map((d) => `- ${d.fecha} · ${d.clase} · ${recortar(d.concepto, 100)} · ${pesos(d.valor)}${d.numero_acta ? ` · acta ${d.numero_acta}` : ""}`)
          .join("\n"),
    );
  }
  if (informes.rows.length) {
    partes.push(
      "INFORMES REGISTRADOS EN EL PERIODO:\n" +
        informes.rows.map((i) => `### ${i.tipo} · ${i.periodo}\n${recortar(i.contenido || "(sin contenido)", 1500)}`).join("\n\n"),
    );
  }
  return partes.join("\n\n");
}
