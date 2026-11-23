export type KpisDashboard = {
  total: number;
  activos: number;
  finalizados: number;
  retrasados: number;
  avancePromedio: number;
  ejecucionPromedio: number;
  lineasActivas: number;
};

export type ConteoNombre = { nombre: string; total: number };

export type AvanceProyecto = { id: string; nombre: string; avance: number };

export type PresupuestoProyecto = {
  id: string;
  nombre: string;
  presupuesto: number;
  ejecucionPct: number;
};

export type PeriodoProyectos = { desde: number; hasta: number };
