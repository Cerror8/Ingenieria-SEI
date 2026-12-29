import crypto from "node:crypto";
import { esAdministrativo } from "../auth/permisos.js";
import { registrarAuditoria } from "../audit.js";
import type { UsuarioSesion } from "../auth/session.js";
import { hashToken } from "../auth/session.js";
import { DocumentosServicio, type OpcionesCreacion } from "../documentos/servicio.js";
import { carpetaDeCarga, type ArchivoSubido } from "../documentos/modelos.js";
import { HttpError } from "../http.js";
import { archivoDirectoSchema } from "../lib/almacen.js";
import { avisarSubidaExterna } from "../lib/correo.js";
import { estructuraPorId } from "../lib/estructura.js";
import {
  nombreCarpeta,
  type DatosCompartido,
  type SolicitudExterna,
} from "./modelos.js";
import {
  CompartidosRepositorio,
  type FilaCompartido,
  type FilaCompartidoPublica,
} from "./repositorio.js";

export type OpcionesSubidaExterna = {
  archivo?: ArchivoSubido;
  directo: boolean;
  archivoDirecto: unknown;
  /** Fecha del documento que indica quien sube por el enlace (obligatoria). */
  fechaDocumento?: string | null;
};

export type EnlaceCompartido = {
  compartido: FilaCompartido;
  token?: string;
  enlace?: string;
};

export type VistaCompartida = {
  proyecto: { id: string; nombre: string };
  carpeta: string;
  carpetaNombre: string;
  etiqueta: string;
  permiteSubida: boolean;
  expiraEn: Date | null;
  subidaRuta: string;
  documentos: Array<{
    id: string;
    nombre: string;
    tipo: string;
    carpeta: string | null;
    version: string;
    fecha: string;
    estado: string;
    fechaDocumento: string | null;
    numeroDocumento: string | null;
    archivoNombre: string | null;
    archivoMime: string | null;
    archivoTamano: number | null;
  }>;
};

/** Comparte una carpeta de documentos mediante un enlace revocable. */
export class CompartidosServicio {
  constructor(
    private readonly usuario: UsuarioSesion,
    private readonly repo: CompartidosRepositorio = new CompartidosRepositorio(),
  ) {}

  private esGestor(liderId: string | null): boolean {
    return esAdministrativo(this.usuario) || liderId === this.usuario.id;
  }

  async crear(datos: DatosCompartido): Promise<EnlaceCompartido> {
    const proyecto = await this.repo.proyecto(datos.proyectoId);
    if (!proyecto) throw new HttpError(404, "Proyecto no encontrado");
    if (!this.esGestor(proyecto.liderId)) {
      throw new HttpError(403, "Solo el líder del proyecto o un administrador puede compartir carpetas.");
    }

    const carpeta = carpetaDeCarga(datos.carpeta, estructuraPorId(proyecto.estructura));
    if (!carpeta) throw new HttpError(400, "Selecciona una carpeta del proyecto.");

    const token = crypto.randomBytes(32).toString("base64url");
    const expiraEn = datos.diasVigencia
      ? new Date(Date.now() + datos.diasVigencia * 24 * 60 * 60 * 1000)
      : null;

    const compartido = await this.repo.crear({
      proyectoId: proyecto.id,
      carpeta,
      etiqueta: datos.etiqueta?.trim() ?? "",
      tokenHash: hashToken(token),
      tokenUltimos: token.slice(-6),
      permiteSubida: datos.permiteSubida ?? true,
      expiraEn,
      creadoPor: this.usuario.nombre,
    });

    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Creación",
      entidad: "Enlace de carpeta",
      registro: `${proyecto.id} · ${carpeta}`,
      nuevo: `${datos.etiqueta?.trim() || "Sin etiqueta"} · ${datos.permiteSubida ?? true ? "con carga" : "solo lectura"}${
        expiraEn ? ` · vence ${expiraEn.toISOString().slice(0, 10)}` : ""
      }`,
    });

    return { compartido, token, enlace: `/compartido/${token}` };
  }

  async listar(proyectoId: string, carpeta: string | null) {
    return { compartidos: await this.repo.listar(proyectoId, carpeta) };
  }

  async revocar(id: string) {
    const compartido = await this.repo.gestion(id);
    if (!compartido) throw new HttpError(404, "Enlace no encontrado");
    if (!this.esGestor(compartido.liderId)) {
      throw new HttpError(403, "Solo el líder del proyecto o un administrador puede revocar enlaces.");
    }

    await this.repo.revocar(id);
    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Actualización",
      entidad: "Enlace de carpeta",
      registro: compartido.proyectoId,
      nuevo: `Enlace revocado · ${compartido.etiqueta || "Sin etiqueta"}`,
    });
    return { ok: true };
  }

  async accesos(id: string) {
    const compartido = await this.repo.gestion(id);
    if (!compartido) throw new HttpError(404, "Enlace no encontrado");
    if (!this.esGestor(compartido.liderId)) {
      throw new HttpError(403, "Solo el líder del proyecto o un administrador puede ver los accesos.");
    }
    return { accesos: await this.repo.accesos(id) };
  }

  // ---- Acceso público ----

  private async porToken(token: string, exigirCarga = false): Promise<FilaCompartidoPublica> {
    if (!token || token.length < 20) throw new HttpError(404, "Enlace no válido");
    const compartido = await this.repo.porTokenHash(hashToken(token));
    if (!compartido) throw new HttpError(404, "Enlace no válido");
    if (compartido.revocadoEn) throw new HttpError(410, "Este enlace fue revocado");
    if (compartido.expiraEn && new Date(compartido.expiraEn).getTime() < Date.now()) {
      throw new HttpError(410, "Este enlace venció");
    }
    if (exigirCarga && !compartido.permiteSubida) {
      throw new HttpError(403, "Este enlace no permite cargar archivos");
    }
    return compartido;
  }

  async vistaPublica(token: string, solicitud: SolicitudExterna): Promise<VistaCompartida> {
    const compartido = await this.porToken(token);
    const documentos = await this.repo.documentos(compartido.proyectoId, compartido.carpeta);

    await this.repo.tocarAcceso(compartido.id);
    await this.repo.registrarAcceso(compartido.id, "Acceso", "", solicitud);

    return {
      proyecto: { id: compartido.proyectoId, nombre: compartido.proyectoNombre },
      carpeta: compartido.carpeta,
      carpetaNombre: nombreCarpeta(compartido.carpeta),
      etiqueta: compartido.etiqueta,
      permiteSubida: compartido.permiteSubida,
      expiraEn: compartido.expiraEn,
      subidaRuta: `documentos/compartido-${compartido.id}`,
      documentos: documentos.map((documento) => ({
        id: documento.id,
        nombre: documento.nombre,
        tipo: documento.tipo,
        carpeta: documento.carpeta,
        version: documento.version,
        fecha: documento.fecha,
        estado: documento.estado,
        fechaDocumento: documento.fechaDocumento,
        numeroDocumento: documento.numeroDocumento,
        archivoNombre: documento.archivoNombre,
        archivoMime: documento.archivoMime,
        archivoTamano: documento.archivoTamano,
      })),
    };
  }

  async archivoPublico(token: string, documentoId: string, solicitud: SolicitudExterna) {
    const compartido = await this.porToken(token);
    const archivo = await this.repo.archivo(compartido.proyectoId, compartido.carpeta, documentoId);
    if (!archivo?.ruta) throw new HttpError(404, "Documento no encontrado");

    await this.repo.registrarAcceso(compartido.id, "Descarga", archivo.nombre, solicitud);
    return archivo;
  }

  async subirPublico(
    token: string,
    opciones: OpcionesSubidaExterna,
    solicitud: SolicitudExterna,
  ) {
    const compartido = await this.porToken(token, true);
    const etiqueta = compartido.etiqueta.trim() || "invitado";

    if (opciones.directo) {
      const meta = archivoDirectoSchema.parse(opciones.archivoDirecto);
      const prefijo = `blob:documentos/compartido-${compartido.id}/`;
      if (!meta.ruta.startsWith(prefijo)) {
        throw new HttpError(400, "La ruta del archivo no es válida para este enlace");
      }
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(opciones.fechaDocumento ?? "")) {
      throw new HttpError(400, "Indica la fecha del documento.");
    }
    const fecha = opciones.fechaDocumento!;
    const servicio = new DocumentosServicio(`Enlace externo: ${etiqueta}`);
    const opcionesCreacion: OpcionesCreacion = {
      archivo: opciones.archivo,
      directo: opciones.directo,
      archivoDirecto: opciones.archivoDirecto,
    };

    const { documento } = await servicio.crear(
      {
        proyectoId: compartido.proyectoId,
        tipo: "Evidencias",
        carpeta: compartido.carpeta,
        version: "v1.0",
        estado: "Borrador",
        fechaDocumento: fecha,
      },
      opcionesCreacion,
    );

    await this.repo.registrarAcceso(
      compartido.id,
      "Subida",
      (documento.archivoNombre as string | null) ?? compartido.carpeta,
      solicitud,
    );

    avisarSubidaExterna({
      proyecto: compartido.proyectoNombre,
      carpeta: compartido.carpeta,
      etiqueta,
      archivo: (documento.archivoNombre as string | null) ?? "Archivo",
      liderId: compartido.liderId,
    });

    return { documento };
  }
}
