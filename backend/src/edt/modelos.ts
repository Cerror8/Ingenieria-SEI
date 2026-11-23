import { HttpError } from "../http.js";
import { estructuraPorId, normalizarCarpeta } from "../lib/estructura.js";
import type { FaseEdt, TipoContrato } from "../lib/edtFases.js";

export type { FaseEdt, TipoContrato };

export const ESTADOS_EDT = ["Completado", "En ejecución", "No realizado"] as const;
export type EstadoEdt = (typeof ESTADOS_EDT)[number];

export const TIPOS_ACTIVIDAD_EDT = ["Actividad", "Documento", "Acta"] as const;
export type TipoActividadEdt = (typeof TIPOS_ACTIVIDAD_EDT)[number];

export const PRIORIDADES_EDT = ["Alta", "Media", "Baja"] as const;
export type PrioridadEdt = (typeof PRIORIDADES_EDT)[number];

export type ContactoExternoEdt = {
  id: string;
  nombre: string;
  email: string;
  organizacion: string;
  activo: boolean;
};

export type RequisitoActividadEdt = {
  id: string;
  nombre: string;
  estado: EstadoEdt;
  tipo: TipoActividadEdt;
  noAplica: boolean;
  tieneDocumento: boolean;
  requiereDocumento: boolean;
};

export type ActividadEdtFila = {
  id: string;
  proyectoId: string;
  faseId: string | null;
  etapa: number;
  padreId: string | null;
  nombre: string;
  descripcion: string;
  tipo: TipoActividadEdt;
  plantillaClave: string | null;
  prioridad: PrioridadEdt;
  requiereDocumento: boolean;
  noAplica: boolean;
  carpeta: string | null;
  responsable: string | null;
  responsableId: string | null;
  contactoExternoId: string | null;
  correoEnviadoEn: string | null;
  contactoExterno: ContactoExternoEdt | null;
  fechaCumplimiento: string | null;
  estado: EstadoEdt;
  orden: number;
  documentos: number;
  tareas: number;
  requisitos: RequisitoActividadEdt[];
  formatos: Array<{ id: string; nombre: string }>;
  indicadores: Array<{ id: string; nombre: string }>;
};

export type ProyectoEdt = {
  id: string;
  nombre: string;
  liderId: string | null;
  estructura: string | null;
  tipoContrato: TipoContrato;
};

export type DatosActividadEdt = {
  nombre: string;
  descripcion: string;
  tipo: TipoActividadEdt;
  prioridad: PrioridadEdt;
  requiereDocumento?: boolean;
  noAplica?: boolean;
  carpeta?: string | null;
  responsable?: string | null;
  responsableId?: string | null;
  contactoExternoId?: string | null;
  fechaCumplimiento?: string | null;
  estado?: EstadoEdt;
  requisitoIds?: string[];
  formatoIds?: string[];
};

export type NuevaActividadEdt = DatosActividadEdt & { faseId: string };

export type CambiosActividadEdt = Partial<
  DatosActividadEdt & { faseId: string; padreId: string | null }
>;

export type DatosFaseEdt = {
  nombre: string;
  descripcion: string;
  dependeDeFaseId?: string | null;
};

/** Campos presentes en el cuerpo del PATCH; distingue «no enviado» de «enviado como null». */
export type CamposEnviados = ReadonlySet<string>;

export type ContextoTransicion = {
  noAplica?: boolean;
  requiereDocumento?: boolean;
  subproductosPendientes?: string[];
  padreCompletado?: string | null;
};

export function validarCarpetaEdt(
  carpeta: string | null | undefined,
  estructuraId: string | null,
): string | null {
  if (carpeta == null || carpeta === "") return null;
  const ruta = carpeta.trim().replaceAll("\\", "/");
  const normalizada = normalizarCarpeta(ruta);
  if (!normalizada || normalizada !== ruta) {
    throw new HttpError(400, `Carpeta no válida: ${ruta}`);
  }
  const estructura = estructuraId ? estructuraPorId(estructuraId) : null;
  if (!estructura) {
    throw new HttpError(400, "El proyecto no tiene una estructura documental definida.");
  }
  const valida = estructura.carpetas.find(
    (permitida) => permitida.toLowerCase() === normalizada.toLowerCase(),
  );
  if (!valida) {
    throw new HttpError(400, `La carpeta no pertenece a la estructura del proyecto: ${normalizada}`);
  }
  return valida;
}

export class ActividadEdt {
  readonly id: string;
  readonly proyectoId: string;
  readonly faseId: string | null;
  readonly etapa: number;
  readonly padreId: string | null;
  readonly nombre: string;
  readonly descripcion: string;
  readonly tipo: TipoActividadEdt;
  readonly plantillaClave: string | null;
  readonly prioridad: PrioridadEdt;
  readonly requiereDocumento: boolean;
  readonly noAplica: boolean;
  readonly carpeta: string | null;
  readonly responsable: string | null;
  readonly responsableId: string | null;
  readonly contactoExternoId: string | null;
  readonly correoEnviadoEn: string | null;
  readonly contactoExterno: ContactoExternoEdt | null;
  readonly fechaCumplimiento: string | null;
  readonly estado: EstadoEdt;
  readonly orden: number;
  readonly documentos: number;
  readonly tareas: number;
  readonly requisitos: RequisitoActividadEdt[];
  readonly formatos: Array<{ id: string; nombre: string }>;
  readonly indicadores: Array<{ id: string; nombre: string }>;

  constructor(fila: ActividadEdtFila) {
    this.id = fila.id;
    this.proyectoId = fila.proyectoId;
    this.faseId = fila.faseId;
    this.etapa = fila.etapa;
    this.padreId = fila.padreId;
    this.nombre = fila.nombre;
    this.descripcion = fila.descripcion;
    this.tipo = fila.tipo;
    this.plantillaClave = fila.plantillaClave;
    this.prioridad = fila.prioridad;
    this.requiereDocumento = fila.requiereDocumento;
    this.noAplica = fila.noAplica;
    this.carpeta = fila.carpeta;
    this.responsable = fila.responsable;
    this.responsableId = fila.responsableId;
    this.contactoExternoId = fila.contactoExternoId;
    this.correoEnviadoEn = fila.correoEnviadoEn;
    this.contactoExterno = fila.contactoExterno;
    this.fechaCumplimiento = fila.fechaCumplimiento;
    this.estado = fila.estado;
    this.orden = fila.orden;
    this.documentos = fila.documentos;
    this.tareas = fila.tareas;
    this.requisitos = fila.requisitos;
    this.formatos = fila.formatos;
    this.indicadores = fila.indicadores;
  }

  get requisitosVisibles(): RequisitoActividadEdt[] {
    return this.requisitos.filter((requisito) => !requisito.noAplica);
  }

  get requisitosPendientes(): RequisitoActividadEdt[] {
    return this.requisitosVisibles.filter(
      (requisito) =>
        requisito.estado !== "Completado" ||
        (requisito.requiereDocumento && !requisito.tieneDocumento),
    );
  }

  faltaDocumento(requiere: boolean = this.requiereDocumento): boolean {
    return requiere && this.documentos === 0;
  }

  /** Única fuente de verdad de la máquina de estados del EDT. */
  exigirTransicion(estado: EstadoEdt, contexto: ContextoTransicion = {}): void {
    const noAplica = contexto.noAplica ?? this.noAplica;
    const requiereDocumento = contexto.requiereDocumento ?? this.requiereDocumento;

    if (noAplica) {
      if (estado === "Completado") {
        throw new HttpError(
          400,
          "La actividad está marcada como no aplica. Actívala antes de completarla.",
        );
      }
      return;
    }

    if (estado === "Completado") {
      const subproductos = contexto.subproductosPendientes ?? [];
      if (subproductos.length) {
        throw new HttpError(
          400,
          `La actividad no puede completarse antes que sus subproductos: ${subproductos.join(", ")}.`,
        );
      }
      const requisitos = this.requisitosPendientes.map((requisito) => requisito.nombre || "Sin nombre");
      if (requisitos.length) {
        throw new HttpError(
          400,
          `Antes de completar esta actividad deben estar completos y con documento: ${requisitos.join(", ")}.`,
        );
      }
      if (this.faltaDocumento(requiereDocumento)) {
        throw new HttpError(
          400,
          "Esta actividad exige un documento. Carga el archivo antes de marcarla como completada.",
        );
      }
      return;
    }

    if (contexto.padreCompletado) {
      throw new HttpError(
        400,
        `La actividad principal "${contexto.padreCompletado}" ya está completada. Reábrala antes de cambiar el estado de su subproducto.`,
      );
    }
  }
}
