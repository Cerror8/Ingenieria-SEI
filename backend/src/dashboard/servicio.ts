import { DashboardRepositorio } from "./repositorio.js";

/** Resumen agregado del tablero principal, con filtro opcional por línea. */
export class DashboardServicio {
  constructor(private readonly repo: DashboardRepositorio = new DashboardRepositorio()) {}

  async resumen(linea: string | null) {
    const [kpis, estados, avances, lineas, lineasDisponibles, proximos, alertas, periodo, presupuestos] =
      await Promise.all([
        this.repo.kpis(linea),
        this.repo.estados(linea),
        this.repo.avances(linea),
        this.repo.lineas(linea),
        this.repo.lineasDisponibles(),
        this.repo.proximos(linea),
        this.repo.alertas(linea),
        this.repo.periodo(linea),
        this.repo.presupuestos(linea),
      ]);

    return { kpis, estados, avances, lineas, lineasDisponibles, proximos, alertas, periodo, presupuestos };
  }
}
