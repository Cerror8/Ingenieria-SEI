import type { UsuarioSesion } from "../auth/session.js";
import { HttpError } from "../http.js";
import {
  etiquetaConsolidado,
  rangoMes,
  rangoTrimestre,
  textoConsolidado,
  type DatosConsolidacion,
  type DatosInformeSemanal,
  type InformeNuevo,
} from "./modelos.js";
import { InformesRepositorio } from "./repositorio.js";

/** Casos de uso de informes semanales y sus consolidados mensuales y trimestrales. */
export class InformesServicio {
  constructor(
    private readonly usuario: UsuarioSesion,
    private readonly repo: InformesRepositorio = new InformesRepositorio(),
  ) {}

  private async exigirProyecto(proyecto: string): Promise<void> {
    if (!(await this.repo.proyectoExiste(proyecto))) {
      throw new HttpError(400, "El proyecto seleccionado no existe.");
    }
  }

  private async insertar(datos: InformeNuevo) {
    const id = await this.repo.siguienteId();
    const periodo = datos.periodo ?? `${datos.periodoInicio} al ${datos.periodoFin}`;
    return this.repo.insertar({ ...datos, id, periodo });
  }

  async listar(proyecto: string) {
    return { informes: await this.repo.listar(proyecto || undefined) };
  }

  async crearSemanal(datos: DatosInformeSemanal) {
    await this.exigirProyecto(datos.proyecto);

    const informe = await this.insertar({
      tipo: datos.tipo,
      proyecto: datos.proyecto,
      periodoInicio: datos.periodoInicio,
      periodoFin: datos.periodoFin,
      contenido: datos.contenido,
      generadoPor: this.usuario.nombre,
      consolidado: false,
    });

    return { informe };
  }

  // El mensual reúne los semanales del mes; el trimestral reúne los mensuales del trimestre.
  async consolidar(datos: DatosConsolidacion) {
    await this.exigirProyecto(datos.proyecto);

    const rango =
      datos.tipo === "Mensual" ? rangoMes(datos.anio, datos.mes) : rangoTrimestre(datos.anio, datos.trimestre);
    const origenTipo = datos.tipo === "Mensual" ? "Semanal" : "Mensual";

    const hijos = await this.repo.origen(datos.proyecto, origenTipo, rango.inicio, rango.fin);
    const etiqueta = etiquetaConsolidado(datos);
    const contenido = textoConsolidado(hijos, origenTipo, etiqueta);

    const existente = await this.repo.existente(datos.tipo, datos.proyecto, rango.inicio, rango.fin);
    const informe = existente
      ? await this.repo.actualizarConsolidado(existente, etiqueta, contenido, this.usuario.nombre)
      : await this.insertar({
          tipo: datos.tipo,
          proyecto: datos.proyecto,
          periodoInicio: rango.inicio,
          periodoFin: rango.fin,
          contenido,
          generadoPor: this.usuario.nombre,
          consolidado: true,
          periodo: etiqueta,
        });

    return { informe, orígenes: hijos.length };
  }
}
