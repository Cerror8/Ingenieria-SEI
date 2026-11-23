import crypto from "node:crypto";
import path from "node:path";
import { registrarAuditoria } from "../audit.js";
import type { UsuarioSesion } from "../auth/session.js";
import { HttpError } from "../http.js";
import {
  archivoDirectoSchema,
  eliminarArchivo,
  guardarArchivo,
  rutaLocalParaLeer,
  verificarSubidaDirecta,
} from "../lib/almacen.js";
import { carpetaSubidas } from "../lib/carpetas.js";
import type { CambiosValor, DatosTabla, DatosValor } from "./modelos.js";
import { ValoresRepositorio } from "./repositorio.js";

const CARPETA = carpetaSubidas();

export type ArchivoRecibido = {
  path: string;
  filename: string;
  originalname: string;
  mimetype?: string;
  size?: number;
};

export type OpcionesArchivo = {
  archivo?: ArchivoRecibido;
  directo: boolean;
  archivoDirecto: unknown;
};

/** Casos de uso de valores de referencia y sus tablas analizadas. */
export class ValoresServicio {
  constructor(
    private readonly usuario: UsuarioSesion,
    private readonly repo: ValoresRepositorio = new ValoresRepositorio(),
  ) {}

  async listar() {
    return { valores: await this.repo.listar() };
  }

  async crear(datos: DatosValor, opciones: OpcionesArchivo) {
    const { archivo, directo } = opciones;
    let clave: string | null = null;

    try {
      const meta = directo ? archivoDirectoSchema.parse(opciones.archivoDirecto) : null;
      const info = meta ? await verificarSubidaDirecta(meta.ruta, "valores") : null;

      const nombreArchivo = meta?.nombre ?? archivo!.originalname;
      clave = meta?.ruta ?? (await guardarArchivo(archivo!, "valores"));
      const nombre = datos.nombre?.trim() || path.parse(nombreArchivo).name;

      const valor = await this.repo.crear({
        id: crypto.randomUUID(),
        nombre,
        tipo: datos.tipo,
        descripcion: datos.descripcion ?? null,
        archivoNombre: nombreArchivo.slice(0, 255),
        ruta: clave,
        mime: meta?.mime ?? archivo?.mimetype ?? null,
        tamano: info?.tamano ?? archivo?.size ?? 0,
        subidoPor: this.usuario.nombre,
      });

      await registrarAuditoria({
        usuario: this.usuario.nombre,
        accion: "Creación",
        entidad: "Valor de referencia",
        registro: nombre,
        nuevo: `${datos.tipo} · ${nombreArchivo}`,
      });

      clave = null;
      return { valor };
    } catch (e) {
      if (clave) await eliminarArchivo(clave, CARPETA);
      throw e;
    }
  }

  async actualizar(id: string, datos: CambiosValor) {
    const valor = await this.repo.actualizar(id, datos);
    if (!valor) throw new HttpError(404, "Valor no encontrado");

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Actualización",
      entidad: "Valor de referencia",
      registro: valor.nombre,
    });

    return { valor };
  }

  async reemplazarArchivo(id: string, opciones: OpcionesArchivo) {
    const actual = await this.repo.archivoActual(id);
    if (!actual) throw new HttpError(404, "Valor no encontrado");

    const { archivo, directo } = opciones;
    let clave: string | null = null;

    try {
      const meta = directo ? archivoDirectoSchema.parse(opciones.archivoDirecto) : null;
      const info = meta ? await verificarSubidaDirecta(meta.ruta, "valores") : null;

      const nombreArchivo = meta?.nombre ?? archivo!.originalname;
      clave = meta?.ruta ?? (await guardarArchivo(archivo!, "valores"));

      const valor = await this.repo.actualizarArchivo(id, {
        nombreArchivo: nombreArchivo.slice(0, 255),
        ruta: clave,
        mime: meta?.mime ?? archivo?.mimetype ?? null,
        tamano: info?.tamano ?? archivo?.size ?? 0,
        subidoPor: this.usuario.nombre,
      });
      if (!valor) throw new HttpError(404, "Valor no encontrado");

      // La versión anterior deja de existir cuando la nueva quedó registrada.
      if (clave !== actual.ruta) await eliminarArchivo(actual.ruta, CARPETA);
      clave = null;

      await registrarAuditoria({
        usuario: this.usuario.nombre,
        accion: "Actualización",
        entidad: "Valor de referencia",
        registro: actual.nombre,
        nuevo: nombreArchivo,
      });

      return { valor };
    } catch (e) {
      if (clave) await eliminarArchivo(clave, CARPETA);
      throw e;
    }
  }

  async eliminar(id: string) {
    const valor = await this.repo.eliminar(id);
    if (!valor) throw new HttpError(404, "Valor no encontrado");

    await eliminarArchivo(valor.ruta, CARPETA);

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Eliminación",
      entidad: "Valor de referencia",
      registro: valor.nombre,
    });

    return { ok: true as const };
  }

  async tablas(valorId: string) {
    if (!(await this.repo.existe(valorId))) throw new HttpError(404, "Valor no encontrado");
    return { tablas: await this.repo.listarTablas(valorId) };
  }

  async tabla(valorId: string, tablaId: string) {
    const tabla = await this.repo.tablaConFilas(valorId, tablaId);
    if (!tabla) throw new HttpError(404, "Tabla no encontrada");
    return { tabla };
  }

  async crearTabla(valorId: string, datos: DatosTabla) {
    const nombre = await this.repo.nombre(valorId);
    if (!nombre) throw new HttpError(404, "Valor no encontrado");

    const filas = datos.filas.map((fila) =>
      Array.from({ length: datos.columnas.length }, (_, indice) => fila[indice] ?? ""),
    );
    const totalFilas = filas.length;

    const tabla = await this.repo.guardarTabla({
      id: crypto.randomUUID(),
      valorId,
      hoja: datos.hoja,
      filaCabecera: datos.filaCabecera,
      columnas: datos.columnas,
      filas,
      totalFilas,
      truncada: datos.truncada ?? false,
      analizadaPor: this.usuario.nombre,
    });

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Análisis",
      entidad: "Valor de referencia",
      registro: nombre,
      nuevo: `Hoja “${datos.hoja}” · ${totalFilas} fila(s) · ${datos.columnas.length} columna(s)`,
    });

    return { tabla };
  }

  async eliminarTabla(valorId: string, tablaId: string) {
    const tabla = await this.repo.eliminarTabla(valorId, tablaId);
    if (!tabla) throw new HttpError(404, "Tabla no encontrada");

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Eliminación",
      entidad: "Tabla de valor",
      registro: tabla.nombre,
      previo: `Hoja “${tabla.hoja}”`,
    });

    return { ok: true as const };
  }

  async estilos(valorId: string, hoja: string) {
    if (!hoja) throw new HttpError(400, "Indica la hoja a consultar");

    const valor = await this.repo.archivo(valorId);
    if (!valor) throw new HttpError(404, "Valor no encontrado");
    if (!/\.xlsx$/i.test(valor.nombre) && !/\.xlsx$/i.test(valor.ruta)) {
      return { estilos: {} };
    }

    const ruta = await rutaLocalParaLeer(valor.ruta, CARPETA);

    try {
      const { estilosDeHoja } = await import("../lib/estilosExcel.js");
      return { estilos: await estilosDeHoja(ruta, hoja, 300) };
    } catch {
      return { estilos: {} };
    }
  }

  async archivo(valorId: string) {
    const valor = await this.repo.archivo(valorId);
    if (!valor) throw new HttpError(404, "Valor no encontrado");
    return valor;
  }
}
