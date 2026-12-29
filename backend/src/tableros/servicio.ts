import { registrarAuditoria } from "../audit.js";
import { esAdministrativo } from "../auth/permisos.js";
import type { UsuarioSesion } from "../auth/session.js";
import { withTx, type Db } from "../db.js";
import { HttpError } from "../http.js";
import { avisarAsignacion, avisarFlujo } from "../lib/correo.js";
import { agendarTareaEnGoogle } from "../google/conexion.js";
import {
  exigirAsignado,
  exigirGestor,
  type CambiosTarea,
  type DatosTarea,
  type Tarea,
} from "./modelos.js";
import {
  TablerosRepositorio,
  type FilaTareaActualizada,
  type FilaTareaNueva,
} from "./repositorio.js";

type Transaccion = <T>(fn: (db: Db) => Promise<T>) => Promise<T>;

/** Casos de uso de tableros y tareas. Las rutas validan la entrada y delegan aquí. */
export class TablerosServicio {
  constructor(
    private readonly usuario: UsuarioSesion,
    private readonly repo: TablerosRepositorio = new TablerosRepositorio(),
    private readonly transaccion: Transaccion = withTx,
  ) {}

  async listar() {
    return { tableros: await this.repo.listarTableros() };
  }

  async general(proyectoId: string | null, faseId: string | null) {
    const { tareas, proyectos } = await this.repo.listarGeneral(proyectoId, faseId);
    return { tareas, tableros: await this.repo.listarTableros(), proyectos };
  }

  async crearTablero(datos: { nombre: string; descripcion: string }) {
    const fila = await this.repo.crearTablero({ ...datos, creadoPor: this.usuario.id });
    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Creación",
      entidad: "Tablero",
      registro: datos.nombre,
      nuevo: datos.nombre,
    });
    return { tablero: { ...fila, totalTareas: 0 } };
  }

  async ver(tableroId: string) {
    const tablero = await this.repo.obtenerTablero(tableroId);
    if (!tablero) throw new HttpError(404, "Tablero no encontrado");
    return { tablero, tareas: await this.repo.listarTareas(tableroId) };
  }

  /** Id del tablero de tareas libres (sin proyecto). */
  async tableroLibre() {
    return { tableroId: await this.repo.tableroLibre(this.usuario.id) };
  }

  async crearTarea(tableroIdPedido: string, datos: DatosTarea) {
    // Tarea libre: sin proyecto, siempre en el tablero "Tareas libres".
    const tableroId = datos.proyectoId ? tableroIdPedido : await this.repo.tableroLibre(this.usuario.id);
    const tablero = await this.repo.proyectoDeTablero(tableroId);
    if (!tablero) throw new HttpError(404, "Tablero no encontrado");
    if (tablero.proyectoId && tablero.proyectoId !== datos.proyectoId) {
      throw new HttpError(400, "Este tablero pertenece a otro proyecto.");
    }

    const proyecto = datos.proyectoId ? await this.repo.proyecto(datos.proyectoId) : null;
    if (datos.proyectoId && !proyecto) throw new HttpError(400, "El proyecto seleccionado no existe.");

    const asignado = await this.resolverResponsable(datos.responsableId, "Sin asignar");
    const edtActividadId = proyecto ? await this.resolverEdtActividad(datos.edtActividadId, proyecto.id) : null;

    const id = await this.repo.crearTarea({
      tableroId,
      proyectoId: proyecto?.id ?? null,
      titulo: datos.titulo,
      descripcion: datos.descripcion,
      responsable: asignado.nombre ?? "Sin asignar",
      responsableId: asignado.id,
      edtActividadId,
      creadoPor: this.usuario.id,
      prioridad: datos.prioridad,
      fechaLimite: datos.fechaLimite,
      etiqueta: datos.etiqueta || "General",
    } satisfies FilaTareaNueva);

    await this.repo.sincronizarEdt(edtActividadId);
    if (edtActividadId && asignado.id) {
      await this.repo.actualizarResponsableEdt(edtActividadId, asignado.id, asignado.nombre);
    }

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Creación",
      entidad: "Tarea de tablero",
      registro: datos.titulo,
      nuevo: `${proyecto ? `Proyecto: ${proyecto.id}` : "Tarea libre"} · Por hacer`,
    });

    const tarea = await this.responder(tableroId, id);

    if (asignado.id && asignado.id !== this.usuario.id) {
      avisarAsignacion({
        usuarioId: asignado.id,
        actor: this.usuario.nombre,
        titulo: tarea.titulo,
        tablero: tarea.tableroNombre ?? "Tablero",
        proyecto: tarea.proyectoNombre,
        prioridad: tarea.prioridad,
        fechaLimite: tarea.fechaLimite,
      });
    }
    if (asignado.id && true) {
      void agendarTareaEnGoogle(asignado.id, {
        titulo: tarea.titulo,
        fechaLimite: tarea.fechaLimite,
        proyecto: tarea.proyectoNombre,
        tablero: tarea.tableroNombre,
      });
    }

    return { tarea };
  }

  async actualizarTarea(tableroId: string, tareaId: string, datos: CambiosTarea) {
    const actual = await this.cargar(tableroId, tareaId);
    const cambiaResponsable =
      datos.responsableId !== undefined && datos.responsableId !== actual.responsableId;

    if (cambiaResponsable) exigirGestor(this.usuario, actual);

    const asignado = cambiaResponsable
      ? await this.resolverResponsable(datos.responsableId, null)
      : { id: actual.responsableId, nombre: null };

    const vuelveAPorHacer =
      cambiaResponsable &&
      !asignado.id &&
      actual.columna !== "por-hacer" &&
      actual.columna !== "completado";

    const cambiaEdt = datos.edtActividadId !== undefined;
    const edtActividadId = cambiaEdt
      ? await this.resolverEdtActividad(datos.edtActividadId, actual.proyectoId)
      : actual.edtActividadId;

    const fila: FilaTareaActualizada = {
      tareaId,
      tableroId,
      titulo: datos.titulo ?? null,
      descripcion: datos.descripcion ?? null,
      cambiaResponsable,
      responsable: asignado.nombre,
      responsableId: asignado.id,
      prioridad: datos.prioridad ?? null,
      cambiaFechaLimite: datos.fechaLimite !== undefined,
      fechaLimite: datos.fechaLimite ?? null,
      etiqueta: datos.etiqueta ?? null,
      vuelveAPorHacer,
      cambiaEdt,
      edtActividadId,
    };
    await this.repo.actualizarTarea(fila);

    if (cambiaEdt) {
      await this.repo.sincronizarEdt(actual.edtActividadId);
      await this.repo.sincronizarEdt(edtActividadId);
      await this.repo.sincronizarDocumentosAdjuntos(tareaId);
    }
    if (cambiaResponsable && edtActividadId) {
      await this.repo.actualizarResponsableEdt(edtActividadId, asignado.id, asignado.nombre);
    }

    if (cambiaResponsable) {
      await registrarAuditoria({
        usuario: this.usuario.nombre,
        accion: "Asignación",
        entidad: "Tarea de tablero",
        registro: actual.titulo,
        previo: `Responsable: ${actual.responsable}`,
        nuevo: `Responsable: ${asignado.nombre ?? "Sin asignar"}`,
      });
    }

    const tarea = await this.responder(tableroId, tareaId);

    if (cambiaResponsable && asignado.id && asignado.id !== this.usuario.id) {
      avisarAsignacion({
        usuarioId: asignado.id,
        actor: this.usuario.nombre,
        titulo: tarea.titulo,
        tablero: tarea.tableroNombre ?? "Tablero",
        proyecto: tarea.proyectoNombre,
        prioridad: tarea.prioridad,
        fechaLimite: tarea.fechaLimite,
      });
    }
    if (asignado.id && cambiaResponsable) {
      void agendarTareaEnGoogle(asignado.id, {
        titulo: tarea.titulo,
        fechaLimite: tarea.fechaLimite,
        proyecto: tarea.proyectoNombre,
        tablero: tarea.tableroNombre,
      });
    }

    return { tarea };
  }

  async entendido(tableroId: string, tareaId: string) {
    const actual = await this.cargar(tableroId, tareaId);
    if (actual.columna !== "por-hacer") {
      throw new HttpError(400, "La tarea ya fue iniciada.");
    }
    exigirAsignado(this.usuario, actual);

    await this.repo.moverColumna(tableroId, tareaId, "en-curso");
    await this.repo.sincronizarEdt(actual.edtActividadId);

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Inicio de tarea",
      entidad: "Tarea de tablero",
      registro: actual.titulo,
      previo: "Por hacer",
      nuevo: "En curso",
    });

    avisarFlujo({ tipo: "inicio", tarea: actual, actor: this.usuario });

    return { tarea: await this.responder(tableroId, tareaId) };
  }

  async enviarRevision(tableroId: string, tareaId: string) {
    const actual = await this.cargar(tableroId, tareaId);
    if (actual.columna !== "en-curso") {
      throw new HttpError(400, "Solo una tarea en curso puede enviarse a revisión.");
    }
    exigirAsignado(this.usuario, actual);

    const evidencias = await this.repo.comentarioYAdjuntoRecientes(
      tareaId,
      this.usuario.id,
      actual.ultimaDevolucionEn,
    );
    if (!evidencias.comentario) {
      throw new HttpError(
        400,
        "Agrega un comentario con lo realizado antes de enviar la tarea a revisión.",
      );
    }
    if (!evidencias.adjunto) {
      throw new HttpError(
        400,
        "Adjunta al menos una evidencia o documento de lo realizado antes de enviar a revisión.",
      );
    }

    await this.repo.moverColumna(tableroId, tareaId, "en-revision");
    await this.repo.sincronizarEdt(actual.edtActividadId);

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Envío a revisión",
      entidad: "Tarea de tablero",
      registro: actual.titulo,
      previo: "En curso",
      nuevo: "En revisión",
    });

    avisarFlujo({ tipo: "revision", tarea: actual, actor: this.usuario });

    return { tarea: await this.responder(tableroId, tareaId) };
  }

  async aprobar(tableroId: string, tareaId: string) {
    const actual = await this.cargar(tableroId, tareaId);
    if (actual.columna !== "en-revision") {
      throw new HttpError(400, "Solo una tarea en revisión puede aprobarse.");
    }
    exigirGestor(this.usuario, actual);

    // La actividad EDT no puede quedar completada si le falta su documento
    // obligatorio o si aún tiene requisitos previos pendientes.
    if (actual.edtActividadId) {
      const bloqueo = await this.repo.bloqueoEdt(actual.edtActividadId);
      if (bloqueo) {
        throw new HttpError(
          400,
          `No se puede aprobar todavía: ${bloqueo} Carga el documento o completa los requisitos en la pestaña EDT.`,
        );
      }
    }

    await this.repo.aprobarTarea(tableroId, tareaId);
    await this.repo.aprobarDocumentosDeTarea(tareaId);
    await this.repo.sincronizarEdt(actual.edtActividadId);

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Aprobación",
      entidad: "Tarea de tablero",
      registro: actual.titulo,
      previo: "En revisión",
      nuevo: "Completado",
    });

    avisarFlujo({ tipo: "aprobada", tarea: actual, actor: this.usuario });

    return { tarea: await this.responder(tableroId, tareaId) };
  }

  async devolver(tableroId: string, tareaId: string, motivo: string) {
    const actual = await this.cargar(tableroId, tareaId);
    if (actual.columna !== "en-revision") {
      throw new HttpError(400, "Solo una tarea en revisión puede devolverse.");
    }
    exigirGestor(this.usuario, actual);

    await this.transaccion(async (db) => {
      await this.repo.devolverTareaEnTx(db, tableroId, tareaId);
      await this.repo.insertarComentario(db, {
        tareaId,
        usuarioId: this.usuario.id,
        autor: this.usuario.nombre,
        contenido: `Corrección solicitada: ${motivo}`,
      });
    });
    await this.repo.sincronizarEdt(actual.edtActividadId);

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Devolución",
      entidad: "Tarea de tablero",
      registro: actual.titulo,
      previo: "En revisión",
      nuevo: `En curso · ${motivo}`,
    });

    avisarFlujo({ tipo: "devuelta", tarea: actual, actor: this.usuario, motivo });

    return { tarea: await this.responder(tableroId, tareaId) };
  }

  async eliminar(tableroId: string, tareaId: string) {
    if (!esAdministrativo(this.usuario)) {
      throw new HttpError(403, "Solo un administrador puede eliminar tareas.");
    }

    const eliminada = await this.repo.eliminarTarea(tableroId, tareaId);
    if (!eliminada) throw new HttpError(404, "Tarea no encontrada");

    await this.repo.sincronizarEdt(eliminada.edtActividadId);

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Eliminación",
      entidad: "Tarea de tablero",
      registro: eliminada.titulo,
    });

    return { ok: true as const };
  }

  private async cargar(tableroId: string, tareaId: string): Promise<Tarea> {
    const tarea = await this.repo.cargarTarea(tableroId, tareaId);
    if (!tarea) throw new HttpError(404, "Tarea no encontrada");
    return tarea;
  }

  private async responder(tableroId: string, tareaId: string) {
    return this.cargar(tableroId, tareaId);
  }

  private async resolverResponsable(
    responsableId: string | null | undefined,
    texto: string | null,
  ): Promise<{ id: string | null; nombre: string | null }> {
    if (responsableId === undefined) return { id: null, nombre: texto };
    if (responsableId === null) return { id: null, nombre: "Sin asignar" };

    const nombre = await this.repo.usuarioActivo(responsableId);
    if (!nombre) {
      throw new HttpError(400, "El responsable seleccionado no existe o está inactivo.");
    }
    return { id: responsableId, nombre };
  }

  private async resolverEdtActividad(
    edtActividadId: string | null | undefined,
    proyectoId: string | null,
  ): Promise<string | null> {
    if (!edtActividadId) return null;
    if (!proyectoId) {
      throw new HttpError(400, "Selecciona un proyecto antes de vincular una actividad EDT.");
    }
    const id = await this.repo.edtActividadDelProyecto(edtActividadId, proyectoId);
    if (!id) {
      throw new HttpError(400, "La actividad EDT seleccionada no pertenece al proyecto de la tarea.");
    }
    return id;
  }
}
