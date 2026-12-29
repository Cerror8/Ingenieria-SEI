import crypto from "node:crypto";
import { registrarAuditoria } from "../audit.js";
import type { UsuarioSesion } from "../auth/session.js";
import { HttpError } from "../http.js";
import type { CambiosFormato, CambiosRegistros, DatosFormato } from "./modelos.js";
import { FormatosRepositorio } from "./repositorio.js";
import { exportarFormatoExcel } from "./exportar.js";

/** Casos de uso de formatos de referencia y sus registros diligenciados. */
export class FormatosServicio {
  constructor(
    private readonly usuario: UsuarioSesion,
    private readonly repo: FormatosRepositorio = new FormatosRepositorio(),
  ) {}

  private async validarValor(valorId: string | null | undefined): Promise<void> {
    if (valorId && !(await this.repo.valorExiste(valorId))) {
      throw new HttpError(404, "Valor de referencia no encontrado");
    }
  }

  async listar() {
    return { formatos: await this.repo.listar() };
  }

  async crear(datos: DatosFormato) {
    await this.validarValor(datos.valorId);

    const formato = await this.repo.crear({
      id: crypto.randomUUID(),
      nombre: datos.nombre,
      descripcion: datos.descripcion ?? null,
      campos: datos.campos,
      valorId: datos.valorId ?? null,
      creadoPor: this.usuario.nombre,
    });

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Creación",
      entidad: "Formato",
      registro: datos.nombre,
      nuevo: `${datos.campos.length} campo(s)`,
    });

    return { formato };
  }

  async actualizar(id: string, datos: CambiosFormato) {
    await this.validarValor(datos.valorId);

    const formato = await this.repo.actualizar(id, datos);
    if (!formato) throw new HttpError(404, "Formato no encontrado");

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Actualización",
      entidad: "Formato",
      registro: formato.nombre,
    });

    return { formato };
  }

  async eliminar(id: string) {
    const formato = await this.repo.detalleEliminacion(id);
    if (!formato) throw new HttpError(404, "Formato no encontrado");

    // Los formatos de referencia conservan sus registros: se desactivan en lugar de borrarse.
    if (formato.esReferencia) {
      await this.repo.desactivar(id);
      await registrarAuditoria({
        usuario: this.usuario.nombre,
        accion: "Desactivación",
        entidad: "Formato",
        registro: formato.nombre,
      });
      return { ok: true as const, desactivado: true as const };
    }

    await this.repo.eliminar(id);
    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Eliminación",
      entidad: "Formato",
      registro: formato.nombre,
    });

    return { ok: true as const };
  }

  async registros(formatoId: string) {
    if (!(await this.repo.activo(formatoId))) throw new HttpError(404, "Formato no encontrado");
    return { registros: await this.repo.listarRegistros(formatoId) };
  }

  async sincronizarRegistros(formatoId: string, cambios: CambiosRegistros) {
    const campos = await this.repo.campos(formatoId);
    if (!campos) throw new HttpError(404, "Formato no encontrado");
    // Solo se guardan los campos del formato; los que falten quedan vacíos.
    const normalizar = (valores: Record<string, string>) =>
      Object.fromEntries(campos.map((campo) => [campo, (valores[campo] ?? "").trim()]));
    const resultado = await this.repo.sincronizarRegistros(
      formatoId,
      {
        crear: cambios.crear.map((fila) => ({ id: crypto.randomUUID(), valores: normalizar(fila.valores), orden: fila.orden })),
        actualizar: cambios.actualizar.map((fila) => ({ ...fila, valores: normalizar(fila.valores) })),
        eliminar: cambios.eliminar,
      },
      this.usuario.nombre,
    );
    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Diligenciamiento",
      entidad: "Formato",
      registro: formatoId,
      nuevo: `${resultado.creados} nueva(s), ${resultado.actualizados} editada(s), ${resultado.eliminados} eliminada(s)`,
    });
    return { ...resultado, registros: await this.repo.listarRegistros(formatoId) };
  }

  async exportar(formatoId: string, datos: { filas: Array<Record<string, string>>; proyecto?: { nombre: string; entidad?: string } | null }) {
    const formato = (await this.repo.listar()).find((f) => f.id === formatoId);
    if (!formato) throw new HttpError(404, "Formato no encontrado");
    const contenido = await exportarFormatoExcel({
      formato: { id: formato.id, nombre: formato.nombre, campos: formato.campos },
      filas: datos.filas,
      proyecto: datos.proyecto ?? null,
    });
    return { nombre: formato.nombre, contenido };
  }

  async crearRegistro(formatoId: string, valores: Record<string, string>) {
    const campos = await this.repo.campos(formatoId);
    if (!campos) throw new HttpError(404, "Formato no encontrado");

    const faltantes = campos.filter((campo) => !(campo in valores));
    if (faltantes.length) {
      throw new HttpError(400, `Faltan campos por diligenciar: ${faltantes.join(", ")}`);
    }

    const registro = await this.repo.crearRegistro(
      crypto.randomUUID(),
      formatoId,
      valores,
      this.usuario.nombre,
    );

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Diligenciamiento",
      entidad: "Formato",
      registro: formatoId,
    });

    return { registro };
  }
}
