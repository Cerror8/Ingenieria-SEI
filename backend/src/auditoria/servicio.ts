import { AuditoriaRepositorio } from "./repositorio.js";

/** Consulta de la bitácora de cambios registrada por las operaciones del sistema. */
export class AuditoriaServicio {
  constructor(private readonly repo: AuditoriaRepositorio = new AuditoriaRepositorio()) {}

  async listar(registro: string | null, limite: number) {
    return { auditoria: await this.repo.listar(registro, limite) };
  }
}
