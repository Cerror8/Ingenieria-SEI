import path from "node:path";
import { registrarAuditoria } from "../audit.js";
import type { ArchivoSubido } from "../documentos/modelos.js";
import { HttpError } from "../http.js";
import {
  archivoDirectoSchema,
  eliminarArchivo,
  guardarArchivo,
  verificarSubidaDirecta,
} from "../lib/almacen.js";
import { carpetaSubidas } from "../lib/carpetas.js";
import {
  NOMBRE_RAIZ,
  RAICES,
  normalizarRuta,
  validarSegmento,
  type DatosCarpetaPersonal,
} from "./modelos.js";
import { PersonalRepositorio } from "./repositorio.js";

const CARPETA = carpetaSubidas();

export type OpcionesSubidaPersonal = {
  archivo?: ArchivoSubido;
  directo: boolean;
  archivoDirecto: unknown;
  fechaDocumento: string;
};

export type ArbolPersonal = {
  raices: Array<{
    raiz: string;
    nombre: string;
    carpetas: Array<{ id: string; nombre: string; ruta: string; archivos: number }>;
    documentos: Array<{
      id: string;
      carpetaId: string;
      nombre: string;
      archivoNombre: string | null;
      archivoMime: string | null;
      archivoTamano: number | null;
      creadoEn: Date;
    }>;
  }>;
};

/** Espacio privado de archivos de cada usuario. */
export class PersonalServicio {
  constructor(
    private readonly usuarioId: string,
    private readonly usuarioNombre: string,
    private readonly repo: PersonalRepositorio = new PersonalRepositorio(),
  ) {}

  async arbol(): Promise<ArbolPersonal> {
    await this.repo.asegurarRaices(this.usuarioId);
    const carpetas = await this.repo.listarCarpetas(this.usuarioId);
    const archivos = await this.repo.listarArchivos(this.usuarioId);

    return {
      raices: RAICES.map((raiz) => ({
        raiz,
        nombre: NOMBRE_RAIZ[raiz],
        carpetas: carpetas
          .filter((carpeta) => carpeta.raiz === raiz)
          .map((carpeta) => ({
            id: carpeta.id,
            nombre: carpeta.nombre,
            ruta: carpeta.ruta,
            archivos: carpeta.archivos,
          })),
        documentos: archivos
          .filter((archivo) =>
            carpetas.some((carpeta) => carpeta.id === archivo.carpetaId && carpeta.raiz === raiz),
          )
          .map((archivo) => ({
            id: archivo.id,
            carpetaId: archivo.carpetaId,
            nombre: archivo.nombre,
            archivoNombre: archivo.archivoNombre,
            archivoMime: archivo.archivoMime,
            archivoTamano: archivo.archivoTamano,
            creadoEn: archivo.creadoEn,
          })),
      })),
    };
  }

  async crearCarpeta(datos: DatosCarpetaPersonal) {
    const nombre = validarSegmento(datos.nombre);
    const rutaPadre = datos.rutaPadre ? normalizarRuta(datos.rutaPadre) : "";
    await this.repo.asegurarRaices(this.usuarioId);

    if (rutaPadre) {
      const existentes = await this.repo.carpetasEnRuta(this.usuarioId, datos.raiz, rutaPadre);
      if (!existentes.some((carpeta) => carpeta.ruta === rutaPadre)) {
        throw new HttpError(404, "La carpeta padre no existe");
      }
    }

    const ruta = rutaPadre ? `${rutaPadre}/${nombre}` : nombre;
    try {
      const carpeta = await this.repo.crearCarpeta(this.usuarioId, datos.raiz, ruta, nombre);
      await registrarAuditoria({
        usuario: this.usuarioNombre,
        accion: "Creación",
        entidad: "Carpeta personal",
        registro: ruta,
        nuevo: NOMBRE_RAIZ[datos.raiz],
      });
      return { carpeta };
    } catch (e) {
      if ((e as { code?: string }).code === "23505") {
        throw new HttpError(409, "Ya existe una carpeta con ese nombre en esta ubicación");
      }
      throw e;
    }
  }

  async subir(carpetaId: string, opciones: OpcionesSubidaPersonal) {
    const carpeta = await this.repo.carpeta(this.usuarioId, carpetaId);
    if (!carpeta) throw new HttpError(404, "Carpeta no encontrada");

    const { archivo, directo } = opciones;
    const subcarpeta = `personal/${this.usuarioId}`;
    const meta = directo ? archivoDirectoSchema.parse(opciones.archivoDirecto) : null;
    if (!meta && !archivo) throw new HttpError(400, "Adjunta un archivo");

    const info = meta ? await verificarSubidaDirecta(meta.ruta, subcarpeta) : null;
    const nombreArchivo = meta?.nombre ?? archivo!.originalname;
    const clave = meta?.ruta ?? (await guardarArchivo(archivo!, subcarpeta));
    let confirmado = false;

    try {
      const registro = await this.repo.insertarArchivo({
        usuarioId: this.usuarioId,
        carpetaId,
        nombre: path.parse(nombreArchivo).name.slice(0, 200) || nombreArchivo.slice(0, 200),
        archivoNombre: nombreArchivo.slice(0, 255),
        archivoRuta: clave,
        archivoMime: meta?.mime ?? archivo?.mimetype ?? null,
        archivoTamano: info?.tamano ?? archivo?.size ?? 0,
        fechaDocumento: opciones.fechaDocumento,
      });
      confirmado = true;

      await registrarAuditoria({
        usuario: this.usuarioNombre,
        accion: "Creación",
        entidad: "Archivo personal",
        registro: carpeta.ruta || NOMBRE_RAIZ[carpeta.raiz],
        nuevo: nombreArchivo,
      });

      return { archivo: registro };
    } catch (e) {
      if (!confirmado) await eliminarArchivo(clave, CARPETA);
      throw e;
    }
  }

  async descargar(id: string) {
    const archivo = await this.repo.archivo(this.usuarioId, id);
    if (!archivo) throw new HttpError(404, "Archivo no encontrado");
    return archivo;
  }

  async eliminarArchivo(id: string) {
    const archivo = await this.repo.archivo(this.usuarioId, id);
    if (!archivo) throw new HttpError(404, "Archivo no encontrado");

    await this.repo.eliminarArchivo(this.usuarioId, id);
    await eliminarArchivo(archivo.archivoRuta, CARPETA);

    await registrarAuditoria({
      usuario: this.usuarioNombre,
      accion: "Eliminación",
      entidad: "Archivo personal",
      registro: archivo.nombre,
      previo: archivo.archivoNombre ?? archivo.nombre,
    });
    return { ok: true };
  }

  async eliminarCarpeta(id: string) {
    const carpeta = await this.repo.carpeta(this.usuarioId, id);
    if (!carpeta) throw new HttpError(404, "Carpeta no encontrada");
    if (!carpeta.ruta) throw new HttpError(400, "No se puede eliminar la carpeta principal");

    const carpetas = await this.repo.carpetasEnRuta(this.usuarioId, carpeta.raiz, carpeta.ruta);
    const ids = carpetas.map((item) => item.id);
    const archivos = await this.repo.archivosEnCarpetas(this.usuarioId, ids);

    await this.repo.eliminarCarpeta(this.usuarioId, carpeta.raiz, carpeta.ruta);
    for (const archivo of archivos) {
      await eliminarArchivo(archivo.archivoRuta, CARPETA);
    }

    await registrarAuditoria({
      usuario: this.usuarioNombre,
      accion: "Eliminación",
      entidad: "Carpeta personal",
      registro: carpeta.ruta,
      previo: `${carpetas.length} carpeta(s) · ${archivos.length} archivo(s)`,
    });
    return { ok: true };
  }
}
