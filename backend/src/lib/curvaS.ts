import { pool, type Db } from "../db.js";

type Consulta = typeof pool | Db;

const MS_DIA = 86_400_000;

type ProyectoCurva = {
  id: string;
  fechaInicio: string;
  fechaFin: string;
  presupuesto: number;
  avance: number;
  ejecucion: number;
  hoy: string;
};

type ActividadCurva = { mesInicio: number; mesFin: number };

type Corte = { fecha: string; avance: number; ejecucion: number };

export type PuntoCurva = {
  fecha: string;
  avanceProgramado: number;
  avanceReal: number | null;
  ejecucionProgramada: number;
  ejecucionReal: number | null;
  valorProgramado: number;
  valorEjecutado: number | null;
  valorGanado: number | null;
  diferenciaValorGanado: number | null;
  /** Ejecutado según ítems: cantidades ejecutadas × valor unitario, llevado al valor del contrato. */
  valorEjecutadoItems: number | null;
  /** Costo real: egresos acumulados del libro de contabilidad de obra. */
  valorReal: number | null;
  /** Ejecutado − real. Positivo = verde, negativo = rojo, dentro del umbral = neutro. */
  diferenciaEjecutadoReal: number | null;
};

export type CurvaS = {
  proyecto: {
    id: string;
    fechaInicio: string;
    fechaFin: string;
    presupuesto: number;
    avance: number;
    ejecucionPct: number;
  };
  fuenteProgramacion: "Gantt" | "Lineal";
  puntos: PuntoCurva[];
  resumen: {
    avanceProgramadoHoy: number;
    avanceRealHoy: number;
    desviacionAvance: number;
    ejecucionProgramadaHoy: number;
    ejecucionRealHoy: number;
    desviacionEjecucion: number;
    diasEquivalentes: number;
    valorProgramadoHoy: number;
    valorEjecutadoHoy: number;
    valorGanadoHoy: number;
    diferenciaValorGanado: number;
    diferenciaNeutral: number;
    fuenteEjecutado: "Ítems" | "Actas parciales";
    valorEjecutadoItemsHoy: number;
    valorRealHoy: number;
    diferenciaEjecutadoRealHoy: number;
  };
};

const aFecha = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const aIso = (fecha: Date) => fecha.toISOString().slice(0, 10);
const acotar = (valor: number) => Math.max(0, Math.min(100, valor));
const redondear = (valor: number) => Math.round(valor * 10) / 10;
const diasEntre = (desde: Date, hasta: Date) => (hasta.getTime() - desde.getTime()) / MS_DIA;

function primerDiaMes(base: Date, indice: number): Date {
  return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + indice, 1));
}

function ultimoDiaMes(base: Date, indice: number): Date {
  return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + indice + 1, 0));
}

function rangoActividad(
  actividad: ActividadCurva,
  inicio: Date,
  fin: Date,
): { inicio: Date; fin: Date } {
  const inicioPlan = primerDiaMes(inicio, actividad.mesInicio - 1);
  const finPlan = ultimoDiaMes(inicio, actividad.mesFin - 1);
  return {
    inicio: new Date(Math.max(inicioPlan.getTime(), inicio.getTime())),
    fin: new Date(Math.min(finPlan.getTime(), fin.getTime())),
  };
}

function fraccionActividad(
  actividad: ActividadCurva,
  fecha: Date,
  inicio: Date,
  fin: Date,
): number {
  const rango = rangoActividad(actividad, inicio, fin);
  if (rango.fin <= rango.inicio) return fecha >= rango.fin ? 1 : 0;
  if (fecha <= rango.inicio) return 0;
  if (fecha >= rango.fin) return 1;
  return (fecha.getTime() - rango.inicio.getTime()) / (rango.fin.getTime() - rango.inicio.getTime());
}

/** Cortes semanales: cada domingo entre el inicio y el fin del contrato, más el inicio, el fin y hoy. */
function fechasDeCurva(inicio: Date, fin: Date, hoy: string): string[] {
  const fechas = new Set<string>([aIso(inicio), aIso(fin)]);
  if (hoy >= aIso(inicio) && hoy <= aIso(fin)) fechas.add(hoy);
  const primerDomingo = new Date(inicio.getTime() + ((7 - inicio.getUTCDay()) % 7) * MS_DIA);
  for (let dia = primerDomingo; dia <= fin; dia = new Date(dia.getTime() + 7 * MS_DIA)) {
    fechas.add(aIso(dia));
  }
  return [...fechas].sort();
}

/** Domingo de cierre de la semana que contiene la fecha (las semanas cierran en domingo). */
export function domingoDeCierre(iso: string): string {
  const fecha = aFecha(iso);
  return aIso(new Date(fecha.getTime() + ((7 - fecha.getUTCDay()) % 7) * MS_DIA));
}

export async function registrarCorteAvance(db: Consulta, proyectoId: string): Promise<void> {
  const { rows } = await db.query<{ avance: number; ejecucion: number }>(
    "SELECT avance, ejecucion_pct AS ejecucion FROM proyectos WHERE id = $1",
    [proyectoId],
  );
  if (!rows[0]) return;
  await db.query(
    `INSERT INTO proyecto_avance_cortes (proyecto_id, fecha_corte, avance_real, ejecucion_real)
     VALUES ($1, (now() AT TIME ZONE 'America/Bogota')::date, $2, $3)
     ON CONFLICT (proyecto_id, fecha_corte)
     DO UPDATE SET avance_real = EXCLUDED.avance_real, ejecucion_real = EXCLUDED.ejecucion_real`,
    [proyectoId, rows[0].avance, rows[0].ejecucion],
  );
}

export async function calcularCurvaS(db: Consulta, proyectoId: string): Promise<CurvaS | null> {
  const { rows } = await db.query<ProyectoCurva>(
    `SELECT id, fecha_inicio AS "fechaInicio", fecha_fin AS "fechaFin", presupuesto,
            avance, ejecucion_pct AS ejecucion,
            (now() AT TIME ZONE 'America/Bogota')::date AS hoy
       FROM proyectos WHERE id = $1`,
    [proyectoId],
  );
  const proyecto = rows[0];
  if (!proyecto) return null;

  const [
    { rows: actividades }, { rows: cortes }, { rows: movimientos }, { rows: items },
    { rows: lineasItems }, { rows: ejecuciones }, { rows: egresos },
  ] = await Promise.all([
    db.query<ActividadCurva>(
      `SELECT mes_inicio AS "mesInicio", mes_fin AS "mesFin"
         FROM actividades WHERE proyecto_id = $1 ORDER BY mes_inicio, mes_fin`,
      [proyectoId],
    ),
    db.query<Corte>(
      `SELECT fecha_corte AS fecha, avance_real AS avance, ejecucion_real AS ejecucion
         FROM proyecto_avance_cortes WHERE proyecto_id = $1 ORDER BY fecha_corte`,
      [proyectoId],
    ),
    db.query<{ fecha: string; valor: number }>(
      `SELECT fecha, sum(valor)::numeric AS valor FROM desembolsos
        WHERE proyecto_id = $1 AND clase = 'Acta parcial' GROUP BY fecha ORDER BY fecha`, [proyectoId],
    ),
    db.query<{ total: number }>(
      "SELECT COALESCE(sum(valor_total), 0)::numeric AS total FROM proyecto_valores WHERE proyecto_id = $1", [proyectoId],
    ),
    db.query<{ total: number }>(
      `SELECT COALESCE(sum(valor_total), 0)::numeric AS total
         FROM proyecto_presupuesto_lineas WHERE proyecto_id = $1 AND clase = 'Item'`,
      [proyectoId],
    ),
    db.query<{ fecha: string; valor: number }>(
      `SELECT e.fecha::text AS fecha, sum(e.cantidad * l.valor_unitario)::numeric AS valor
         FROM proyecto_presupuesto_ejecucion e
         JOIN proyecto_presupuesto_lineas l ON l.id = e.linea_id
        WHERE e.proyecto_id = $1
        GROUP BY e.fecha ORDER BY e.fecha`,
      [proyectoId],
    ),
    db.query<{ fecha: string; valor: number }>(
      `SELECT fecha::text AS fecha, sum(egresos)::numeric AS valor
         FROM proyecto_presupuesto_movimientos
        WHERE proyecto_id = $1 AND egresos > 0
        GROUP BY fecha ORDER BY fecha`,
      [proyectoId],
    ),
  ]);

  const inicio = aFecha(proyecto.fechaInicio);
  const fin = aFecha(proyecto.fechaFin);
  const totalDias = Math.max(1, diasEntre(inicio, fin));
  const pesos = actividades.map((actividad) => Math.max(1, actividad.mesFin - actividad.mesInicio + 1));
  const pesoTotal = pesos.reduce((suma, peso) => suma + peso, 0);

  const programadoLineal = (fecha: Date) => {
    if (fecha <= inicio) return 0;
    if (fecha >= fin) return 100;
    return acotar((diasEntre(inicio, fecha) / totalDias) * 100);
  };

  const avanceProgramado = (fecha: Date) => {
    if (!pesoTotal) return programadoLineal(fecha);
    const avance = actividades.reduce(
      (suma, actividad, indice) =>
        suma + pesos[indice] * fraccionActividad(actividad, fecha, inicio, fin),
      0,
    );
    return acotar((avance / pesoTotal) * 100);
  };

  const cortesOrdenados = [...cortes].sort((a, b) => a.fecha.localeCompare(b.fecha));
  const movimientosOrdenados = [...movimientos].sort((a, b) => a.fecha.localeCompare(b.fecha));
  const presupuestoBase = Number(items[0]?.total) > 0 ? Number(items[0].total) : Number(proyecto.presupuesto);
  const diferenciaNeutral = Math.max(1, Math.round(presupuestoBase * 0.01));
  const ejecutadoEn = (fecha: string) => movimientosOrdenados
    .filter((movimiento) => movimiento.fecha <= fecha)
    .reduce((suma, movimiento) => suma + Number(movimiento.valor), 0);
  const corteEn = (fecha: string): { avance: number; ejecucion: number } | null => {
    if (fecha === proyecto.hoy) {
      return { avance: proyecto.avance, ejecucion: proyecto.ejecucion };
    }
    let encontrado: Corte | null = null;
    for (const corte of cortesOrdenados) {
      if (corte.fecha <= fecha) encontrado = corte;
      else break;
    }
    return encontrado;
  };
  const corteVisible = (fecha: string) => fecha <= proyecto.hoy;

  // Ejecutado según ítems: lo ejecutado a precio de contrato, escalado al valor total del contrato
  // (incluye administración e indirectos en la misma proporción que el costo directo de los ítems).
  const costoDirectoItems = Number(lineasItems[0]?.total ?? 0);
  const hayEjecucionItems = costoDirectoItems > 0 && ejecuciones.length > 0;
  const factorItems = costoDirectoItems > 0 ? presupuestoBase / costoDirectoItems : 0;
  const acumulado = (serie: Array<{ fecha: string; valor: number }>, fecha: string) =>
    serie.filter((fila) => fila.fecha <= fecha).reduce((suma, fila) => suma + Number(fila.valor), 0);
  const ejecutadoItemsEn = (fecha: string) => Math.round(acumulado(ejecuciones, fecha) * factorItems);
  const realEn = (fecha: string) => Math.round(acumulado(egresos, fecha));

  const puntos: PuntoCurva[] = fechasDeCurva(inicio, fin, proyecto.hoy).map((fecha) => {
    const dia = aFecha(fecha);
    const real = corteVisible(fecha) ? corteEn(fecha) : null;
    const valorGanado = real ? Math.round(presupuestoBase * real.avance / 100) : null;
    const valorEjecutado = corteVisible(fecha)
      ? movimientosOrdenados.length
        ? Math.round(ejecutadoEn(fecha))
        : fecha === proyecto.hoy ? Math.round(proyecto.presupuesto * proyecto.ejecucion / 100) : 0
      : null;
    const valorProgramado = Math.round(presupuestoBase * avanceProgramado(dia) / 100);
    const visible = corteVisible(fecha);
    const valorEjecutadoItems = visible ? (hayEjecucionItems ? ejecutadoItemsEn(fecha) : valorEjecutado) : null;
    const valorReal = visible ? realEn(fecha) : null;
    return {
      fecha,
      avanceProgramado: redondear(avanceProgramado(dia)),
      avanceReal: real ? real.avance : null,
      ejecucionProgramada: redondear(programadoLineal(dia)),
      ejecucionReal: real ? real.ejecucion : null,
      valorProgramado,
      valorEjecutado,
      valorGanado,
      diferenciaValorGanado: valorGanado === null ? null : valorGanado - valorProgramado,
      valorEjecutadoItems,
      valorReal,
      diferenciaEjecutadoReal:
        valorEjecutadoItems === null || valorReal === null ? null : valorEjecutadoItems - valorReal,
    };
  });

  const hoy = aFecha(proyecto.hoy);
  const programadoHoy = redondear(avanceProgramado(hoy));
  const financieroHoy = redondear(programadoLineal(hoy));
  const desviacionAvance = redondear(proyecto.avance - programadoHoy);
  const desviacionEjecucion = redondear(proyecto.ejecucion - financieroHoy);
  const diasEquivalentes = Math.round((desviacionAvance / 100) * totalDias);
  const valorProgramadoHoy = Math.round(presupuestoBase * programadoHoy / 100);
  const valorGanadoHoy = Math.round(presupuestoBase * proyecto.avance / 100);
  const valorEjecutadoHoy = Math.round(movimientosOrdenados.length
    ? ejecutadoEn(proyecto.hoy)
    : proyecto.presupuesto * proyecto.ejecucion / 100);

  return {
    proyecto: {
      id: proyecto.id,
      fechaInicio: proyecto.fechaInicio,
      fechaFin: proyecto.fechaFin,
      presupuesto: proyecto.presupuesto,
      avance: proyecto.avance,
      ejecucionPct: proyecto.ejecucion,
    },
    fuenteProgramacion: actividades.length ? "Gantt" : "Lineal",
    puntos,
    resumen: {
      avanceProgramadoHoy: programadoHoy,
      avanceRealHoy: proyecto.avance,
      desviacionAvance,
      ejecucionProgramadaHoy: financieroHoy,
      ejecucionRealHoy: proyecto.ejecucion,
      desviacionEjecucion,
      diasEquivalentes,
      valorProgramadoHoy,
      valorEjecutadoHoy,
      valorGanadoHoy,
      diferenciaValorGanado: valorGanadoHoy - valorProgramadoHoy,
      diferenciaNeutral,
      fuenteEjecutado: hayEjecucionItems ? "Ítems" : "Actas parciales",
      valorEjecutadoItemsHoy: hayEjecucionItems ? ejecutadoItemsEn(proyecto.hoy) : valorEjecutadoHoy,
      valorRealHoy: realEn(proyecto.hoy),
      diferenciaEjecutadoRealHoy:
        (hayEjecucionItems ? ejecutadoItemsEn(proyecto.hoy) : valorEjecutadoHoy) - realEn(proyecto.hoy),
    },
  };
}
