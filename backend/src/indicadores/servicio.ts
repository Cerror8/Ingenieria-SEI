import { randomUUID } from "node:crypto";
import { withTx, type Db } from "../db.js";
import { HttpError } from "../http.js";
import {
  ACCIONES_AUDITORIA,
  type CambiosIndicador,
  type NuevoIndicador,
  type OrigenIndicador,
} from "./modelos.js";
import { IndicadoresRepositorio } from "./repositorio.js";

type Transaccion = <T>(fn: (db: Db) => Promise<T>) => Promise<T>;

const SIN_FASE = "Selecciona la fase del EDT para el indicador automático.";

export class IndicadoresServicio {
  constructor(
    private readonly usuario: string,
    private readonly transaccion: Transaccion = withTx,
  ) {}

  async listar(proyectoId: string | null) {
    return { indicadores: await new IndicadoresRepositorio().listar(proyectoId) };
  }

  async crear(datos: NuevoIndicador) {
    return this.transaccion(async (db) => {
      const repo = new IndicadoresRepositorio(db);
      if (!(await repo.proyectoExiste(datos.proyectoId))) {
        throw new HttpError(404, "Proyecto no encontrado");
      }

      const faseId = datos.origen === "EDT" ? datos.edtFaseId : null;
      if (datos.origen === "EDT" && !faseId) throw new HttpError(400, SIN_FASE);
      const actividadesIds = faseId ? datos.actividadesIds : [];
      if (faseId) {
        await this.validarFase(repo, datos.proyectoId, faseId);
        await this.validarActividades(repo, datos.proyectoId, faseId, actividadesIds);
      }

      const id = `IND-${randomUUID().slice(0, 8).toUpperCase()}`;
      await repo.crear({
        id,
        nombre: datos.nombre,
        meta: datos.meta,
        avance: datos.avance,
        cumplimiento: datos.cumplimiento,
        estado: datos.estado,
        responsable: datos.responsable,
        fecha: datos.fecha,
        proyectoId: datos.proyectoId,
        origen: datos.origen,
        faseId,
      });
      await repo.ligarActividades(id, actividadesIds);

      const indicador = await repo.obtener(id);
      await repo.auditar(
        ACCIONES_AUDITORIA.crear,
        this.usuario,
        datos.proyectoId,
        "—",
        `${id} · ${datos.nombre}`,
      );
      return { indicador };
    });
  }

  async actualizar(id: string, datos: CambiosIndicador) {
    return this.transaccion(async (db) => {
      const repo = new IndicadoresRepositorio(db);
      const actual = await repo.obtener(id, true);
      if (!actual) throw new HttpError(404, "Indicador no encontrado");

      const origen: OrigenIndicador = datos.origen ?? actual.origen;
      const faseId =
        origen === "EDT"
          ? datos.edtFaseId !== undefined
            ? datos.edtFaseId
            : actual.edtFaseId
          : null;

      // null = conservar vínculos; [] = toda la fase (o paso a Manual).
      let actividadesIds: string[] | null = null;
      if (origen === "EDT") {
        if (!faseId) throw new HttpError(400, SIN_FASE);
        await this.validarFase(repo, actual.proyectoId, faseId);
        if (datos.actividadesIds !== undefined) {
          actividadesIds = datos.actividadesIds;
        } else if (datos.edtFaseId !== undefined && datos.edtFaseId !== actual.edtFaseId) {
          actividadesIds = [];
        }
        if (actividadesIds) {
          await this.validarActividades(repo, actual.proyectoId, faseId, actividadesIds);
        }
      } else {
        actividadesIds = [];
      }

      // En modo EDT el cumplimiento se calcula al leer. Al volver a Manual se siembra
      // con el último cálculo para no perder el avance que ya tenían las actividades.
      const cumplimiento =
        origen === "EDT"
          ? null
          : datos.cumplimiento ?? (actual.origen === "EDT" ? actual.cumplimiento : null);

      await repo.actualizar(id, {
        nombre: datos.nombre ?? null,
        meta: datos.meta ?? null,
        avance: datos.avance ?? null,
        cumplimiento,
        estado: datos.estado ?? null,
        responsable: datos.responsable ?? null,
        fecha: datos.fecha ?? null,
        origen,
        faseId,
      });

      if (actividadesIds !== null) {
        await repo.reemplazarActividades(id, actividadesIds);
      }

      const indicador = await repo.obtener(id);
      await repo.auditar(
        ACCIONES_AUDITORIA.editar,
        this.usuario,
        actual.proyectoId,
        JSON.stringify(actual),
        JSON.stringify(indicador),
      );
      return { indicador };
    });
  }

  async eliminar(id: string) {
    await this.transaccion(async (db) => {
      const repo = new IndicadoresRepositorio(db);
      const actual = await repo.obtener(id, true);
      if (!actual) throw new HttpError(404, "Indicador no encontrado");

      await repo.eliminar(id);
      await repo.auditar(
        ACCIONES_AUDITORIA.eliminar,
        this.usuario,
        actual.proyectoId,
        JSON.stringify(actual),
        "—",
      );
    });
    return { ok: true as const };
  }

  private async validarFase(
    repo: IndicadoresRepositorio,
    proyectoId: string,
    faseId: string,
  ): Promise<void> {
    if (!(await repo.fasePertenece(proyectoId, faseId))) {
      throw new HttpError(400, "La fase del EDT no existe en el proyecto.");
    }
  }

  private async validarActividades(
    repo: IndicadoresRepositorio,
    proyectoId: string,
    faseId: string,
    actividadesIds: string[],
  ): Promise<void> {
    if (actividadesIds.length === 0) return;
    const total = await repo.actividadesPertenecientes(proyectoId, faseId, actividadesIds);
    if (total !== new Set(actividadesIds).size) {
      throw new HttpError(400, "Alguna actividad no pertenece a la fase del EDT seleccionada.");
    }
  }
}
