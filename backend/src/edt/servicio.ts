import { registrarAuditoria } from "../audit.js";
import { HttpError } from "../http.js";
import { guardarBuffer } from "../lib/almacen.js";
import { carpetaSubidas } from "../lib/carpetas.js";
import {
  avisarAsignacionEdt,
  avisarCompletadaEdt,
  construirCorreoActividad,
  direccionRespuestaActividad,
  enviarCorreo,
} from "../lib/correo.js";
import { imapConfigurado, sincronizarCorreosEntrantes } from "../lib/correoEntrante.js";
import { registrarDocumentosDeAdjuntosDeProyecto } from "../lib/adjuntosEdt.js";
import {
  TIPOS_CONTRATO,
  etiquetaFase,
  plantillaDe,
  type FaseEdt,
} from "../lib/edtFases.js";
import {
  ActividadEdt,
  validarCarpetaEdt,
  type ActividadEdtFila,
  type CambiosActividadEdt,
  type CamposEnviados,
  type ContextoTransicion,
  type DatosFaseEdt,
  type EstadoEdt,
  type NuevaActividadEdt,
  type ProyectoEdt,
} from "./modelos.js";
import { EdtRepositorio } from "./repositorio.js";

const CARPETA = carpetaSubidas();

/** Casos de uso del EDT. Las rutas sólo validan la entrada y delegan aquí. */
export class EdtServicio {
  constructor(
    private readonly usuario: string,
    private readonly actorEmail = "",
    private readonly repo: EdtRepositorio = new EdtRepositorio(),
  ) {}

  async obtenerEdt(proyectoId: string) {
    return this.responderEdt(await this.repo.proyecto(proyectoId));
  }

  async crearFase(proyectoId: string, datos: DatosFaseEdt): Promise<{ fase: FaseEdt }> {
    const proyecto = await this.repo.proyecto(proyectoId);
    const fases = await this.repo.asegurarFases(proyecto);
    const anterior = datos.dependeDeFaseId ?? fases.at(-1)?.id ?? null;
    if (anterior) await this.faseDelProyecto(anterior, proyecto.id);

    const fase = await this.repo.crearFase(proyecto.id, datos.nombre, datos.descripcion, anterior);
    await this.repo.crearTableroDeFase(proyecto, fase);

    await registrarAuditoria({
      usuario: this.usuario,
      accion: "Creación",
      entidad: "Fase EDT",
      registro: proyecto.id,
      nuevo: fase.nombre,
    });

    return { fase };
  }

  async actualizarFase(
    id: string,
    datos: { nombre?: string; descripcion?: string; dependeDeFaseId?: string | null },
  ): Promise<{ fase: FaseEdt }> {
    const actual = await this.repo.fase(id);

    if (datos.dependeDeFaseId) {
      if (datos.dependeDeFaseId === actual.id) {
        throw new HttpError(400, "Una fase no puede depender de sí misma.");
      }
      await this.faseDelProyecto(datos.dependeDeFaseId, actual.proyectoId);
    }

    const fase = await this.repo.actualizarFase(actual.id, datos);
    await this.repo.renombrarTableroDeFase(
      actual.id,
      `${etiquetaFase(fase)} · ${fase.nombre}`.slice(0, 120),
    );

    await registrarAuditoria({
      usuario: this.usuario,
      accion: "Actualización",
      entidad: "Fase EDT",
      registro: actual.proyectoId,
      previo: actual.nombre,
      nuevo: fase.nombre,
    });

    return { fase };
  }

  async eliminarFase(id: string): Promise<{ ok: true }> {
    const actual = await this.repo.fase(id);
    if (actual.esPrincipal) {
      throw new HttpError(400, "Las fases principales no se pueden eliminar; puedes renombrarlas.");
    }

    await this.repo.eliminarFase(actual.id);
    await this.repo.recalcularAvance(actual.proyectoId);

    await registrarAuditoria({
      usuario: this.usuario,
      accion: "Eliminación",
      entidad: "Fase EDT",
      registro: actual.proyectoId,
      previo: actual.nombre,
    });

    return { ok: true };
  }

  async crearActividad(
    proyectoId: string,
    datos: NuevaActividadEdt,
    enviados: CamposEnviados,
  ): Promise<{ actividad: ActividadEdtFila; fase: FaseEdt }> {
    const proyecto = await this.repo.proyecto(proyectoId);
    const fase = await this.faseDelProyecto(datos.faseId, proyecto.id);

    const contacto = datos.contactoExternoId
      ? await this.repo.contactoActivo(datos.contactoExternoId)
      : null;
    const responsable = contacto
      ? { id: null, nombre: contacto.nombre }
      : await this.resolverResponsable(
          datos.responsableId,
          datos.responsable,
          enviados.has("responsableId"),
        );
    const requiereDocumento =
      datos.requiereDocumento ?? (datos.tipo === "Documento" || datos.tipo === "Acta");
    const carpeta = validarCarpetaEdt(datos.carpeta, proyecto.estructura);

    const id = await this.repo.crearActividad({
      proyectoId: proyecto.id,
      faseId: fase.id,
      etapa: Math.min(3, fase.orden),
      nombre: datos.nombre,
      descripcion: datos.descripcion,
      tipo: datos.tipo,
      prioridad: datos.prioridad,
      requiereDocumento,
      noAplica: datos.noAplica ?? false,
      carpeta,
      responsableNombre: responsable.nombre,
      responsableId: responsable.id,
      contactoExternoId: contacto?.id ?? null,
      fechaCumplimiento: datos.fechaCumplimiento ?? null,
      estado: datos.noAplica ? "No realizado" : datos.estado ?? "No realizado",
    });
    const actividad = await this.repo.actividad(id);

    if (datos.requisitoIds?.length) {
      await this.repo.guardarRequisitos(actividad.id, proyecto.id, datos.requisitoIds);
    }
    if (datos.formatoIds?.length) {
      await this.repo.guardarFormatos(actividad.id, datos.formatoIds);
    }

    await this.repo.crearTareaDeActividad(proyecto, fase, actividad);
    await this.repo.sincronizarHito(actividad.id);
    await this.repo.recalcularAvance(proyecto.id);

    await registrarAuditoria({
      usuario: this.usuario,
      accion: "Creación",
      entidad: "Actividad EDT",
      registro: proyecto.id,
      nuevo: `${datos.nombre || "Sin nombre"} · ${fase.nombre}`,
    });

    if (responsable.id || responsable.nombre || contacto) {
      avisarAsignacionEdt({
        responsableId: responsable.id,
        responsable: responsable.nombre,
        actor: this.usuario,
        actorEmail: this.actorEmail,
        actividad: actividad.nombre || "Sin nombre",
        proyecto: proyecto.nombre,
        fase: fase.nombre,
        prioridad: actividad.prioridad,
        fecha: actividad.fechaCumplimiento,
      });
    }

    return { actividad, fase };
  }

  async actualizarActividad(
    id: string,
    datos: CambiosActividadEdt,
    enviados: CamposEnviados,
  ): Promise<{ actividad: ActividadEdtFila }> {
    const actual = new ActividadEdt(await this.repo.actividad(id));
    const proyecto = await this.repo.proyecto(actual.proyectoId);

    const fase = datos.faseId
      ? await this.faseDelProyecto(datos.faseId, proyecto.id)
      : actual.faseId
        ? await this.repo.fase(actual.faseId)
        : (await this.repo.asegurarFases(proyecto))[0];
    const etapa = datos.faseId ? Math.min(3, fase.orden) : actual.etapa;
    const padreId = datos.padreId === undefined ? actual.padreId : datos.padreId;
    if (padreId) await this.validarPadre(padreId, actual.proyectoId, etapa, actual.id);

    const requiereDocumento =
      datos.requiereDocumento ??
      (datos.tipo
        ? datos.tipo === "Documento" || datos.tipo === "Acta"
        : actual.requiereDocumento);
    const noAplica = datos.noAplica ?? actual.noAplica;
    const estado: EstadoEdt = noAplica ? "No realizado" : datos.estado ?? actual.estado;

    actual.exigirTransicion(estado, {
      ...(await this.contextoDeTransicion(actual, estado, noAplica)),
      requiereDocumento,
    });

    const pideContacto = enviados.has("contactoExternoId");
    const cambiaResponsable =
      pideContacto || enviados.has("responsableId") || enviados.has("responsable");
    const contacto =
      pideContacto && datos.contactoExternoId
        ? await this.repo.contactoActivo(datos.contactoExternoId)
        : null;
    const responsable = contacto
      ? { id: null, nombre: contacto.nombre }
      : cambiaResponsable
        ? await this.resolverResponsable(
            datos.responsableId,
            datos.responsable,
            enviados.has("responsableId"),
          )
        : undefined;
    const carpeta =
      datos.carpeta !== undefined ? validarCarpetaEdt(datos.carpeta, proyecto.estructura) : undefined;

    await this.repo.actualizarActividad({
      id: actual.id,
      faseId: fase.id,
      etapa,
      padreId: padreId ?? null,
      nombre: datos.nombre,
      descripcion: datos.descripcion,
      tipo: datos.tipo,
      prioridad: datos.prioridad,
      requiereDocumento: datos.requiereDocumento,
      carpeta,
      responsable,
      fechaCumplimiento: enviados.has("fechaCumplimiento")
        ? datos.fechaCumplimiento ?? null
        : undefined,
      estado: noAplica ? "No realizado" : datos.estado ?? null,
      noAplica,
      contactoExternoId: pideContacto ? contacto?.id ?? null : undefined,
    });

    if (datos.requisitoIds !== undefined) {
      await this.repo.guardarRequisitos(actual.id, proyecto.id, datos.requisitoIds);
    }
    if (datos.formatoIds !== undefined) {
      await this.repo.guardarFormatos(actual.id, datos.formatoIds);
    }

    await this.repo.sincronizarTareas(actual.id);
    await this.repo.sincronizarHito(actual.id);
    await this.repo.recalcularAvance(actual.proyectoId);

    const actualizada = await this.repo.actividad(actual.id);
    await registrarAuditoria({
      usuario: this.usuario,
      accion: "Actualización",
      entidad: "Actividad EDT",
      registro: actual.proyectoId,
      previo: `${actual.nombre || "Sin nombre"} · ${actual.estado}`,
      nuevo: `${actualizada.nombre || "Sin nombre"} · ${actualizada.estado}`,
    });

    const cambioAsignacion =
      actualizada.responsableId !== actual.responsableId ||
      actualizada.contactoExternoId !== actual.contactoExternoId ||
      (actualizada.responsable?.trim() ?? "") !== (actual.responsable?.trim() ?? "");
    const asignada = Boolean(
      actualizada.responsableId ||
        actualizada.responsable?.trim() ||
        actualizada.contactoExternoId,
    );
    if (cambiaResponsable && cambioAsignacion && asignada) {
      avisarAsignacionEdt({
        responsableId: actualizada.responsableId,
        responsable: actualizada.responsable,
        actor: this.usuario,
        actorEmail: this.actorEmail,
        actividad: actualizada.nombre || "Sin nombre",
        proyecto: proyecto.nombre,
        fase: fase.nombre,
        prioridad: actualizada.prioridad,
        fecha: actualizada.fechaCumplimiento,
      });
    }

    if (actual.estado !== "Completado" && actualizada.estado === "Completado") {
      avisarCompletadaEdt({
        responsableId: actualizada.responsableId,
        responsable: actualizada.responsable,
        actor: this.usuario,
        actorEmail: this.actorEmail,
        actividad: actualizada.nombre || "Sin nombre",
        proyecto: proyecto.nombre,
        fase: fase.nombre,
      });
    }

    return { actividad: actualizada };
  }

  async eliminarActividad(id: string): Promise<{ ok: true }> {
    const actual = await this.repo.actividad(id);

    await this.repo.eliminarTareasDeActividad(actual.id);
    await this.repo.eliminarActividad(actual.id);
    await this.repo.recalcularAvance(actual.proyectoId);

    await registrarAuditoria({
      usuario: this.usuario,
      accion: "Eliminación",
      entidad: "Actividad EDT",
      registro: actual.proyectoId,
      previo: `${actual.nombre || "Sin nombre"} · ${actual.estado}`,
    });

    return { ok: true };
  }

  async cargarPlantilla(proyectoId: string) {
    const proyecto = await this.repo.proyecto(proyectoId);
    const tipo = TIPOS_CONTRATO.includes(proyecto.tipoContrato)
      ? proyecto.tipoContrato
      : "Interventoría";

    const resumen = await this.repo.sembrarPlantilla(proyecto.id, tipo);
    await this.repo.recalcularAvance(proyecto.id);

    await registrarAuditoria({
      usuario: this.usuario,
      accion: "Creación",
      entidad: "Actividad EDT",
      registro: proyecto.id,
      nuevo: `Checklist ${tipo} · ${resumen.actividadesCreadas} actividad(es) nueva(s)`,
    });

    return {
      ...(await this.responderEdt(proyecto)),
      plantilla: tipo,
      fasesPlantilla: plantillaDe(tipo).length,
      creados: resumen.actividadesCreadas,
      tablerosCreados: resumen.tablerosCreados,
      tareasCreadas: resumen.tareasCreadas,
    };
  }

  async enviarCorreo(
    actividadId: string,
    mensaje: string,
  ): Promise<{ ok: true; asunto: string; enviadoEn: string | null; documentoId: string | null }> {
    const actividad = await this.repo.actividad(actividadId);
    const contacto = actividad.contactoExterno;
    if (!contacto) {
      throw new HttpError(400, "La actividad no tiene una persona externa asignada.");
    }

    const proyecto = await this.repo.proyectoParaCorreo(actividad.proyectoId);
    if (!proyecto) throw new HttpError(404, "Proyecto no encontrado");

    let fase = `Etapa ${actividad.etapa}`;
    if (actividad.faseId) {
      const resumenFase = await this.repo.faseResumen(actividad.faseId);
      if (resumenFase) fase = etiquetaFase(resumenFase);
    }

    const abreviatura =
      proyecto.nombreCorto?.trim() || proyecto.numeroContrato?.trim() || actividad.proyectoId;
    const contenido = construirCorreoActividad({
      para: contacto.email,
      contacto: contacto.nombre,
      token: actividad.id,
      referencia: proyecto.nombre,
      abreviatura,
      numeroContrato: proyecto.numeroContrato,
      fase,
      actividad: actividad.nombre,
      descripcion: actividad.descripcion ?? "",
      orden: actividad.orden,
      fecha: actividad.fechaCumplimiento,
      formatos: actividad.formatos.map((formato) => formato.nombre),
      mensaje,
    });

    const responderA = direccionRespuestaActividad(actividad.id);
    const asunto = responderA ? contenido.asunto : `${contenido.asunto} [SEI-ACT:${actividad.id}]`;
    const enviado = await enviarCorreo({
      para: contacto.email,
      ...contenido,
      asunto,
      responderA: responderA ?? undefined,
    });
    if (!enviado) throw new HttpError(502, "No se pudo enviar el correo.");

    const html = Buffer.from(contenido.html, "utf8");
    const nombreArchivo = `Correo enviado - ${asunto}`.slice(0, 200);
    const clave = await guardarBuffer(
      html,
      `${nombreArchivo}.html`,
      "text/html",
      "documentos",
      CARPETA,
    );

    const documentoId = await this.repo.guardarDocumentoCorreo({
      nombre: nombreArchivo,
      carpeta: actividad.carpeta,
      usuario: this.usuario,
      proyectoId: actividad.proyectoId,
      archivoNombre: `${nombreArchivo}.html`.slice(0, 255),
      archivoRuta: clave,
      tamano: html.length,
      actividadId: actividad.id,
    });

    const enviadoEn = await this.repo.marcarCorreoEnviado(actividad.id);
    await this.repo.recalcularAvance(actividad.proyectoId);

    await registrarAuditoria({
      usuario: this.usuario,
      accion: "Actualización",
      entidad: "Actividad EDT",
      registro: actividad.proyectoId,
      nuevo: `Correo enviado a ${contacto.email} · ${contacto.nombre}`,
    });

    return { ok: true, asunto, enviadoEn, documentoId };
  }

  async sincronizarCorreos(proyectoId?: string | null) {
    const adjuntos = proyectoId
      ? await registrarDocumentosDeAdjuntosDeProyecto(proyectoId)
      : 0;

    if (!imapConfigurado()) {
      if (!proyectoId) {
        throw new HttpError(503, "La recepción de correo (IMAP) no está configurada.");
      }
      return {
        revisados: 0,
        registrados: 0,
        documentos: 0,
        ignorados: 0,
        adjuntos,
        correo: false,
      };
    }

    const resultado = await sincronizarCorreosEntrantes();
    await registrarAuditoria({
      usuario: this.usuario,
      accion: "Actualización",
      entidad: "Correo entrante",
      registro: "IMAP",
      nuevo: `${resultado.registrados} correo(s) · ${resultado.documentos} documento(s) · ${adjuntos} adjunto(s) integrados`,
    });
    return { ...resultado, adjuntos, correo: true };
  }

  private async responderEdt(proyecto: ProyectoEdt) {
    return {
      proyecto: {
        id: proyecto.id,
        nombre: proyecto.nombre,
        tipoContrato: proyecto.tipoContrato,
        estructura: proyecto.estructura,
      },
      fases: await this.repo.asegurarFases(proyecto),
      actividades: await this.repo.listarActividades(proyecto.id),
      plantillaEdt: plantillaDe(proyecto.tipoContrato).map((fase) => ({
        clave: fase.clave,
        nombre: fase.nombre,
        actividades: fase.actividades.map((actividad) => ({
          clave: actividad.clave,
          nombre: actividad.nombre,
        })),
      })),
    };
  }

  private async faseDelProyecto(faseId: string, proyectoId: string): Promise<FaseEdt> {
    const fase = await this.repo.fase(faseId);
    if (fase.proyectoId !== proyectoId) {
      throw new HttpError(400, "La fase no pertenece al proyecto.");
    }
    return fase;
  }

  private async resolverResponsable(
    responsableId: string | null | undefined,
    texto: string | null | undefined,
    enviadoId: boolean,
  ): Promise<{ id: string | null; nombre: string | null }> {
    if (enviadoId) {
      if (!responsableId) return { id: null, nombre: null };
      const nombre = await this.repo.usuarioActivo(responsableId);
      if (!nombre) {
        throw new HttpError(400, "El responsable seleccionado no existe o está inactivo.");
      }
      return { id: responsableId, nombre };
    }
    return { id: null, nombre: texto?.trim() || null };
  }

  private async validarPadre(
    padreId: string,
    proyectoId: string,
    etapa: number,
    propioId?: string,
  ): Promise<void> {
    if (propioId && padreId === propioId) {
      throw new HttpError(400, "Una actividad no puede ser subproducto de sí misma.");
    }
    const padre = await this.repo.padreParaValidar(padreId, proyectoId);
    if (!padre) throw new HttpError(400, "La actividad predecesora no existe en este proyecto.");
    if (padre.padreId) {
      throw new HttpError(400, "Un subproducto no puede tener subproductos propios.");
    }
    if (padre.etapa !== etapa) {
      throw new HttpError(400, "La actividad predecesora debe pertenecer a la misma etapa.");
    }
    if (propioId && (await this.repo.tieneHijos(propioId))) {
      throw new HttpError(400, "Una actividad con subproductos no puede convertirse en subproducto.");
    }
  }

  /** Consulta sólo lo que la regla necesita, para conservar el orden de los errores. */
  private async contextoDeTransicion(
    actividad: ActividadEdt,
    estado: EstadoEdt,
    noAplica: boolean,
  ): Promise<ContextoTransicion> {
    if (noAplica) return { noAplica };
    if (estado === "Completado") {
      return {
        subproductosPendientes: await this.repo.subproductosPendientes(actividad.id),
      };
    }
    if (actividad.padreId) {
      return { padreCompletado: await this.repo.padreCompletado(actividad.padreId) };
    }
    return {};
  }
}
