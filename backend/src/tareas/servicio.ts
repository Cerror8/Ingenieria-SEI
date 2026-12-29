import { registrarAuditoria } from "../audit.js";
import { esAdministrativo } from "../auth/permisos.js";
import type { UsuarioSesion } from "../auth/session.js";
import { HttpError } from "../http.js";
import {
  archivoDirectoSchema,
  eliminarArchivo,
  guardarArchivo,
  verificarSubidaDirecta,
} from "../lib/almacen.js";
import { carpetaSubidas } from "../lib/carpetas.js";
import type { ComentarioFila, TareaRef } from "./modelos.js";
import { TareasRepositorio } from "./repositorio.js";

const CARPETA = carpetaSubidas("tareas");

export type ArchivoRecibido = {
  path: string;
  filename: string;
  originalname: string;
  mimetype?: string;
  size?: number;
};

export type OpcionesAdjunto = {
  archivo?: ArchivoRecibido;
  directo: boolean;
  archivoDirecto: unknown;
  fechaDocumento?: string | null;
};

/** Casos de uso de comentarios y adjuntos de tareas de tablero. */
export class TareasServicio {
  constructor(
    private readonly usuario: UsuarioSesion,
    private readonly repo: TareasRepositorio = new TareasRepositorio(),
  ) {}

  private async cargarTarea(tableroId: string, tareaId: string): Promise<TareaRef> {
    const tarea = await this.repo.tarea(tableroId, tareaId);
    if (!tarea) throw new HttpError(404, "Tarea no encontrada");
    return tarea;
  }

  async comentarios(tableroId: string, tareaId: string) {
    await this.cargarTarea(tableroId, tareaId);
    return { comentarios: await this.repo.listarComentarios(tareaId) };
  }

  async agregarComentario(tableroId: string, tareaId: string, contenido: string) {
    await this.cargarTarea(tableroId, tareaId);
    const comentario: ComentarioFila = await this.repo.crearComentario(
      tareaId,
      this.usuario.id,
      this.usuario.nombre,
      contenido,
    );
    return { comentario };
  }

  async eliminarComentario(tableroId: string, tareaId: string, comentarioId: string) {
    await this.cargarTarea(tableroId, tareaId);

    const comentario = await this.repo.comentario(comentarioId, tareaId);
    if (!comentario) throw new HttpError(404, "Comentario no encontrado");
    if (comentario.usuarioId !== this.usuario.id && !esAdministrativo(this.usuario)) {
      throw new HttpError(403, "Solo el autor o un administrador pueden eliminar el comentario.");
    }

    await this.repo.eliminarComentario(comentarioId);
    return { ok: true as const };
  }

  async adjuntos(tableroId: string, tareaId: string) {
    await this.cargarTarea(tableroId, tareaId);
    return { adjuntos: await this.repo.listarAdjuntos(tareaId) };
  }

  async agregarAdjunto(tableroId: string, tareaId: string, opciones: OpcionesAdjunto) {
    const { archivo, directo } = opciones;
    let clave: string | null = null;

    try {
      const tarea = await this.cargarTarea(tableroId, tareaId);

      const meta = directo ? archivoDirectoSchema.parse(opciones.archivoDirecto) : null;
      const info = meta ? await verificarSubidaDirecta(meta.ruta, "tareas") : null;
      const nombreArchivo = meta?.nombre ?? archivo!.originalname;
      clave = meta?.ruta ?? (await guardarArchivo(archivo!, "tareas"));

      const adjunto = await this.repo.crearAdjunto({
        tareaId,
        usuarioId: this.usuario.id,
        nombre: nombreArchivo.slice(0, 255),
        ruta: clave,
        mime: meta?.mime ?? archivo?.mimetype ?? null,
        tamano: info?.tamano ?? archivo?.size ?? 0,
        fechaDocumento: /^\d{4}-\d{2}-\d{2}$/.test(opciones.fechaDocumento ?? "") ? opciones.fechaDocumento! : null,
      });

      await registrarAuditoria({
        usuario: this.usuario.nombre,
        accion: "Creación",
        entidad: "Adjunto de tarea",
        registro: tarea.titulo,
        nuevo: nombreArchivo,
      });

      return {
        adjunto: {
          ...adjunto,
          usuarioId: this.usuario.id,
          subidoPor: this.usuario.nombre,
          autorFoto: this.usuario.fotoUrl,
        },
      };
    } catch (e) {
      if (clave) await eliminarArchivo(clave, CARPETA);
      throw e;
    }
  }

  async archivo(tableroId: string, tareaId: string, adjuntoId: string) {
    await this.cargarTarea(tableroId, tareaId);
    const adjunto = await this.repo.adjunto(adjuntoId, tareaId);
    if (!adjunto) throw new HttpError(404, "Adjunto no encontrado");
    return { adjunto };
  }

  async eliminarAdjunto(tableroId: string, tareaId: string, adjuntoId: string) {
    const tarea = await this.cargarTarea(tableroId, tareaId);

    const adjunto = await this.repo.adjunto(adjuntoId, tareaId);
    if (!adjunto) throw new HttpError(404, "Adjunto no encontrado");
    if (adjunto.usuarioId !== this.usuario.id && !esAdministrativo(this.usuario)) {
      throw new HttpError(403, "Solo quien subió el archivo o un administrador pueden eliminarlo.");
    }

    await this.repo.eliminarAdjunto(adjuntoId);
    await eliminarArchivo(adjunto.ruta, CARPETA);

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Eliminación",
      entidad: "Adjunto de tarea",
      registro: tarea.titulo,
      previo: adjunto.nombre,
    });

    return { ok: true as const };
  }
}
