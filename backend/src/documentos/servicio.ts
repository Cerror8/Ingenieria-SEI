import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { registrarAuditoria } from "../audit.js";
import { withTx, type Db } from "../db.js";
import { HttpError } from "../http.js";
import {
  archivoDirectoSchema,
  eliminarArchivo,
  guardarArchivo,
  guardarBuffer,
  leerArchivo,
  verificarSubidaDirecta,
} from "../lib/almacen.js";
import { carpetaSubidas } from "../lib/carpetas.js";
import { estructuraPorId, normalizarCarpeta } from "../lib/estructura.js";
import {
  EXTENSIONES,
  LIMITE_ARCHIVO,
  LIMITE_PAQUETE,
  MANIFIESTO,
  MAX_ENTRADAS,
  MIME_POR_EXTENSION,
  TIPOS,
  carpetaDeCarga,
  carpetaDeEntrada,
  estadoValido,
  entradaManifiestoSchema,
  normalizarRuta,
  rutaSeguraZip,
  rutaUnica,
  sanearSegmento,
  siguienteVersion,
  tipoDeRuta,
  versionMayor,
  type ArchivoSubido,
  type CambiosDocumento,
  type DatosDocumento,
  type DocumentoExistente,
  type EntradaManifiesto,
} from "./modelos.js";
import {
  DocumentosRepositorio,
  type FiltrosDocumento,
  type FilaDocumentoActualizado,
  type FilaDocumentoNuevo,
  type FilaPaqueteActualizacion,
  type FilaPaqueteNueva,
} from "./repositorio.js";

const CARPETA = carpetaSubidas();

type Transaccion = <T>(fn: (db: Db) => Promise<T>) => Promise<T>;

export type OpcionesCreacion = {
  archivo?: ArchivoSubido;
  directo: boolean;
  archivoDirecto: unknown;
};

export type OpcionesActualizacion = {
  archivo?: ArchivoSubido;
  directo: boolean;
  archivoDirecto: unknown;
  tieneCarpeta: boolean;
  tieneEdtActividad: boolean;
};

export type OpcionesImportacion = {
  archivo?: ArchivoSubido;
  archivoDirecto: unknown;
};

type Preparado = {
  archivo: string;
  clave: string;
  mime: string | null;
  tamano: number;
  tipo: string;
  carpeta: string | null;
  entrada?: EntradaManifiesto;
  existente?: DocumentoExistente;
  reutilizaArchivo?: boolean;
};

/** Casos de uso documentales. Las rutas validan la entrada HTTP y delegan aquí. */
export class DocumentosServicio {
  constructor(
    private readonly usuario: string,
    private readonly repo: DocumentosRepositorio = new DocumentosRepositorio(),
    private readonly transaccion: Transaccion = withTx,
  ) {}

  async listar(filtros: FiltrosDocumento) {
    return { documentos: await this.repo.listar(filtros) };
  }

  async crear(datos: DatosDocumento, opciones: OpcionesCreacion) {
    const { archivo, directo } = opciones;
    let clave: string | null = null;
    let confirmado = false;

    try {
      const proyecto = await this.repo.proyecto(datos.proyectoId);
      if (!proyecto) throw new HttpError(404, "Proyecto no encontrado");
      const carpeta = carpetaDeCarga(datos.carpeta, estructuraPorId(proyecto.estructura));
      const edtActividadId = await this.repo.actividadValida(datos.proyectoId, datos.edtActividadId);
      if (datos.edtActividadId && !edtActividadId) {
        throw new HttpError(400, "La actividad EDT no pertenece al proyecto.");
      }

      const meta = directo ? archivoDirectoSchema.parse(opciones.archivoDirecto) : null;
      const info = meta ? await verificarSubidaDirecta(meta.ruta, "documentos") : null;

      const nombreArchivo = meta?.nombre ?? archivo!.originalname;
      const nombre = datos.nombre?.trim() || path.parse(nombreArchivo).name;
      clave = meta?.ruta ?? (await guardarArchivo(archivo!, "documentos"));

      const fila: FilaDocumentoNuevo = {
        id: crypto.randomUUID(),
        nombre,
        tipo: datos.tipo,
        carpeta,
        version: datos.version,
        usuario: this.usuario,
        estado: datos.estado,
        proyectoId: datos.proyectoId,
        archivoNombre: nombreArchivo.slice(0, 255),
        clave,
        mime: meta?.mime ?? archivo?.mimetype ?? null,
        tamano: info?.tamano ?? archivo?.size ?? 0,
        fechaDocumento: datos.fechaDocumento,
        numeroDocumento: datos.numeroDocumento ?? null,
        edtActividadId,
      };
      const documento = await this.repo.crear(fila);
      // La auditoría no debe provocar la eliminación de un archivo ya referenciado.
      confirmado = true;

      await registrarAuditoria({
        usuario: this.usuario,
        accion: "Creación",
        entidad: "Documento",
        registro: nombre,
        nuevo: `${datos.tipo}${carpeta ? ` · ${carpeta}` : ""} · ${nombreArchivo}`,
      });

      return { documento };
    } catch (e) {
      if (!confirmado && clave) await eliminarArchivo(clave, CARPETA);
      throw e;
    }
  }

  async actualizar(id: string, datos: CambiosDocumento, opciones: OpcionesActualizacion) {
    const { archivo, directo, tieneCarpeta, tieneEdtActividad } = opciones;
    let claveNueva: string | null = null;
    let confirmado = false;

    try {
      const actual = await this.repo.obtener(id);
      if (!actual) throw new HttpError(404, "Documento no encontrado");

      let carpeta: string | null = null;
      if (tieneCarpeta) {
        const proyecto = await this.repo.proyecto(actual.proyectoId);
        carpeta = carpetaDeCarga(datos.carpeta ?? "", estructuraPorId(proyecto?.estructura ?? null));
      }

      const meta = directo && opciones.archivoDirecto != null
        ? archivoDirectoSchema.parse(opciones.archivoDirecto)
        : null;
      const info = meta ? await verificarSubidaDirecta(meta.ruta, "documentos") : null;
      const edtActividadId = tieneEdtActividad
        ? await this.repo.actividadValida(actual.proyectoId, datos.edtActividadId)
        : null;
      if (tieneEdtActividad && datos.edtActividadId && !edtActividadId) {
        throw new HttpError(400, "La actividad EDT no pertenece al proyecto.");
      }

      let archivoNombre: string | null = null;
      let mime: string | null = null;
      let tamano: number | null = null;
      let version = datos.version?.trim() || actual.version;

      if (meta) {
        claveNueva = meta.ruta;
        archivoNombre = meta.nombre;
        mime = meta.mime ?? null;
        tamano = info!.tamano;
        if (!datos.version) version = siguienteVersion(actual.version);
      } else if (archivo) {
        claveNueva = await guardarArchivo(archivo, "documentos");
        archivoNombre = archivo.originalname;
        mime = archivo.mimetype ?? null;
        tamano = archivo.size;
        if (!datos.version) version = siguienteVersion(actual.version);
      }

      const fila: FilaDocumentoActualizado = {
        id: actual.id,
        proyectoId: actual.proyectoId,
        nombre: datos.nombre?.trim() || null,
        tipo: datos.tipo || null,
        tieneCarpeta,
        carpeta,
        estado: datos.estado ?? null,
        version,
        usuario: this.usuario,
        archivoNombre,
        claveNueva,
        reemplazaArchivo: Boolean(claveNueva),
        mime,
        tamano,
        tieneFechaDocumento: datos.fechaDocumento !== undefined,
        fechaDocumento: datos.fechaDocumento ?? null,
        tieneNumeroDocumento: datos.numeroDocumento !== undefined,
        numeroDocumento: datos.numeroDocumento ?? null,
        tieneEdtActividad,
        edtActividadId,
      };
      const actualizado = await this.repo.actualizar(fila);

      // Un documento espejo comparte el archivo con su adjunto: reemplazarlo no
      // debe eliminar el archivo que sigue usando la tarea.
      if (claveNueva && actual.ruta && !actual.adjuntoTareaId) {
        await eliminarArchivo(actual.ruta, CARPETA);
      }
      claveNueva = null;
      confirmado = true;

      await registrarAuditoria({
        usuario: this.usuario,
        accion: "Actualización",
        entidad: "Documento",
        registro: actualizado.nombre,
        nuevo: `${actualizado.version}${actualizado.carpeta ? ` · ${actualizado.carpeta}` : ""}${
          archivoNombre ? ` · nuevo archivo ${archivoNombre}` : " · metadatos"
        }`,
      });

      return { documento: actualizado };
    } catch (e) {
      if (!confirmado && claveNueva) await eliminarArchivo(claveNueva, CARPETA);
      throw e;
    }
  }

  async archivo(id: string) {
    const documento = await this.repo.archivo(id);
    if (!documento?.ruta) throw new HttpError(404, "El documento no tiene archivo adjunto");
    return documento;
  }

  async exportar(proyectoId: string) {
    const proyecto = await this.repo.proyecto(proyectoId);
    if (!proyecto) throw new HttpError(404, "Proyecto no encontrado");
    const estructura = estructuraPorId(proyecto.estructura);
    const documentos = await this.repo.listarParaZip(proyectoId);

    const zip = new JSZip();
    const raiz = zip.folder(proyectoId)!;
    if (estructura) {
      for (const carpeta of estructura.carpetas) raiz.folder(carpeta);
    }
    const manifiesto: EntradaManifiesto[] = [];
    const usadas = new Set<string>();
    let total = 0;

    for (const documento of documentos) {
      if (!documento.ruta) continue;

      const contenido = await leerArchivo(documento.ruta, CARPETA);
      total += contenido.byteLength;
      if (total > LIMITE_PAQUETE) {
        throw new HttpError(413, "El paquete supera el límite de 100 MB");
      }

      const tipo = TIPOS.includes(documento.tipo) ? documento.tipo : "Otros";
      const carpeta = normalizarCarpeta(documento.carpeta) ?? tipo;
      const extension =
        path.extname(documento.ruta) || path.extname(documento.archivoNombre ?? "");
      const archivo = sanearSegmento(documento.archivoNombre || `${documento.nombre}${extension}`);
      const ruta = rutaUnica(`${carpeta}/${archivo}`, usadas);
      raiz.file(ruta, contenido);
      manifiesto.push({
        id: documento.id,
        archivo: ruta,
        tipo,
        carpeta,
        nombre: documento.nombre,
        version: documento.version,
        estado: estadoValido(documento.estado) ?? undefined,
        fecha: documento.fecha,
        fechaDocumento: documento.fechaDocumento,
        numeroDocumento: documento.numeroDocumento,
        usuario: documento.usuario,
      });
    }

    raiz.file(
      MANIFIESTO,
      JSON.stringify(
        {
          proyecto: proyectoId,
          nombre: proyecto.nombre,
          estructura: proyecto.estructura,
          generadoEn: new Date().toISOString(),
          documentos: manifiesto,
        },
        null,
        2,
      ),
    );

    const paquete = await zip.generateAsync({
      type: "nodebuffer",
      compression: "DEFLATE",
      compressionOptions: { level: 6 },
    });

    await registrarAuditoria({
      usuario: this.usuario,
      accion: "Descarga",
      entidad: "Proyecto",
      registro: proyectoId,
      nuevo: `Paquete ZIP · ${manifiesto.length} documento(s)`,
    });

    const nombre = `${proyectoId}-documentos-${new Date().toISOString().slice(0, 10)}.zip`;
    return { nombre, paquete };
  }

  async importar(proyectoId: string, opciones: OpcionesImportacion) {
    const { archivo } = opciones;
    const proyecto = await this.repo.proyecto(proyectoId);
    if (!proyecto) throw new HttpError(404, "Proyecto no encontrado");
    const estructura = estructuraPorId(proyecto.estructura);

    let rutaTemporal: string | null = null;
    let rutaPaquete: string | null = null;
    const nuevasClaves: string[] = [];
    let confirmado = false;

    try {
      let contenidoPaquete: Buffer;
      if (archivo) {
        rutaTemporal = archivo.path;
        contenidoPaquete = await fs.promises.readFile(rutaTemporal);
      } else {
        const meta = archivoDirectoSchema.parse(opciones.archivoDirecto);
        if (!meta.ruta.startsWith("blob:paquetes/")) {
          throw new HttpError(400, "La ruta del paquete no es válida");
        }
        await verificarSubidaDirecta(meta.ruta, "paquetes");
        rutaPaquete = meta.ruta;
        contenidoPaquete = await leerArchivo(meta.ruta, CARPETA);
      }

      const zip = await JSZip.loadAsync(contenidoPaquete);
      const entradas = Object.values(zip.files).filter((entrada) => !entrada.dir);
      if (entradas.length > MAX_ENTRADAS) {
        throw new HttpError(413, `El ZIP supera el máximo de ${MAX_ENTRADAS} archivos`);
      }

      const archivoManifiesto = entradas.find(
        (entrada) => path.posix.basename(normalizarRuta(entrada.name)).toLowerCase() === MANIFIESTO.toLowerCase(),
      );
      let manifiesto: EntradaManifiesto[] = [];
      if (archivoManifiesto) {
        try {
          const datos = JSON.parse(await archivoManifiesto.async("string")) as {
            documentos?: unknown;
          };
          if (Array.isArray(datos.documentos)) {
            manifiesto = datos.documentos.flatMap((fila) => {
              const revisada = entradaManifiestoSchema.safeParse(fila);
              return revisada.success ? [revisada.data] : [];
            });
          }
        } catch {
          manifiesto = [];
        }
      }

      const porRuta = new Map<string, EntradaManifiesto>();
      const porArchivo = new Map<string, EntradaManifiesto>();
      for (const fila of manifiesto) {
        const ruta = normalizarRuta(fila.archivo).toLowerCase();
        porRuta.set(ruta, fila);
        porArchivo.set(path.posix.basename(ruta), fila);
      }

      const existentes = await this.repo.existentes(proyectoId);
      const porId = new Map(existentes.map((documento) => [documento.id, documento]));
      const porNombreArchivo = new Map<string, DocumentoExistente>();
      for (const documento of existentes) {
        if (documento.archivoNombre) {
          porNombreArchivo.set(documento.archivoNombre.toLowerCase(), documento);
        }
      }

      const preparados: Preparado[] = [];
      const advertencias: Array<{ archivo: string; motivo: string }> = [];
      const idsUsados = new Set<string>();
      let sinCambios = 0;
      let total = 0;

      for (const entrada of entradas) {
        const ruta = rutaSeguraZip(entrada.name);
        if (ruta.toLowerCase() === MANIFIESTO.toLowerCase()) continue;
        if (path.posix.basename(ruta).toLowerCase() === MANIFIESTO.toLowerCase()) continue;
        if (ruta.startsWith("__MACOSX/")) continue;

        const archivo = path.posix.basename(ruta);
        if (!archivo || ruta.split("/").some((parte) => parte.startsWith("."))) continue;

        const extension = path.extname(archivo).toLowerCase();
        if (!EXTENSIONES.has(extension)) {
          advertencias.push({ archivo: ruta, motivo: "Formato no permitido" });
          continue;
        }

        const contenido = await entrada.async("nodebuffer");
        if (contenido.byteLength > LIMITE_ARCHIVO) {
          advertencias.push({ archivo: ruta, motivo: "Supera el límite de 20 MB" });
          continue;
        }
        total += contenido.byteLength;
        if (total > LIMITE_PAQUETE) {
          throw new HttpError(413, "El contenido del paquete supera el límite de 100 MB");
        }

        const fila = porRuta.get(ruta.toLowerCase()) ?? porArchivo.get(archivo.toLowerCase());
        const carpeta = carpetaDeEntrada(ruta, proyectoId, estructura, fila);
        let existente =
          (fila?.id ? porId.get(fila.id) : undefined) ??
          porNombreArchivo.get(archivo.toLowerCase());
        if (existente && idsUsados.has(existente.id)) existente = undefined;
        if (existente) idsUsados.add(existente.id);

        const tipo =
          (fila?.tipo && TIPOS.includes(fila.tipo) ? fila.tipo : null) ??
          tipoDeRuta(ruta, proyectoId, estructura, existente?.tipo ?? "Otros");

        if (existente?.ruta) {
          try {
            const anterior = await leerArchivo(existente.ruta, CARPETA);
            if (anterior.equals(contenido)) {
              // El archivo no cambió, pero el manifiesto aún puede corregir sus metadatos.
              preparados.push({
                archivo, clave: existente.ruta, mime: null, tamano: contenido.byteLength,
                tipo, carpeta, entrada: fila, existente, reutilizaArchivo: true,
              });
              sinCambios += 1;
              continue;
            }
          } catch {
            // Si el archivo anterior no se puede leer, se reemplaza.
          }
        }

        const mime = MIME_POR_EXTENSION[extension] ?? null;
        const clave = await guardarBuffer(contenido, archivo, mime, "documentos", CARPETA);
        nuevasClaves.push(clave);

        preparados.push({
          archivo,
          clave,
          mime,
          tamano: contenido.byteLength,
          tipo,
          carpeta,
          entrada: fila,
          existente,
        });
      }

      const clavesAnteriores: string[] = [];
      let actualizados = 0;
      let creados = 0;

      await this.transaccion(async (db) => {
        for (const preparado of preparados) {
          const archivoNombre = preparado.archivo.slice(0, 255);

          if (preparado.existente) {
            const versionManifiesto = preparado.entrada?.version?.trim();
            const version = versionManifiesto && versionMayor(versionManifiesto, preparado.existente.version)
              ? versionManifiesto
              : preparado.reutilizaArchivo
                ? preparado.existente.version
                : siguienteVersion(preparado.existente.version);
            const estado = estadoValido(preparado.entrada?.estado) ?? preparado.existente.estado;

            const fila: FilaPaqueteActualizacion = {
              id: preparado.existente.id,
              proyectoId,
              tipo: preparado.tipo,
              carpeta: preparado.carpeta,
              version,
              estado,
              usuario: this.usuario,
              reutilizaArchivo: Boolean(preparado.reutilizaArchivo),
              archivoNombre,
              clave: preparado.clave,
              mime: preparado.mime,
              tamano: preparado.tamano,
              fechaDocumento: preparado.entrada?.fechaDocumento ?? null,
              numeroDocumento: preparado.entrada?.numeroDocumento ?? null,
            };
            await this.repo.actualizarDesdePaquete(db, fila);

            if (!preparado.reutilizaArchivo && preparado.existente.ruta) {
              clavesAnteriores.push(preparado.existente.ruta);
            }
            actualizados += 1;
            continue;
          }

          const fila: FilaPaqueteNueva = {
            id: crypto.randomUUID(),
            proyectoId,
            nombre: preparado.entrada?.nombre?.trim() || path.parse(preparado.archivo).name,
            tipo: preparado.tipo,
            carpeta: preparado.carpeta,
            version: preparado.entrada?.version?.trim() || "v1.0",
            estado: estadoValido(preparado.entrada?.estado) ?? "En revisión",
            usuario: this.usuario,
            archivoNombre,
            clave: preparado.clave,
            mime: preparado.mime,
            tamano: preparado.tamano,
            fechaDocumento: preparado.entrada?.fechaDocumento ?? null,
            numeroDocumento: preparado.entrada?.numeroDocumento ?? null,
          };
          await this.repo.insertarDesdePaquete(db, fila);
          creados += 1;
        }
      });
      confirmado = true;

      for (const clave of clavesAnteriores) {
        await eliminarArchivo(clave, CARPETA);
      }

      await registrarAuditoria({
        usuario: this.usuario,
        accion: "Actualización",
        entidad: "Documentos",
        registro: proyectoId,
        nuevo: `Paquete ZIP · ${actualizados} reemplazado(s) · ${creados} nuevo(s)`,
      });

      return {
        ok: true,
        actualizados,
        creados,
        sinCambios,
        omitidos: advertencias.length,
        advertencias,
      };
    } catch (e) {
      if (!confirmado) {
        await Promise.all(nuevasClaves.map((clave) => eliminarArchivo(clave, CARPETA)));
      }
      throw e;
    } finally {
      if (rutaTemporal) await fs.promises.unlink(rutaTemporal).catch(() => undefined);
      if (rutaPaquete) await eliminarArchivo(rutaPaquete, CARPETA);
    }
  }
}
