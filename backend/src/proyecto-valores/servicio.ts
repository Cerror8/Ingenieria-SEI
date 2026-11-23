import { registrarAuditoria } from "../audit.js";
import type { UsuarioSesion } from "../auth/session.js";
import { withTx, type Db } from "../db.js";
import { HttpError } from "../http.js";
import {
  tipoDeItem,
  type CambiosValorProyecto,
  type DatosValoresProyecto,
} from "./modelos.js";
import { ProyectoValoresRepositorio } from "./repositorio.js";

type Transaccion = <T>(fn: (db: Db) => Promise<T>) => Promise<T>;

/** Casos de uso del presupuesto de valores por proyecto. */
export class ProyectoValoresServicio {
  constructor(
    private readonly usuario: UsuarioSesion,
    private readonly repo: ProyectoValoresRepositorio = new ProyectoValoresRepositorio(),
    private readonly transaccion: Transaccion = withTx,
  ) {}

  async listar(proyectoId: string) {
    const proyecto = await this.cargarProyecto(proyectoId);
    return {
      proyecto: { id: proyecto.id, nombre: proyecto.nombre, linea: proyecto.linea },
      valores: await this.repo.listar(proyecto),
      resumen: await this.repo.resumen(proyecto),
    };
  }

  async crear(proyectoId: string, datos: DatosValoresProyecto) {
    const proyecto = await this.cargarProyecto(proyectoId);

    await this.repo.validarReferencias(datos.items);
    const tipos = datos.items.map((item) => tipoDeItem(item, proyecto));

    const creados = await this.transaccion(async (db) => {
      await this.repo.crearItems(db, proyecto.id, datos.items, tipos, this.usuario.nombre);
      return datos.items.length;
    });

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Creación",
      entidad: "Valor de proyecto",
      registro: proyecto.id,
      nuevo: `${creados} valor(es) agregado(s) al presupuesto`,
    });

    return {
      creados,
      valores: await this.repo.listar(proyecto),
      resumen: await this.repo.resumen(proyecto),
    };
  }

  async actualizar(proyectoId: string, valorId: string, datos: CambiosValorProyecto) {
    const proyecto = await this.cargarProyecto(proyectoId);

    const actual = await this.repo.valor(valorId, proyecto.id);
    if (!actual) throw new HttpError(404, "Valor del proyecto no encontrado");

    let tipoProyecto: string | undefined;
    if (datos.tipoProyecto !== undefined) {
      tipoProyecto = tipoDeItem(
        { nombre: datos.nombre ?? actual.nombre, tipoProyecto: datos.tipoProyecto },
        proyecto,
      );
    }

    const valor = await this.repo.actualizar(valorId, proyecto.id, datos, tipoProyecto);
    if (!valor) throw new HttpError(404, "Valor del proyecto no encontrado");

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Actualización",
      entidad: "Valor de proyecto",
      registro: proyecto.id,
      previo: actual.nombre,
      nuevo: valor.nombre ?? datos.nombre ?? "",
    });

    return { valor, resumen: await this.repo.resumen(proyecto) };
  }

  async eliminar(proyectoId: string, valorId: string) {
    const proyecto = await this.cargarProyecto(proyectoId);

    const eliminado = await this.repo.eliminar(valorId, proyecto.id);
    if (!eliminado) throw new HttpError(404, "Valor del proyecto no encontrado");

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Eliminación",
      entidad: "Valor de proyecto",
      registro: proyecto.id,
      previo: eliminado.nombre,
    });

    return { ok: true as const, resumen: await this.repo.resumen(proyecto) };
  }

  private async cargarProyecto(proyectoId: string) {
    const proyecto = await this.repo.proyecto(proyectoId);
    if (!proyecto) throw new HttpError(404, "Proyecto no encontrado");
    return proyecto;
  }
}
