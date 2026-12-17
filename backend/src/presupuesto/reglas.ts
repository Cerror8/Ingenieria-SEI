export type TipoContratoPresupuesto = "Obra" | "Interventoría" | "Consultoría";
export type ClaseLineaPresupuesto = "Actividad EDT" | "Item" | "Indirecto" | "Otro";

export const TIPOS_RECURSO_APU = ["Equipo", "Mano de obra", "Material", "Transporte"] as const;
export const TASA_ADMINISTRACION_OBRA = 25;
export const INDIRECTOS_INICIALES = [
  "Profesionales",
  "Maestro",
  "Transporte",
  "Impuestos",
  "Pólizas",
  "Otros",
  "Ensayo de laboratorio",
] as const;

export type LineaPresupuesto = {
  clase: ClaseLineaPresupuesto;
  cantidad: number;
  valorUnitario: number;
};

export function valorLinea(linea: LineaPresupuesto): number {
  return Math.round(linea.cantidad * linea.valorUnitario);
}

/** Calcula el valor contractual según el tipo: Obra usa APU; interventoría y consultoría usan indirectos y otros. */
export function totalContractual(
  tipo: TipoContratoPresupuesto,
  lineas: LineaPresupuesto[],
): number {
  const totalLineas = lineas.reduce((total, linea) => {
    if (linea.clase === "Actividad EDT") return total;
    const aplica = tipo === "Obra"
      ? linea.clase === "Item" || linea.clase === "Indirecto" || linea.clase === "Otro"
      : linea.clase === "Indirecto" || linea.clase === "Otro";
    return total + (aplica ? valorLinea(linea) : 0);
  }, 0);
  if (tipo !== "Obra") return totalLineas;
  const costoDirecto = lineas
    .filter((linea) => linea.clase === "Item")
    .reduce((total, linea) => total + valorLinea(linea), 0);
  return totalLineas + Math.round((costoDirecto * TASA_ADMINISTRACION_OBRA) / 100);
}

/** Retorna el domingo que cierra la semana que contiene la fecha indicada (UTC, sin desfase local). */
export function fechaCorteDomingo(fecha: string | Date): string {
  const dia = typeof fecha === "string" ? new Date(`${fecha.slice(0, 10)}T00:00:00Z`) : new Date(fecha);
  if (!Number.isFinite(dia.getTime())) throw new Error("Fecha de corte inválida");
  const diasHastaDomingo = (7 - dia.getUTCDay()) % 7;
  dia.setUTCDate(dia.getUTCDate() + diasHastaDomingo);
  return dia.toISOString().slice(0, 10);
}

export type MovimientoPresupuesto = { fecha: string | Date; tipo: "Ingreso" | "Egreso"; valor: number };

/** Agrupa ingresos y egresos por semana contable cerrada el domingo. */
export function saldoPorCorteDomingo(movimientos: MovimientoPresupuesto[]) {
  const cortes = new Map<string, { ingresos: number; egresos: number; saldo: number }>();
  for (const movimiento of movimientos) {
    const corte = fechaCorteDomingo(movimiento.fecha);
    const fila = cortes.get(corte) ?? { ingresos: 0, egresos: 0, saldo: 0 };
    const valor = Math.abs(movimiento.valor);
    if (movimiento.tipo === "Ingreso") fila.ingresos += valor;
    else fila.egresos += valor;
    fila.saldo = fila.ingresos - fila.egresos;
    cortes.set(corte, fila);
  }
  let saldoAcumulado = 0;
  return [...cortes.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([fechaCorte, valores]) => {
    saldoAcumulado += valores.saldo;
    return { fechaCorte, ...valores, saldoAcumulado };
  });
}
