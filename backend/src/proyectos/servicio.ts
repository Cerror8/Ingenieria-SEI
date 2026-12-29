import { randomUUID } from "node:crypto";
import { accesoEdicion, asegurarAccesoProyecto, puede } from "../auth/permisos.js";
import { registrarAuditoria } from "../audit.js";
import type { UsuarioSesion } from "../auth/session.js";
import { withTx, type Db } from "../db.js";
import { HttpError } from "../http.js";
import { estructuraPorId } from "../lib/estructura.js";
import type { TipoContrato } from "../lib/edtFases.js";
import {
  PROYECTO_EJEMPLO,
  periodoSchema,
  type CambiosActividad,
  type CambiosProyecto,
  type DatosActividad,
  type DatosDesembolso,
  type DatosProyecto,
} from "./modelos.js";
import { ProyectosRepositorio, type FilaActividadNueva } from "./repositorio.js";

type Transaccion = <T>(fn: (db: Db) => Promise<T>) => Promise<T>;

/** Casos de uso de proyectos, cronograma y desembolsos. Las rutas validan y delegan aquí. */
export class ProyectosServicio {
  constructor(
    private readonly usuario: UsuarioSesion,
    private readonly repo: ProyectosRepositorio = new ProyectosRepositorio(),
    private readonly transaccion: Transaccion = withTx,
  ) {}

  async listar() {
    if (puede(this.usuario, "todos_los_proyectos")) {
      return { proyectos: await this.repo.listar() };
    }
    return { proyectos: await this.repo.listarAsignados(this.usuario.id) };
  }

  async ver(id: string) {
    await asegurarAccesoProyecto(this.usuario, id);
    const proyecto = await this.repo.obtener(id);
    if (!proyecto) throw new HttpError(404, "Proyecto no encontrado");
    const { indicadores, documentos, actividades, desembolsos } = await this.repo.detalle(id);
    // Los externos no ven los desembolsos del proyecto.
    const verDesembolsos = puede(this.usuario, "todos_los_proyectos");
    // Para un externo se informa si tiene acceso de edición (puede subir documentos).
    const miAcceso = this.usuario.rol === "externo"
      ? ((await accesoEdicion(this.usuario.id, id)) ? "edicion" : "lectura")
      : "edicion";
    return { proyecto: { ...proyecto, miAcceso }, indicadores, documentos, actividades, desembolsos: verDesembolsos ? desembolsos : [] };
  }

  async curva(id: string) {
    await asegurarAccesoProyecto(this.usuario, id);
    const curva = await this.repo.curva(id);
    if (!curva) throw new HttpError(404, "Proyecto no encontrado");
    return curva;
  }

  async eliminacion(id: string) {
    const proyecto = await this.repo.basico(id);
    if (!proyecto) throw new HttpError(404, "Proyecto no encontrado");
    const relacionados = await this.repo.contarRelacionados(proyecto);
    return {
      relacionados,
      puedeEliminar: Object.values(relacionados).every((total) => total === 0),
    };
  }

  async crear(datos: DatosProyecto) {
    const id = datos.id.toUpperCase();
    const liderId = datos.liderId ?? null;
    const estructura = datos.estructura ? estructuraPorId(datos.estructura) : null;
    if (datos.estructura && !estructura) {
      throw new HttpError(400, "La estructura documental no existe.");
    }
    if (liderId && !(await this.repo.liderActivo(liderId))) {
      throw new HttpError(400, "El líder seleccionado no existe o está inactivo.");
    }

    // Conserva los defaults anteriores, pero valida también el período efectivo al omitir fechas.
    const fechas = await this.repo.fechasEfectivas(datos.fechaInicio ?? null, datos.fechaFin ?? null);
    const periodo = periodoSchema.parse(fechas);

    const proyecto = await this.transaccion(async (db) => {
      const fila = await this.repo.crear(db, {
        id,
        nombre: datos.nombre,
        linea: datos.linea,
        responsable: datos.responsable || "Sin asignar",
        estado: datos.estado,
        avance: datos.avance,
        presupuesto: datos.presupuesto,
        ejecucionPct: datos.ejecucionPct,
        fechaInicio: periodo.fechaInicio,
        fechaFin: periodo.fechaFin,
        dependencia: datos.dependencia || "Sin definir",
        objetivo: datos.objetivo,
        liderId,
        estructura: estructura?.id ?? null,
        tipoContrato: datos.tipoContrato,
        nombreCorto: datos.nombreCorto,
        numeroContrato: datos.numeroContrato,
        organizadores: datos.organizadores,
        entidadContratante: datos.entidadContratante,
        entidadContratista: datos.entidadContratista,
        correoContacto: datos.correoContacto,
        celularContacto: datos.celularContacto,
        fechaAsignacion: datos.fechaAsignacion,
        creadoPor: this.usuario.nombre,
        presupuestoNegociacion: datos.presupuestoNegociacion,
        presupuestoEjecucion: datos.presupuestoEjecucion,
        presupuestoAlerta: datos.presupuestoAlerta,
      });
      // El checklist de fases, actividades y tableros se crea junto con el proyecto:
      // si falla el sembrado, no queda un proyecto a medio configurar.
      await this.repo.sembrarChecklist(db, id, datos.tipoContrato);
      await this.repo.registrarCorte(db, id);
      return fila;
    });

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Creación",
      entidad: "Proyecto",
      registro: id,
      nuevo: datos.nombre,
    });

    return { proyecto };
  }

  async crearEjemplo() {
    const existente = await this.repo.obtener(PROYECTO_EJEMPLO.id);
    if (existente) {
      const tipoContrato = (existente.tipoContrato as TipoContrato) ?? "Interventoría";
      await this.transaccion((db) => this.repo.sembrarChecklist(db, PROYECTO_EJEMPLO.id, tipoContrato));
      if (existente.liderId) return { proyecto: existente, creado: false };
      return {
        proyecto: await this.repo.asignarLider(PROYECTO_EJEMPLO.id, this.usuario.id),
        creado: false,
      };
    }

    const proyecto = await this.repo.crearEjemplo(this.usuario);
    await this.transaccion((db) =>
      this.repo.sembrarChecklist(db, PROYECTO_EJEMPLO.id, PROYECTO_EJEMPLO.tipoContrato),
    );

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Creación",
      entidad: "Proyecto",
      registro: PROYECTO_EJEMPLO.id,
      nuevo: `Proyecto de ejemplo: ${PROYECTO_EJEMPLO.nombre}`,
    });

    return { proyecto, creado: true };
  }

  async actualizar(id: string, datos: CambiosProyecto) {
    // Los códigos históricos se conservan; las restricciones de prefijo sólo aplican al alta.
    const proyecto = await this.transaccion(async (db) => {
      const actual = await this.repo.obtenerEnTx(db, id);
      if (!actual) throw new HttpError(404, "Proyecto no encontrado");

      periodoSchema.parse({
        fechaInicio: datos.fechaInicio ?? actual.fechaInicio,
        fechaFin: datos.fechaFin ?? actual.fechaFin,
      });

      if (datos.estructura !== undefined && datos.estructura !== actual.estructura) {
        if ((await this.repo.totalDocumentos(id)) > 0) {
          throw new HttpError(409, "No se puede cambiar la estructura de un proyecto con documentos.");
        }
        if (datos.estructura && !estructuraPorId(datos.estructura)) {
          throw new HttpError(400, "La estructura documental no existe.");
        }
      }

      if (datos.liderId && !(await this.repo.liderActivo(datos.liderId))) {
        throw new HttpError(400, "El líder seleccionado no existe o está inactivo.");
      }

      const actualizado = await this.repo.actualizar(db, id, datos);
      await this.repo.auditarEdicion(db, this.usuario.nombre, id, actual, actualizado);
      await this.repo.registrarCorte(db, id);
      return actualizado;
    });
    return { proyecto };
  }

  async crearActividad(proyectoId: string, datos: DatosActividad) {
    if (datos.mesFin < datos.mesInicio) {
      throw new HttpError(400, "El mes de fin no puede ser anterior al mes de inicio.");
    }
    if (!(await this.repo.existe(proyectoId))) {
      throw new HttpError(404, "Proyecto no encontrado");
    }
    if (datos.faseId && !(await this.repo.faseDelProyecto(datos.faseId, proyectoId))) {
      throw new HttpError(400, "La fase seleccionada no pertenece al proyecto.");
    }

    const actividad = await this.repo.crearActividad({
      id: `ACT-${randomUUID().slice(0, 8).toUpperCase()}`,
      proyectoId,
      nombre: datos.nombre,
      responsable: datos.responsable,
      mesInicio: datos.mesInicio,
      mesFin: datos.mesFin,
      avance: datos.avance,
      estado: datos.estado,
      hito: datos.hito,
      faseId: datos.faseId ?? null,
    });
    await this.repo.recalcularAvance(proyectoId);
    return { actividad };
  }

  async actualizarActividad(proyectoId: string, actividadId: string, datos: CambiosActividad) {
    const actual = await this.repo.actividad(actividadId, proyectoId);
    if (!actual) throw new HttpError(404, "Actividad no encontrada");
    if (actual.edtActividadId) {
      throw new HttpError(409, "Este hito se genera desde el EDT: edítalo en la pestaña EDT.");
    }

    const mesInicio = datos.mesInicio ?? actual.mesInicio;
    const mesFin = datos.mesFin ?? actual.mesFin;
    if (mesFin < mesInicio) {
      throw new HttpError(400, "El mes de fin no puede ser anterior al mes de inicio.");
    }

    const faseId = datos.faseId !== undefined ? datos.faseId : actual.faseId;
    if (faseId && faseId !== actual.faseId && !(await this.repo.faseDelProyecto(faseId, proyectoId))) {
      throw new HttpError(400, "La fase seleccionada no pertenece al proyecto.");
    }

    const actividad = await this.repo.actualizarActividad({
      id: actividadId,
      proyectoId,
      nombre: datos.nombre ?? actual.nombre,
      responsable: datos.responsable ?? actual.responsable,
      mesInicio,
      mesFin,
      avance: datos.avance ?? actual.avance,
      estado: datos.estado ?? actual.estado,
      hito: datos.hito ?? actual.hito,
      faseId,
    } satisfies FilaActividadNueva);
    await this.repo.recalcularAvance(proyectoId);
    return { actividad };
  }

  async eliminarActividad(proyectoId: string, actividadId: string) {
    const actual = await this.repo.actividad(actividadId, proyectoId);
    if (!actual) throw new HttpError(404, "Actividad no encontrada");
    if (actual.edtActividadId) {
      throw new HttpError(409, "Este hito se genera desde el EDT: se retira al quitar el responsable o la fecha.");
    }
    if (!(await this.repo.eliminarActividad(actividadId, proyectoId))) {
      throw new HttpError(404, "Actividad no encontrada");
    }
    await this.repo.recalcularAvance(proyectoId);
    return { ok: true as const };
  }

  async crearDesembolso(proyectoId: string, datos: DatosDesembolso) {
    if (!(await this.repo.existe(proyectoId))) {
      throw new HttpError(404, "Proyecto no encontrado");
    }
    return { desembolso: await this.repo.crearDesembolso(proyectoId, datos) };
  }

  async eliminarDesembolso(proyectoId: string, desembolsoId: string) {
    if (!(await this.repo.eliminarDesembolso(desembolsoId, proyectoId))) {
      throw new HttpError(404, "Desembolso no encontrado");
    }
    return { ok: true as const };
  }

  async eliminar(id: string, opciones: { forzar: boolean }) {
    await this.transaccion(async (db) => {
      const proyecto = await this.repo.obtenerEnTx(db, id);
      if (!proyecto) throw new HttpError(404, "Proyecto no encontrado");

      await this.repo.bloquearInformes(db);
      const relacionados = await this.repo.contarRelacionados(proyecto, db);
      const hayRelacionados = Object.values(relacionados).some((total) => total > 0);
      if (hayRelacionados) {
        if (!opciones.forzar) {
          const detalle = Object.entries(relacionados)
            .map(([tipo, total]) => `${tipo}: ${total}`)
            .join(", ");
          throw new HttpError(
            409,
            `No se puede eliminar un proyecto con registros relacionados (${detalle}).`,
          );
        }
        await this.repo.cascada(db, id, proyecto.nombre);
      }

      await this.repo.eliminarProyecto(db, id);
      await this.repo.auditarEliminacion(
        db,
        this.usuario.nombre,
        id,
        proyecto,
        relacionados,
        opciones.forzar && hayRelacionados,
      );
    });
    return { ok: true as const };
  }
}
