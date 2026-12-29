import type {
  AdjuntoTarea,
  AlcanceNotificaciones,
  AuditEntry,
  CalendarioDatos,
  ComentarioTarea,
  Desembolso,
  Document,
  EventoCalendario,
  GanttActivity,
  Indicator,
  IndicatorStatus,
  NotificacionTarea,
  NuevoEvento,
  Project,
  ProjectStatus,
  Report,
  Rol,
  TareaPersonal,
  TareaTablero,
  Usuario,
  UsuarioAdmin,
  UsuarioAsignable,
} from "../types";

const API_URL = (
  (import.meta.env.VITE_API_URL as string | undefined) ??
  (import.meta.env.PROD ? "/api" : "http://localhost:4000/api")
).replace(/\/$/, "");

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

type Opciones = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
};

async function request<T>(path: string, opciones: Opciones = {}): Promise<T> {
  let respuesta: Response;

  try {
    respuesta = await fetch(`${API_URL}${path}`, {
      method: opciones.method ?? "GET",
      credentials: "include",
      headers: opciones.body ? { "Content-Type": "application/json" } : undefined,
      body: opciones.body ? JSON.stringify(opciones.body) : undefined,
    });
  } catch {
    throw new ApiError(0, "No se pudo conectar con el servidor. Verifica que el backend esté activo.");
  }

  const datos = (await respuesta.json().catch(() => ({}))) as { error?: string };

  if (!respuesta.ok) {
    if (respuesta.status === 404 && !datos.error) {
      // Sin mensaje JSON: quien respondió no conoce la ruta (backend anterior todavía abierto en ese puerto).
      throw new ApiError(404, `El servidor en ${API_URL} no tiene esta función: está corriendo una versión anterior del backend. Ciérralo y vuelve a iniciarlo.`);
    }
    throw new ApiError(respuesta.status, datos.error ?? `Ocurrió un error inesperado (HTTP ${respuesta.status}).`);
  }

  return datos as T;
}

const query = (params: Record<string, string | undefined>) => {
  const activos = Object.entries(params).filter(([, v]) => v) as [string, string][];
  return activos.length ? `?${new URLSearchParams(activos).toString()}` : "";
};

const tareaPath = (tableroId: string, tareaId: string) =>
  `/tableros/${encodeURIComponent(tableroId)}/tareas/${encodeURIComponent(tareaId)}`;

async function subirArchivo<T>(
  path: string,
  datos: FormData,
  metodo: "POST" | "PATCH" = "POST",
): Promise<T> {
  let respuesta: Response;
  try {
    respuesta = await fetch(`${API_URL}${path}`, {
      method: metodo,
      credentials: "include",
      body: datos,
    });
  } catch {
    throw new ApiError(0, "No se pudo conectar con el servidor. Verifica que el backend esté activo.");
  }

  const json = (await respuesta.json().catch(() => ({}))) as { error?: string };
  if (!respuesta.ok) throw new ApiError(respuesta.status, json.error ?? "No se pudo subir el archivo");
  return json as T;
}

type ArchivoEnBlob = { nombre: string; ruta: string; mime: string | null; tamano: number };
type CarpetaSubida = "documentos" | "valores" | "tareas" | "paquetes" | "personal" | "licitaciones";

let soporteSubidaDirecta: Promise<boolean> | null = null;

function admiteSubidaDirecta() {
  if (!soporteSubidaDirecta) {
    soporteSubidaDirecta = request<{ directo: boolean }>("/archivos/config")
      .then((r) => r.directo)
      .catch(() => false);
  }
  return soporteSubidaDirecta;
}

// Con Blob conectado el navegador sube directo al store y evita el límite de cuerpo de Vercel.
async function subirEnBlob(
  archivo: File,
  carpeta: CarpetaSubida,
  prefijo: string = carpeta,
): Promise<ArchivoEnBlob | null> {
  if (!(await admiteSubidaDirecta())) return null;

  try {
    const { upload } = await import("@vercel/blob/client");
    const extension = archivo.name.match(/\.[a-z0-9]+$/i)?.[0].toLowerCase() ?? "";
    const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const blob = await upload(`${prefijo}/${id}${extension}`, archivo, {
      access: "private",
      handleUploadUrl: `${API_URL}/archivos`,
      clientPayload: JSON.stringify({ carpeta }),
      contentType: archivo.type || undefined,
    });
    return {
      nombre: archivo.name,
      ruta: `blob:${blob.pathname}`,
      mime: archivo.type || null,
      tamano: archivo.size,
    };
  } catch {
    return null;
  }
}

async function subirEnBlobCompartido(
  archivo: File,
  token: string,
  prefijo: string,
): Promise<ArchivoEnBlob | null> {
  try {
    const { upload } = await import("@vercel/blob/client");
    const extension = archivo.name.match(/\.[a-z0-9]+$/i)?.[0].toLowerCase() ?? "";
    const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const blob = await upload(`${prefijo}/${id}${extension}`, archivo, {
      access: "private",
      handleUploadUrl: `${API_URL}/compartido/${encodeURIComponent(token)}/blob`,
      contentType: archivo.type || undefined,
    });
    return {
      nombre: archivo.name,
      ruta: `blob:${blob.pathname}`,
      mime: archivo.type || null,
      tamano: archivo.size,
    };
  } catch {
    return null;
  }
}

export function fechaCorta(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [anio, mes, dia] = iso.slice(0, 10).split("-");
  return dia && mes && anio ? `${dia}/${mes}/${anio}` : iso;
}

export type EstructuraApi = {
  id: string;
  nombre: string;
  raiz: string;
  carpetas: string[];
};

export type ProyectoApi = {
  id: string;
  nombre: string;
  correoContacto?: string;
  celularContacto?: string;
  tieneLogo?: boolean;
  /** Solo en el detalle: "lectura" para un externo de consulta, "edicion" si puede subir documentos. */
  miAcceso?: "lectura" | "edicion";
  nombreCorto: string;
  numeroContrato: string;
  organizadores: string;
  entidadContratante: string;
  entidadContratista: string;
  fechaAsignacion: string | null;
  creadoPor: string | null;
  creadoEn: string;
  linea: string;
  tipoContrato: TipoContrato;
  estructura: string | null;
  responsable: string;
  liderId: string | null;
  liderNombre?: string | null;
  estado: ProjectStatus;
  avance: number;
  avanceOrigen: "Manual" | "EDT" | "Gantt";
  presupuesto: number;
  presupuestoNegociacion: number;
  presupuestoEjecucion: number;
  presupuestoAlerta: number;
  ejecucionPct: number;
  fechaInicio: string;
  fechaFin: string;
  diasRestantes: number;
  dependencia: string;
  objetivo: string;
};

export type IndicadorApi = {
  id: string;
  nombre: string;
  meta: string;
  avance: string;
  cumplimiento: number;
  estado: IndicatorStatus;
  responsable: string;
  fecha: string;
  proyectoId: string;
  origen: "Manual" | "EDT";
  edtFaseId: string | null;
  edtFaseNombre: string | null;
  edtActividadesIds: string[];
};

export type DocumentoApi = {
  id: string;
  nombre: string;
  tipo: string;
  carpeta: string | null;
  version: string;
  fecha: string;
  fechaDocumento: string | null;
  numeroDocumento: string | null;
  usuario: string;
  estado: Document["status"];
  proyectoId: string;
  edtActividadId: string | null;
  archivoNombre: string | null;
  archivoMime: string | null;
  archivoTamano: number | null;
};

export type EdtEstado = "Completado" | "En ejecución" | "No realizado";
export type EdtTipoActividad = "Actividad" | "Documento" | "Acta";
export type TipoContrato = "Obra" | "Interventoría" | "Consultoría";

export type EdtFaseApi = {
  id: string;
  proyectoId: string;
  nombre: string;
  descripcion: string;
  clave: string | null;
  orden: number;
  esPrincipal: boolean;
  dependeDeFaseId: string | null;
};

export type EdtRequisitoApi = {
  id: string;
  nombre: string;
  estado: EdtEstado;
  tipo: EdtTipoActividad;
  noAplica: boolean;
  tieneDocumento: boolean;
};

export type ContactoExternoApi = {
  id: string;
  nombre: string;
  email: string;
  organizacion: string;
  activo: boolean;
  creadoPor: string | null;
  creadoEn: string;
};

export type EdtActividadApi = {
  id: string;
  proyectoId: string;
  faseId: string | null;
  etapa: number;
  padreId: string | null;
  nombre: string;
  descripcion: string;
  tipo: EdtTipoActividad;
  plantillaClave: string | null;
  prioridad: "Alta" | "Media" | "Baja";
  requiereDocumento: boolean;
  noAplica: boolean;
  carpeta: string | null;
  responsable: string | null;
  responsableId: string | null;
  contactoExternoId: string | null;
  correoEnviadoEn: string | null;
  contactoExterno: {
    id: string;
    nombre: string;
    email: string;
    organizacion: string;
  } | null;
  fechaCumplimiento: string | null;
  estado: EdtEstado;
  orden: number;
  documentos: number;
  tareas: number;
  requisitos: EdtRequisitoApi[];
  formatos: Array<{ id: string; nombre: string }>;
  indicadores: Array<{ id: string; nombre: string }>;
};

export type EdtPlantillaApi = {
  clave: string;
  nombre: string;
  actividades: Array<{ clave: string; nombre: string }>;
};

export type EdtApi = {
  proyecto: {
    id: string;
    nombre: string;
    tipoContrato: TipoContrato;
    estructura: string | null;
  };
  fases: EdtFaseApi[];
  actividades: EdtActividadApi[];
  plantillaEdt: EdtPlantillaApi[];
};

export type NuevaEdtActividad = {
  faseId: string;
  nombre?: string;
  descripcion?: string;
  tipo?: EdtTipoActividad;
  prioridad?: "Alta" | "Media" | "Baja";
  requiereDocumento?: boolean;
  noAplica?: boolean;
  carpeta?: string | null;
  responsable?: string | null;
  responsableId?: string | null;
  contactoExternoId?: string | null;
  fechaCumplimiento?: string | null;
  estado?: EdtEstado;
  requisitoIds?: string[];
  formatoIds?: string[];
};

export type ResumenZipApi = {
  ok: boolean;
  actualizados: number;
  creados: number;
  sinCambios: number;
  omitidos: number;
  advertencias: Array<{ archivo: string; motivo: string }>;
};

export type InformeApi = {
  id: string;
  fecha: string;
  tipo: string;
  periodo: string;
  proyecto: string;
  generadoPor: string;
  formato: "PDF" | "Word";
  periodoInicio: string | null;
  periodoFin: string | null;
  contenido: string;
  consolidado: boolean;
};

export type AuditoriaApi = {
  fecha: string;
  usuario: string;
  accion: string;
  entidad: string;
  registro: string;
  previo: string;
  nuevo: string;
};

export type ActividadApi = {
  id: string;
  nombre: string;
  responsable: string;
  mesInicio: number;
  mesFin: number;
  avance: number;
  estado: GanttActivity["status"];
  hito: boolean;
  proyectoId: string;
  faseId: string | null;
  edtActividadId: string | null;
  fechaCumplimiento: string | null;
  faseNombre: string | null;
  faseOrden: number | null;
};

export type DashboardApi = {
  kpis: {
    total: number;
    activos: number;
    finalizados: number;
    retrasados: number;
    avancePromedio: number;
    ejecucionPromedio: number;
    lineasActivas: number;
  };
  estados: { nombre: string; total: number }[];
  avances: { id: string; nombre: string; avance: number }[];
  lineas: { nombre: string; total: number }[];
  lineasDisponibles?: { nombre: string }[];
  proximos: ProyectoApi[];
  alertas: IndicadorApi[];
  periodo: { desde: number; hasta: number };
  presupuestos: { id: string; nombre: string; presupuesto: number; ejecucionPct: number }[];
};

export type DesembolsoApi = {
  id: string;
  fecha: string;
  concepto: string;
  valor: number;
  clase: "Desembolso" | "Acta parcial";
  numeroActa: string | null;
  proyectoId: string;
};

export type NuevaActividad = {
  nombre: string;
  responsable?: string;
  mesInicio: number;
  mesFin: number;
  avance?: number;
  estado?: GanttActivity["status"];
  hito?: boolean;
  faseId?: string | null;
};

export type NuevoDesembolso = {
  fecha: string;
  concepto: string;
  valor: number;
  clase?: DesembolsoApi["clase"];
  numeroActa?: string | null;
};

export type MovimientoContabilidadObraApi = {
  id: string;
  fecha: string;
  clasificacion: string;
  tercero: string;
  actividad: string;
  descripcion: string;
  ingresos: number;
  egresos: number;
  deudas: number;
  facturaElectronica: boolean;
  codigoFactura: string;
  observaciones: string;
  esPrestamo: boolean;
  cargo: string;
  periodo: string;
  descripcionLaboral: string;
  fechaInicio: string | null;
  fechaFin: string | null;
  pagoExtra: number;
  lineaPresupuestoId: string | null;
  /** Componente del APU del ítem al que corresponde el gasto, y el insumo (opcional). */
  grupoApu: "Material" | "Equipo" | "Mano de obra" | "Transporte" | null;
  insumoApu: string;
  /** Consecutivo de soporte que asigna el sistema por proyecto, y nombre del PDF de la factura (si se subió). */
  numeroSoporte?: number | null;
  facturaNombre?: string | null;
  /** Tipo de soporte: factura electrónica, cuenta de cobro o recibo de caja menor ("" = sin soporte). */
  tipoSoporte?: "" | "Factura electrónica" | "Cuenta de cobro" | "Recibo de caja menor";
  lineaPresupuestoCodigo?: string | null;
  lineaPresupuestoDescripcion?: string | null;
};

export type NuevoMovimientoContabilidadObra = Omit<MovimientoContabilidadObraApi, "id" | "numeroSoporte" | "facturaNombre">;

export type DetalleProyectoApi = {
  proyecto: ProyectoApi;
  documentos: DocumentoApi[];
  actividades: ActividadApi[];
  desembolsos: DesembolsoApi[];
};

export type CurvaSPuntoApi = {
  fecha: string;
  avanceProgramado: number;
  avanceReal: number | null;
  ejecucionProgramada: number;
  ejecucionReal: number | null;
  valorProgramado: number;
  valorEjecutado: number | null;
  valorGanado: number | null;
  diferenciaValorGanado: number | null;
  valorEjecutadoItems: number | null;
  valorReal: number | null;
  diferenciaEjecutadoReal: number | null;
};

export type CurvaSApi = {
  proyecto: {
    id: string;
    fechaInicio: string;
    fechaFin: string;
    presupuesto: number;
    avance: number;
    ejecucionPct: number;
  };
  fuenteProgramacion: "Gantt" | "Lineal";
  puntos: CurvaSPuntoApi[];
  resumen: {
    avanceProgramadoHoy: number;
    avanceRealHoy: number;
    desviacionAvance: number;
    ejecucionProgramadaHoy: number;
    ejecucionRealHoy: number;
    desviacionEjecucion: number;
    diasEquivalentes: number;
    valorProgramadoHoy: number;
    valorEjecutadoHoy: number;
    valorGanadoHoy: number;
    diferenciaValorGanado: number;
    diferenciaNeutral: number;
    fuenteEjecutado: "Ítems" | "Actas parciales";
    valorEjecutadoItemsHoy: number;
    valorRealHoy: number;
    diferenciaEjecutadoRealHoy: number;
  };
};

export type ValorReferenciaApi = {
  id: string;
  nombre: string;
  tipo: string;
  descripcion: string | null;
  subidoPor: string;
  archivoNombre: string;
  archivoMime: string | null;
  archivoTamano: number;
  creadoEn: string;
  actualizadoEn: string;
  totalTablas: number;
};

export type ColumnaTablaApi = { letra: string; etiqueta: string };

export type ValorTablaApi = {
  id: string;
  hoja: string;
  filaCabecera: number;
  columnas: ColumnaTablaApi[];
  totalFilas: number;
  truncada: boolean;
  analizadaPor: string;
  actualizadoEn: string;
};

export type NuevaValorTabla = {
  hoja: string;
  filaCabecera: number;
  columnas: ColumnaTablaApi[];
  filas: string[][];
  truncada?: boolean;
};

export type CategoriaValorProyecto = "Material" | "Instrumento" | "Otro";

export type ProyectoValorApi = {
  id: string;
  proyectoId: string;
  valorId: string | null;
  tablaId: string | null;
  filaIndice: number | null;
  nombre: string;
  categoria: CategoriaValorProyecto;
  unidad: string;
  cantidad: number;
  valorUnitario: number;
  valorTotal: number;
  tipoProyecto: string;
  origen: "Manual" | "Tabla";
  creadoPor: string | null;
  creadoEn: string;
};

export type ResumenValoresProyectoApi = {
  total: number;
  porCategoria: Record<CategoriaValorProyecto, { items: number; total: number }>;
  presupuesto: number;
  diferencia: number;
};

export type NuevoProyectoValor = {
  nombre: string;
  categoria?: CategoriaValorProyecto;
  unidad?: string;
  cantidad: number;
  valorUnitario: number;
  tipoProyecto?: string;
  valorId?: string | null;
  tablaId?: string | null;
  filaIndice?: number | null;
};

export type LineaPresupuestoApi = {
  id: string;
  proyectoId: string;
  actividadEdtId: string | null;
  actividadEdtNombre: string | null;
  apus: Array<{ id: string; codigo: string; region: string; publicacion: string; descripcion: string; unidad: string; valorUnitario: number }>;
  codigo: string;
  codigoEdt: string;
  descripcion: string;
  unidad: string;
  cantidad: number;
  valorUnitario: number;
  valorTotal: number;
  clase: "Item" | "Indirecto" | "Otro";
  categoria: string;
  codigoApu: string;
  regionApu: string;
  fuente: string;
};

export type NuevaLineaPresupuesto = Omit<LineaPresupuestoApi,
  "id" | "proyectoId" | "valorTotal" | "fuente" | "actividadEdtNombre" | "apus"
> & { apuIds: string[]; tiposRecursoApu: RecursoApuApi["tipo"][] };

export type ApuCatalogoApi = {
  id: string;
  region: string;
  codigo: string;
  descripcion: string;
  unidad: string;
  valorUnitario: number;
  publicacion: string;
  totalRecursos: number;
  disponible: boolean;
  /** Proyecto dueño del APU (cargado desde ese proyecto); null en el catálogo general. */
  proyectoId?: string | null;
};

export type InsumoPrevioApi = {
  tipo: RecursoApuApi["tipo"];
  codigo: string;
  descripcion: string;
  unidad: string;
  rendimiento: number;
  valorUnitario: number;
  categoria: string;
  apuCodigo: string;
  apuDescripcion: string;
  apuUnidad: string;
  proyectoId: string;
  origen: string;
};

export type NuevoInsumoApi = Pick<RecursoApuApi, "tipo" | "codigo" | "descripcion" | "unidad" | "rendimiento" | "valorUnitario" | "categoria">;

export type InsumoProyectoApi = NuevoInsumoApi & {
  lineaId?: string;
  itemCodigo: string;
  itemDescripcion: string;
  itemUnidad: string;
  itemCantidad: number;
};

export type CorteEjecucionApi = { lineaId: string; fecha: string; cantidad: number; observaciones: string; creadoPor: string };

export type RecursoApuApi = {
  id: string;
  tipo: "Equipo" | "Mano de obra" | "Material" | "Transporte";
  codigo: string;
  descripcion: string;
  unidad: string;
  rendimiento: number;
  valorUnitario: number;
  valorTotal: number;
  categoria: string;
  apuCodigo?: string | null;
  apuRegion?: string | null;
  apuPublicacion?: string | null;
};

export type NuevoApuCatalogo = {
  codigo: string;
  descripcion: string;
  unidad: string;
  valorUnitario: number;
  hojaFuente: string;
  recursos: Array<Pick<RecursoApuApi, "tipo" | "codigo" | "descripcion" | "unidad" | "rendimiento" | "valorUnitario" | "categoria">>;
};

export type EstiloCeldaApi = {
  bold?: boolean;
  italic?: boolean;
  sz?: number;
  color?: string;
  fondo?: string;
  alinear?: string;
  valign?: string;
  envolver?: boolean;
  bordes?: { top?: string; right?: string; bottom?: string; left?: string };
};

export type EstilosLibroApi = Record<string, EstiloCeldaApi>;

export type FormatoApi = {
  id: string;
  nombre: string;
  descripcion: string | null;
  campos: string[];
  activo: boolean;
  esReferencia: boolean;
  valorId: string | null;
  valorNombre: string | null;
  creadoPor: string;
  creadoEn: string;
  totalRegistros: number;
};

export type ObservacionIAFormato = { fila: number; campo: string; nivel: "alta" | "media" | "baja"; mensaje: string };

export type RegistroFormatoApi = {
  id: string;
  valores: Record<string, string>;
  orden?: number | null;
  diligenciadoPor: string;
  creadoEn: string;
};

export type TableroApi = {
  id: string;
  nombre: string;
  descripcion: string;
  proyectoId?: string | null;
  proyectoNombre?: string | null;
  faseId?: string | null;
  faseNombre?: string | null;
  faseOrden?: number | null;
  tipo?: "Manual" | "Fase";
  totalTareas?: number;
  creadoPor?: string | null;
  creadoPorNombre?: string | null;
};

export type ProyectoAvanceTablero = {
  id: string;
  nombre: string;
  avance?: number;
  estado?: string;
  porHacer?: number;
  enCurso?: number;
  enRevision?: number;
  completadas?: number;
  total?: number;
};

export type MovimientoGeneralApi = {
  id: string;
  proyectoId: string;
  proyectoNombre: string;
  fecha: string;
  clasificacion: string;
  tercero: string;
  actividad: string;
  descripcion: string;
  ingresos: number;
  egresos: number;
  deudas: number;
  esPrestamo: boolean;
  grupoApu: string | null;
  insumoApu: string;
  codigoFactura: string;
  numeroSoporte: number | null;
  tipoSoporte: string;
  facturaNombre: string | null;
  observaciones: string;
  claseLinea: string | null;
  lineaCodigo: string | null;
  lineaDescripcion: string | null;
};

export type ContabilidadGeneralApi = {
  proyectos: Array<{
    id: string;
    nombre: string;
    tipoContrato: string;
    estado: string;
    presupuesto: number;
    ingresos: number;
    egresos: number;
    deudas: number;
    desembolsado: number;
    movimientos: number;
    sinSoporte: number;
    saldo: number;
  }>;
  movimientos: MovimientoGeneralApi[];
  desembolsos: Array<{
    id: string;
    proyectoId: string;
    proyectoNombre: string;
    fecha: string;
    concepto: string;
    valor: number;
    clase: string;
    numeroActa: string | null;
  }>;
};

export type SeccionLicitacion = "personales" | "experiencia";

export type CarpetaLicitacionApi = {
  id: string;
  seccion: SeccionLicitacion;
  padreId: string | null;
  numero: string;
  nombre: string;
  apellidos: string;
  nombres: string;
  rol: string;
  modalidad: string | null;
  tipoContratista: string | null;
  contratista: string;
  apodo: string;
  lugar: string;
  entidad: string;
  numeroContrato: string;
  objeto: string;
  valorContrato: number | null;
  fechaTerminacion: string | null;
  smmlv: number | null;
  anioTerminacion: number | null;
  smmlvAplicado: number | null;
  cuantiaSmmlv: number | null;
  archivos: number;
  creadoPor: string | null;
  creadoEn: string;
};

export type NuevaCarpetaLicitacion = Partial<
  Omit<CarpetaLicitacionApi, "id" | "anioTerminacion" | "smmlvAplicado" | "cuantiaSmmlv" | "archivos" | "creadoPor" | "creadoEn">
> & { seccion: SeccionLicitacion };

export type ArchivoLicitacionApi = {
  id: string;
  carpetaId: string;
  nombre: string;
  nombreOriginal: string;
  fechaDocumento: string;
  mime: string | null;
  tamano: number | null;
  creadoEn: string;
  subidoPor: string | null;
};

export type CatalogosLicitacionApi = {
  roles: string[];
  modalidades: string[];
  tiposContratista: string[];
  smmlv: Record<string, number>;
};

export type TableroGeneralApi = {
  tareas: TareaTablero[];
  tableros: TableroApi[];
  proyectos: ProyectoAvanceTablero[];
};

export type NuevaTarea = {
  titulo: string;
  descripcion: string;
  proyectoId: string;
  responsableId: string | null;
  edtActividadId?: string | null;
  prioridad: TareaTablero["prioridad"];
  fechaLimite: string | null;
  etiqueta: string;
};

export type NuevaTareaPersonal = {
  titulo: string;
  descripcion: string;
  proyectoId?: string | null;
  prioridad: TareaPersonal["prioridad"];
  fechaLimite: string | null;
  etiqueta: string;
  columna?: TareaPersonal["columna"];
};

export type NuevoProyecto = {
  id: string;
  nombre: string;
  correoContacto?: string;
  celularContacto?: string;
  nombreCorto: string;
  numeroContrato: string;
  organizadores: string;
  entidadContratante: string;
  entidadContratista: string;
  fechaAsignacion: string;
  linea: string;
  tipoContrato?: TipoContrato;
  estructura?: string | null;
  responsable: string;
  liderId?: string | null;
  estado: ProjectStatus;
  dependencia: string;
  objetivo: string;
  presupuesto: number;
  presupuestoNegociacion?: number;
  presupuestoEjecucion?: number;
  presupuestoAlerta?: number;
  fechaInicio?: string;
  fechaFin?: string;
  avance?: number;
  ejecucionPct?: number;
};

export type EliminacionProyectoApi = {
  relacionados: { documentos: number; indicadores: number; actividades: number; edt: number; tareas: number; informes: number };
  puedeEliminar: boolean;
};

export type CompartidoApi = {
  id: string;
  proyectoId: string;
  carpeta: string;
  etiqueta: string;
  tokenUltimos: string;
  permiteSubida: boolean;
  expiraEn: string | null;
  revocadoEn: string | null;
  ultimoAccesoEn: string | null;
  creadoPor: string;
  creadoEn: string;
  accesos: number;
  subidas: number;
};

export type CompartidoCreadoApi = {
  compartido: CompartidoApi;
  token: string;
  enlace: string;
};

export type AccesoCompartidoApi = {
  accion: "Acceso" | "Descarga" | "Subida";
  detalle: string;
  ip: string;
  agente: string;
  creadoEn: string;
};

export type DocumentoCompartidoApi = {
  id: string;
  nombre: string;
  tipo: string;
  carpeta: string | null;
  version: string;
  fecha: string;
  estado: Document["status"];
  fechaDocumento: string | null;
  numeroDocumento: string | null;
  archivoNombre: string | null;
  archivoMime: string | null;
  archivoTamano: number | null;
};

export type CompartidoPublicoApi = {
  proyecto: { id: string; nombre: string };
  carpeta: string;
  carpetaNombre: string;
  etiqueta: string;
  permiteSubida: boolean;
  expiraEn: string | null;
  subidaRuta: string;
  documentos: DocumentoCompartidoApi[];
};

export type CarpetaPersonalApi = {
  id: string;
  nombre: string;
  ruta: string;
  archivos: number;
};

export type EstadoGoogleApi = {
  configurada: boolean;
  conectado: boolean;
  email: string | null;
  calendario: boolean;
  gmail: boolean;
  actualizadoEn: string | null;
};

export type EventoGoogleApi = {
  id: string;
  titulo: string;
  descripcion: string;
  lugar: string;
  inicio: string;
  fin: string;
  todoElDia: boolean;
  enlace: string | null;
};

export type CorreoGoogleApi = {
  id: string;
  de: string;
  asunto: string;
  fecha: string;
  resumen: string;
  enlace: string;
};

export type ArchivoPersonalApi = {
  id: string;
  carpetaId: string;
  nombre: string;
  archivoNombre: string | null;
  archivoMime: string | null;
  archivoTamano: number | null;
  creadoEn: string;
  fechaDocumento?: string | null;
};

export type ArbolPersonalApi = {
  raices: Array<{
    raiz: "proyectos" | "documentacion";
    nombre: string;
    carpetas: CarpetaPersonalApi[];
    documentos: ArchivoPersonalApi[];
  }>;
};

export const mapProyecto = (p: ProyectoApi): Project => ({
  id: p.id,
  name: p.nombre,
  correoContacto: p.correoContacto ?? "",
  celularContacto: p.celularContacto ?? "",
  tieneLogo: Boolean(p.tieneLogo),
  miAcceso: p.miAcceso ?? "edicion",
  nombreCorto: p.nombreCorto,
  numeroContrato: p.numeroContrato,
  organizadores: p.organizadores,
  entidadContratante: p.entidadContratante,
  entidadContratista: p.entidadContratista,
  fechaAsignacion: fechaCorta(p.fechaAsignacion),
  creadoPor: p.creadoPor,
  creadoEn: fechaCorta(p.creadoEn),
  liderId: p.liderId,
  liderNombre: p.liderNombre ?? null,
  estructura: p.estructura,
  line: p.linea,
  tipoContrato: p.tipoContrato,
  responsible: p.responsable,
  status: p.estado,
  progress: p.avance,
  progressSource: p.avanceOrigen,
  budget: p.presupuesto,
  budgetNegotiation: p.presupuestoNegociacion,
  budgetExecution: p.presupuestoEjecucion,
  budgetAlert: p.presupuestoAlerta,
  budgetExecuted: p.ejecucionPct,
  startDate: fechaCorta(p.fechaInicio),
  endDate: fechaCorta(p.fechaFin),
  startIso: p.fechaInicio,
  endIso: p.fechaFin,
  daysLeft: p.diasRestantes,
  dependency: p.dependencia,
  objective: p.objetivo,
});

export const mapIndicador = (i: IndicadorApi): Indicator => ({
  id: i.id,
  name: i.nombre,
  goal: i.meta,
  advance: i.avance,
  compliance: i.cumplimiento,
  status: i.estado,
  responsible: i.responsable,
  date: fechaCorta(i.fecha),
  dateIso: i.fecha,
  projectId: i.proyectoId,
  origen: i.origen,
  edtFaseId: i.edtFaseId,
  edtFaseNombre: i.edtFaseNombre,
  edtActividadesIds: i.edtActividadesIds,
});

export const mapDocumento = (d: DocumentoApi): Document => ({
  id: d.id,
  name: d.nombre,
  type: d.tipo,
  version: d.version,
  date: fechaCorta(d.fecha),
  documentDate: fechaCorta(d.fechaDocumento),
  documentNumber: d.numeroDocumento,
  user: d.usuario,
  status: d.estado,
  projectId: d.proyectoId,
  fileName: d.archivoNombre,
  fileSize: d.archivoTamano,
  folder: d.carpeta,
  edtActividadId: d.edtActividadId,
});

export const mapInforme = (r: InformeApi): Report => ({
  id: r.id,
  date: fechaCorta(r.fecha),
  type: r.tipo,
  period: r.periodo,
  project: r.proyecto,
  generatedBy: r.generadoPor,
  format: r.formato,
  periodStart: r.periodoInicio,
  periodEnd: r.periodoFin,
  content: r.contenido,
  consolidated: r.consolidado,
});

export const mapAuditoria = (a: AuditoriaApi): AuditEntry => ({
  date: a.fecha,
  user: a.usuario,
  action: a.accion,
  entity: a.entidad,
  record: a.registro,
  prevValue: a.previo,
  newValue: a.nuevo,
});

export const mapDesembolso = (d: DesembolsoApi): Desembolso => ({
  id: d.id,
  fecha: d.fecha,
  concepto: d.concepto,
  valor: d.valor,
  clase: d.clase,
  numeroActa: d.numeroActa,
  projectId: d.proyectoId,
});

export const mapActividad = (a: ActividadApi): GanttActivity => ({
  id: a.id,
  name: a.nombre,
  responsible: a.responsable,
  startMonth: a.mesInicio,
  endMonth: a.mesFin,
  progress: a.avance,
  status: a.estado,
  isMilestone: a.hito,
  faseId: a.faseId,
  faseNombre: a.faseNombre,
  faseOrden: a.faseOrden,
  edtActividadId: a.edtActividadId,
  fechaCumplimiento: a.fechaCumplimiento,
});

export type DatosIndicadorApi = {
  nombre: string;
  meta: string;
  avance: string;
  cumplimiento: number;
  estado: IndicatorStatus;
  responsable: string;
  fecha: string;
  origen: "Manual" | "EDT";
  edtFaseId: string | null;
  actividadesIds: string[];
};

export type EstadoIAApi = { configurada: boolean; permitida?: boolean; proveedor: string; modelo: string };

// Oportunidades SECOP II
export type DecisionOportunidad = "Nueva" | "En estudio" | "Vamos a ofertar" | "Descartada";
export type AnalisisIAOportunidad = {
  puntaje: number;
  resumen: string;
  fortalezas: string[];
  riesgos: string[];
  requisitosClave: string[];
  recomendacion: "Ofertar" | "Evaluar" | "No ofertar";
};
export type OportunidadApi = {
  id: string;
  referencia: string;
  entidad: string;
  departamento: string;
  ciudad: string;
  objeto: string;
  descripcion: string;
  modalidad: string;
  tipoContrato: string;
  estado: string;
  precioBase: number;
  duracion: string;
  fechaPublicacion: string | null;
  fechaCierre: string | null;
  url: string;
  detectadoEn: string;
  decision: DecisionOportunidad;
  decisionPor: string | null;
  nota: string;
  iaPuntaje: number | null;
  iaAnalisis: AnalisisIAOportunidad | null;
  iaEn: string | null;
  abierta: boolean;
};
export type ListadoOportunidadesApi = {
  oportunidades: OportunidadApi[];
  total: number;
  pagina: number;
  tamanoPagina: number;
  resumen: { abiertas: number; nuevasHoy: number; cierranPronto: number; vamosAOfertar: number };
  valoresFiltro: { tipos: string[]; departamentos: string[] };
  ultimaSincronizacion: string | null;
  ia: { disponible: boolean };
};
export type ConfiguracionOportunidadesApi = {
  tipos: string[];
  departamentos: string[];
  palabrasClave: string[];
  excluir: string[];
  incluirOtrosDepartamentos: boolean;
  ultimaSincronizacion?: string | null;
};
export type AvisosOportunidadesApi = {
  total: number;
  oportunidades: Array<Pick<OportunidadApi, "id" | "objeto" | "entidad" | "ciudad" | "tipoContrato" | "precioBase" | "fechaCierre">>;
};
export type MensajeIAApi = { role: "user" | "assistant"; content: string };
export type TipoBorradorIA = "Semanal" | "Mensual" | "Ejecutivo";

export const api = {
  iniciarSesion: (email: string, password: string) =>
    request<{ usuario?: Usuario; requiere2fa?: boolean }>("/auth/login", {
      method: "POST",
      body: { email, password },
    }),
  verificar2fa: (codigo: string) =>
    request<{ usuario: Usuario }>("/auth/2fa", { method: "POST", body: { codigo } }),
  estado2fa: () =>
    request<{ habilitado: boolean; codigosRestantes: number }>("/auth/2fa"),
  iniciar2fa: (password?: string) =>
    request<{ secreto: string; urlOtpauth: string; qr: string }>("/auth/2fa/iniciar", {
      method: "POST",
      body: { password },
    }),
  activar2fa: (codigo: string) =>
    request<{ ok: boolean; codigos: string[] }>("/auth/2fa/activar", {
      method: "POST",
      body: { codigo },
    }),
  desactivar2fa: (datos: { password?: string; codigo: string }) =>
    request<{ ok: boolean }>("/auth/2fa/desactivar", { method: "POST", body: datos }),
  regenerarCodigos2fa: (datos: { password?: string; codigo: string }) =>
    request<{ codigos: string[] }>("/auth/2fa/codigos", { method: "POST", body: datos }),
  cerrarSesion: () => request<{ ok: boolean }>("/auth/logout", { method: "POST" }),
  registrar: (datos: { nombre: string; email: string; password: string }) =>
    request<{ solicitud: { id: string; email: string; nombre: string } }>("/auth/registro", {
      method: "POST",
      body: datos,
    }),
  usuarioActual: () => request<{ usuario: Usuario }>("/auth/me"),
  actualizarPerfil: (datos: {
    nombre: string;
    fotoUrl: string | null;
    telefono: string | null;
    whatsappOptIn: boolean;
  }) => request<{ usuario: Usuario }>("/auth/me", { method: "PATCH", body: datos }),
  cambiarCorreo: (datos: { email: string; password: string }) =>
    request<{ usuario: Usuario }>("/auth/me/correo", { method: "PATCH", body: datos }),
  cambiarPassword: (datos: { actual: string; nueva: string }) =>
    request<{ ok: boolean }>("/auth/me/password", { method: "PATCH", body: datos }),
  urlGoogle: `${API_URL}/auth/google`,

  indicadores: (proyectoId?: string) =>
    request<{ indicadores: IndicadorApi[] }>(`/indicadores${query({ proyectoId })}`),
  crearIndicador: (datos: DatosIndicadorApi & { proyectoId: string }) =>
    request<{ indicador: IndicadorApi }>("/indicadores", { method: "POST", body: datos }),
  actualizarIndicador: (id: string, cambios: Partial<DatosIndicadorApi>) =>
    request<{ indicador: IndicadorApi }>(`/indicadores/${encodeURIComponent(id)}`, { method: "PATCH", body: cambios }),
  eliminarIndicador: (id: string) =>
    request<{ ok: true }>(`/indicadores/${encodeURIComponent(id)}`, { method: "DELETE" }),

  // Oportunidades SECOP II: radar de procesos, decisiones (admin) y análisis con Claude (admin).
  oportunidades: (filtros: { estado?: "abiertas" | "todas"; decision?: string; tipo?: string; departamento?: string; q?: string; pagina?: number } = {}) =>
    request<ListadoOportunidadesApi>(
      `/oportunidades${query({
        estado: filtros.estado,
        decision: filtros.decision,
        tipo: filtros.tipo,
        departamento: filtros.departamento,
        q: filtros.q,
        pagina: filtros.pagina ? String(filtros.pagina) : undefined,
      })}`,
    ),
  avisosOportunidades: () => request<AvisosOportunidadesApi>("/oportunidades/avisos"),
  marcarOportunidadesVistas: () => request<{ ok: true }>("/oportunidades/visto", { method: "POST" }),
  configuracionOportunidades: () =>
    request<{ configuracion: ConfiguracionOportunidadesApi }>("/oportunidades/configuracion"),
  guardarConfiguracionOportunidades: (configuracion: ConfiguracionOportunidadesApi) =>
    request<{ configuracion: ConfiguracionOportunidadesApi }>("/oportunidades/configuracion", {
      method: "PATCH",
      body: {
        tipos: configuracion.tipos,
        departamentos: configuracion.departamentos,
        palabrasClave: configuracion.palabrasClave,
        excluir: configuracion.excluir,
        incluirOtrosDepartamentos: configuracion.incluirOtrosDepartamentos,
      },
    }),
  sincronizarOportunidades: () =>
    request<{ ok: true; revisados: number; nuevos: number }>("/oportunidades/sincronizar", { method: "POST" }),
  decidirOportunidad: (id: string, decision: DecisionOportunidad, nota?: string) =>
    request<{ oportunidad: OportunidadApi }>(`/oportunidades/${encodeURIComponent(id)}/decision`, {
      method: "PATCH",
      body: { decision, nota },
    }),
  analizarOportunidad: (id: string) =>
    request<{ oportunidad: OportunidadApi }>(`/oportunidades/${encodeURIComponent(id)}/analizar`, { method: "POST" }),

  // IA (Claude, con NVIDIA de respaldo): asistente con datos del proyecto y borradores de informe.
  iaEstado: () => request<EstadoIAApi>("/ia/estado"),
  iaChat: (mensajes: MensajeIAApi[], proyectoId?: string | null) =>
    request<{ respuesta: string; modelo: string }>("/ia/chat", {
      method: "POST",
      body: { mensajes, proyectoId: proyectoId ?? null },
    }),
  iaBorradorInforme: (datos: { proyectoId: string; tipo: TipoBorradorIA; desde: string; hasta: string; notas?: string }) =>
    request<{ contenido: string; modelo: string }>("/ia/informe", { method: "POST", body: datos }),

  dashboard: (linea?: string) =>
    request<DashboardApi>(`/dashboard${linea ? `?linea=${encodeURIComponent(linea)}` : ""}`),

  proyectos: () => request<{ proyectos: ProyectoApi[] }>("/proyectos"),
  proyecto: (id: string) => request<DetalleProyectoApi>(`/proyectos/${encodeURIComponent(id)}`),
  curvaS: (id: string) => request<CurvaSApi>(`/proyectos/${encodeURIComponent(id)}/curva-s`),
  /** Logo del proyecto (PNG, JPG, WEBP o SVG, máx. 2 MB). */
  subirLogoProyecto: (id: string, archivo: File) => {
    const datos = new FormData();
    datos.append("logo", archivo);
    return subirArchivo<{ ok: boolean }>(`/proyectos/${encodeURIComponent(id)}/logo`, datos);
  },
  quitarLogoProyecto: (id: string) =>
    request<{ ok: boolean }>(`/proyectos/${encodeURIComponent(id)}/logo`, { method: "DELETE" }),
  logoProyectoUrl: (id: string, version = "") =>
    `${API_URL}/proyectos/${encodeURIComponent(id)}/logo${version ? `?v=${encodeURIComponent(version)}` : ""}`,
  crearProyectoEjemplo: () =>
    request<{ proyecto: ProyectoApi; creado: boolean }>("/proyectos/ejemplo", { method: "POST" }),
  crearProyecto: (datos: NuevoProyecto) =>
    request<{ proyecto: ProyectoApi }>("/proyectos", { method: "POST", body: datos }),
  actualizarProyecto: (id: string, datos: Partial<Omit<NuevoProyecto, "id">>) =>
    request<{ proyecto: ProyectoApi }>(`/proyectos/${encodeURIComponent(id)}`, { method: "PATCH", body: datos }),
  prepararEliminacionProyecto: (id: string) =>
    request<EliminacionProyectoApi>(`/proyectos/${encodeURIComponent(id)}/eliminacion`),
  eliminarProyecto: (id: string, confirmacion: string, forzar = false) =>
    request<{ ok: boolean }>(`/proyectos/${encodeURIComponent(id)}`, {
      method: "DELETE",
      body: forzar ? { confirmacion, forzar: true } : { confirmacion },
    }),

  proyectoValores: (proyectoId: string) =>
    request<{
      proyecto: { id: string; nombre: string; linea: string };
      valores: ProyectoValorApi[];
      resumen: ResumenValoresProyectoApi;
    }>(`/proyectos/${encodeURIComponent(proyectoId)}/valores`),
  crearProyectoValores: (proyectoId: string, items: NuevoProyectoValor[]) =>
    request<{
      creados: number;
      valores: ProyectoValorApi[];
      resumen: ResumenValoresProyectoApi;
    }>(`/proyectos/${encodeURIComponent(proyectoId)}/valores`, { method: "POST", body: { items } }),
  actualizarProyectoValor: (
    proyectoId: string,
    valorId: string,
    datos: Partial<Omit<NuevoProyectoValor, "valorId" | "tablaId" | "filaIndice">>,
  ) =>
    request<{ valor: ProyectoValorApi; resumen: ResumenValoresProyectoApi }>(
      `/proyectos/${encodeURIComponent(proyectoId)}/valores/${encodeURIComponent(valorId)}`,
      { method: "PATCH", body: datos },
    ),
  eliminarProyectoValor: (proyectoId: string, valorId: string) =>
    request<{ ok: boolean; resumen: ResumenValoresProyectoApi }>(
      `/proyectos/${encodeURIComponent(proyectoId)}/valores/${encodeURIComponent(valorId)}`,
      { method: "DELETE" },
    ),

  listarCatalogoApu: (region: string, q = "", proyectoId = "") => {
    const params = new URLSearchParams({ region, q, proyectoId });
    return request<{ apus: ApuCatalogoApi[] }>(`/proyectos/catalogo/apu?${params.toString()}`);
  },
  detalleCatalogoApu: (apuId: string) =>
    request<{ apu: ApuCatalogoApi; recursos: RecursoApuApi[] }>(`/proyectos/catalogo/apu/${encodeURIComponent(apuId)}`),
  importarCatalogoApu: (region: string, publicacion: string, archivoFuente: string, apus: NuevoApuCatalogo[], proyectoId: string | null = null) =>
    request<{ importados: number; recursos: number; region: string; publicacion: string }>(
      "/proyectos/catalogo/apu/importar",
      { method: "POST", body: { region, publicacion, archivoFuente, apus, proyectoId } },
    ),

  presupuestoContractual: (proyectoId: string) =>
    request<{
      proyecto: { id: string; nombre: string; tipoContrato: "Obra" | "Interventoría" | "Consultoría" };
      lineas: LineaPresupuestoApi[];
      totalPorClase: Record<string, number>;
      tasaAdministracion: number;
      administracion: number;
      total: number;
    }>(`/proyectos/${encodeURIComponent(proyectoId)}/presupuesto-contractual`),
  crearLineaPresupuesto: (proyectoId: string, linea: NuevaLineaPresupuesto) =>
    request<{ linea: LineaPresupuestoApi }>(
      `/proyectos/${encodeURIComponent(proyectoId)}/presupuesto-contractual`,
      { method: "POST", body: linea },
    ),
  importarPresupuestoContractual: (proyectoId: string, fuente: string, lineas: Array<{
    codigo: string; sector: string; clase: "Item" | "Otro"; categoria: string;
    descripcion: string; unidad: string; cantidad: number; valorUnitario: number;
  }>) =>
    request<{ importadas: number; lineas: LineaPresupuestoApi[] }>(
      `/proyectos/${encodeURIComponent(proyectoId)}/presupuesto-contractual/importar`,
      { method: "POST", body: { fuente, lineas } },
    ),
  eliminarLineaPresupuesto: (proyectoId: string, lineaId: string) =>
    request<{ ok: boolean; lineas: LineaPresupuestoApi[] }>(
      `/proyectos/${encodeURIComponent(proyectoId)}/presupuesto-contractual/${encodeURIComponent(lineaId)}`,
      { method: "DELETE" },
    ),
  insumosPrevios: (proyectoId: string, q = "", tipo = "") =>
    request<{ insumos: InsumoPrevioApi[] }>(
      `/proyectos/${encodeURIComponent(proyectoId)}/apu-previas/insumos?${new URLSearchParams({ q, tipo }).toString()}`,
    ),
  agregarInsumosLinea: (proyectoId: string, lineaId: string, recursos: NuevoInsumoApi[]) =>
    request<{ recursos: RecursoApuApi[]; lineas: LineaPresupuestoApi[] }>(
      `/proyectos/${encodeURIComponent(proyectoId)}/presupuesto-contractual/${encodeURIComponent(lineaId)}/insumos`,
      { method: "POST", body: { recursos } },
    ),
  eliminarInsumoLinea: (proyectoId: string, lineaId: string, recursoId: string) =>
    request<{ recursos: RecursoApuApi[]; lineas: LineaPresupuestoApi[] }>(
      `/proyectos/${encodeURIComponent(proyectoId)}/presupuesto-contractual/${encodeURIComponent(lineaId)}/insumos/${encodeURIComponent(recursoId)}`,
      { method: "DELETE" },
    ),
  insumosPresupuestoApu: (proyectoId: string) =>
    request<{ insumos: InsumoProyectoApi[] }>(`/proyectos/${encodeURIComponent(proyectoId)}/presupuesto-apu/insumos`),
  ejecucionPresupuesto: (proyectoId: string) =>
    request<{ cortes: CorteEjecucionApi[] }>(`/proyectos/${encodeURIComponent(proyectoId)}/presupuesto-ejecucion`),
  registrarEjecucion: (proyectoId: string, fecha: string, cantidades: Array<{ lineaId: string; cantidad: number }>, observaciones = "") =>
    request<{ ok: true }>(`/proyectos/${encodeURIComponent(proyectoId)}/presupuesto-ejecucion`, {
      method: "POST",
      body: { fecha, cantidades, observaciones },
    }),
  sincronizarRegistrosFormato: (
    formatoId: string,
    cambios: {
      crear: Array<{ valores: Record<string, string>; orden: number }>;
      actualizar: Array<{ id: string; valores: Record<string, string>; orden: number }>;
      eliminar: string[];
    },
  ) =>
    request<{ creados: number; actualizados: number; eliminados: number; registros: RegistroFormatoApi[] }>(
      `/formatos/${encodeURIComponent(formatoId)}/registros/sincronizar`,
      { method: "POST", body: cambios },
    ),

  /** Excel del formato diligenciado, generado en el servidor sobre su plantilla (conserva estilos). */
  exportarFormato: async (formatoId: string, datos: { filas: Array<Record<string, string>>; proyecto?: { nombre: string; entidad?: string } | null }) => {
    let respuesta: Response;
    try {
      respuesta = await fetch(`${API_URL}/formatos/${encodeURIComponent(formatoId)}/exportar`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(datos),
      });
    } catch {
      throw new ApiError(0, "No se pudo conectar con el servidor. Verifica que el backend esté activo.");
    }
    if (!respuesta.ok) {
      const cuerpo = (await respuesta.json().catch(() => ({}))) as { error?: string };
      throw new ApiError(respuesta.status, cuerpo.error ?? `No se pudo generar el Excel (HTTP ${respuesta.status}).`);
    }
    const nombre = /filename="([^"]+)"/.exec(respuesta.headers.get("Content-Disposition") ?? "")?.[1] ?? "Formato.xlsx";
    return { archivo: await respuesta.blob(), nombre };
  },

  iaLlenarFormato: (datos: {
    nombre: string;
    descripcion?: string;
    campos: string[];
    texto: string;
    instrucciones?: string;
    valoresFijos?: Record<string, string>;
  }) => request<{ filas: Array<Record<string, string>>; notas: string; modelo: string }>("/ia/formato/llenar", { method: "POST", body: datos }),

  iaRevisarFormato: (datos: { nombre: string; descripcion?: string; campos: string[]; filas: Array<Record<string, string>> }) =>
    request<{ resumen: string; observaciones: ObservacionIAFormato[]; revisadas: number; modelo: string }>("/ia/formato/revisar", {
      method: "POST",
      body: datos,
    }),

  iaExtraerApu: (archivo: string, hoja: string, texto: string) =>
    request<{ apus: NuevoApuCatalogo[]; modelo: string }>("/ia/apu", { method: "POST", body: { archivo, hoja, texto } }),

  recursosLineaPresupuesto: (proyectoId: string, lineaId: string) =>
    request<{ recursos: RecursoApuApi[] }>(
      `/proyectos/${encodeURIComponent(proyectoId)}/presupuesto-contractual/${encodeURIComponent(lineaId)}/recursos`,
    ),
  contabilidadObra: (proyectoId: string) =>
    request<{ proyecto: { id: string; nombre: string }; movimientos: MovimientoContabilidadObraApi[] }>(
      `/proyectos/${encodeURIComponent(proyectoId)}/contabilidad-obra`,
    ),
  crearMovimientoContabilidadObra: (proyectoId: string, movimiento: NuevoMovimientoContabilidadObra) =>
    request<{ movimiento: MovimientoContabilidadObraApi }>(
      `/proyectos/${encodeURIComponent(proyectoId)}/contabilidad-obra`,
      { method: "POST", body: movimiento },
    ),
  subirFacturaMovimiento: (proyectoId: string, movimientoId: string, archivo: File) => {
    const formulario = new FormData();
    formulario.append("archivo", archivo);
    return subirArchivo<{ facturaNombre: string }>(
      `/proyectos/${encodeURIComponent(proyectoId)}/contabilidad-obra/${encodeURIComponent(movimientoId)}/factura`,
      formulario,
    );
  },
  quitarFacturaMovimiento: (proyectoId: string, movimientoId: string) =>
    request<{ ok: true }>(`/proyectos/${encodeURIComponent(proyectoId)}/contabilidad-obra/${encodeURIComponent(movimientoId)}/factura`, { method: "DELETE" }),
  facturaMovimientoUrl: (proyectoId: string, movimientoId: string, descargar = false) =>
    `${API_URL}/proyectos/${encodeURIComponent(proyectoId)}/contabilidad-obra/${encodeURIComponent(movimientoId)}/factura${descargar ? "?descargar=1" : ""}`,

  actualizarMovimientoContabilidadObra: (proyectoId: string, movimientoId: string, movimiento: NuevoMovimientoContabilidadObra) =>
    request<{ movimiento: MovimientoContabilidadObraApi }>(
      `/proyectos/${encodeURIComponent(proyectoId)}/contabilidad-obra/${encodeURIComponent(movimientoId)}`,
      { method: "PATCH", body: movimiento },
    ),
  eliminarMovimientoContabilidadObra: (proyectoId: string, movimientoId: string) =>
    request<{ ok: boolean }>(
      `/proyectos/${encodeURIComponent(proyectoId)}/contabilidad-obra/${encodeURIComponent(movimientoId)}`,
      { method: "DELETE" },
    ),

  crearActividad: (proyectoId: string, datos: NuevaActividad) =>
    request<{ actividad: ActividadApi }>(
      `/proyectos/${encodeURIComponent(proyectoId)}/actividades`,
      { method: "POST", body: datos },
    ),
  actualizarActividad: (proyectoId: string, actividadId: string, datos: Partial<NuevaActividad>) =>
    request<{ actividad: ActividadApi }>(
      `/proyectos/${encodeURIComponent(proyectoId)}/actividades/${encodeURIComponent(actividadId)}`,
      { method: "PATCH", body: datos },
    ),
  eliminarActividad: (proyectoId: string, actividadId: string) =>
    request<{ ok: boolean }>(
      `/proyectos/${encodeURIComponent(proyectoId)}/actividades/${encodeURIComponent(actividadId)}`,
      { method: "DELETE" },
    ),

  crearDesembolso: (proyectoId: string, datos: NuevoDesembolso) =>
    request<{ desembolso: DesembolsoApi }>(
      `/proyectos/${encodeURIComponent(proyectoId)}/desembolsos`,
      { method: "POST", body: datos },
    ),
  eliminarDesembolso: (proyectoId: string, desembolsoId: string) =>
    request<{ ok: boolean }>(
      `/proyectos/${encodeURIComponent(proyectoId)}/desembolsos/${encodeURIComponent(desembolsoId)}`,
      { method: "DELETE" },
    ),

  estructuras: () => request<{ estructuras: EstructuraApi[] }>("/estructuras"),
  estructura: (id: string) =>
    request<{ estructura: EstructuraApi }>(`/estructuras/${encodeURIComponent(id)}`),

  documentos: (proyectoId?: string, tipo?: string, edtActividadId?: string) =>
    request<{ documentos: DocumentoApi[] }>(
      `/documentos${query({ proyectoId, tipo, edtActividadId })}`,
    ),
  /** Elimina un documento (administrador o quien lo subió), p. ej. si se subió el archivo equivocado. */
  eliminarDocumento: (id: string) =>
    request<{ ok: boolean }>(`/documentos/${encodeURIComponent(id)}`, { method: "DELETE" }),
  subirDocumento: async (
    archivo: File,
    datos: {
      proyectoId: string;
      tipo: string;
      fechaDocumento: string;
      numeroDocumento?: string | null;
      carpeta?: string | null;
      estado: string;
      version?: string;
      nombre?: string;
      edtActividadId?: string | null;
    },
  ) => {
    const meta = await subirEnBlob(archivo, "documentos");
    if (meta) {
      return request<{ documento: DocumentoApi }>("/documentos", {
        method: "POST",
        body: { ...datos, version: datos.version ?? "v1.0", archivo: meta },
      });
    }

    const formulario = new FormData();
    formulario.append("proyectoId", datos.proyectoId);
    formulario.append("tipo", datos.tipo);
    formulario.append("fechaDocumento", datos.fechaDocumento);
    if (datos.numeroDocumento) formulario.append("numeroDocumento", datos.numeroDocumento);
    if (datos.carpeta) formulario.append("carpeta", datos.carpeta);
    if (datos.edtActividadId) formulario.append("edtActividadId", datos.edtActividadId);
    formulario.append("estado", datos.estado);
    formulario.append("version", datos.version ?? "v1.0");
    if (datos.nombre?.trim()) formulario.append("nombre", datos.nombre.trim());
    formulario.append("archivo", archivo);
    return subirArchivo<{ documento: DocumentoApi }>("/documentos", formulario);
  },
  actualizarDocumento: async (
    id: string,
    datos: {
      tipo?: string;
      fechaDocumento?: string | null;
      numeroDocumento?: string | null;
      carpeta?: string | null;
      estado?: string;
      version?: string;
      nombre?: string;
      edtActividadId?: string | null;
    },
    archivo?: File,
  ) => {
    if (archivo) {
      const meta = await subirEnBlob(archivo, "documentos");
      if (meta) {
        return request<{ documento: DocumentoApi }>(`/documentos/${encodeURIComponent(id)}`, {
          method: "PATCH",
          body: { ...datos, archivo: meta },
        });
      }

      const formulario = new FormData();
      if (datos.nombre?.trim()) formulario.append("nombre", datos.nombre.trim());
      if (datos.tipo) formulario.append("tipo", datos.tipo);
      if (datos.carpeta !== undefined) formulario.append("carpeta", datos.carpeta ?? "");
      if (datos.estado) formulario.append("estado", datos.estado);
      if (datos.version) formulario.append("version", datos.version);
      if (datos.fechaDocumento !== undefined) {
        formulario.append("fechaDocumento", datos.fechaDocumento ?? "");
      }
      if (datos.numeroDocumento !== undefined) {
        formulario.append("numeroDocumento", datos.numeroDocumento ?? "");
      }
      if (datos.edtActividadId !== undefined) {
        formulario.append("edtActividadId", datos.edtActividadId ?? "");
      }
      formulario.append("archivo", archivo);
      return subirArchivo<{ documento: DocumentoApi }>(
        `/documentos/${encodeURIComponent(id)}`,
        formulario,
        "PATCH",
      );
    }

    return request<{ documento: DocumentoApi }>(`/documentos/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: datos,
    });
  },
  documentoArchivoUrl: (id: string, descargar = false) =>
    `${API_URL}/documentos/${encodeURIComponent(id)}/archivo${descargar ? "?descargar=1" : ""}`,
  documentosZipUrl: (proyectoId: string) =>
    `${API_URL}/documentos/zip?proyectoId=${encodeURIComponent(proyectoId)}`,
  compartidos: (proyectoId: string, carpeta?: string) =>
    request<{ compartidos: CompartidoApi[] }>(`/compartidos${query({ proyectoId, carpeta })}`),
  crearCompartido: (datos: {
    proyectoId: string;
    carpeta: string;
    etiqueta?: string;
    permiteSubida?: boolean;
    diasVigencia?: number | null;
  }) => request<CompartidoCreadoApi>("/compartidos", { method: "POST", body: datos }),
  revocarCompartido: (id: string) =>
    request<{ ok: boolean }>(`/compartidos/${encodeURIComponent(id)}`, { method: "DELETE" }),
  accesosCompartido: (id: string) =>
    request<{ accesos: AccesoCompartidoApi[] }>(`/compartidos/${encodeURIComponent(id)}/accesos`),
  compartidoPublico: (token: string) =>
    request<CompartidoPublicoApi>(`/compartido/${encodeURIComponent(token)}`),
  compartidoArchivoUrl: (token: string, documentoId: string) =>
    `${API_URL}/compartido/${encodeURIComponent(token)}/documentos/${encodeURIComponent(documentoId)}/archivo`,
  subirArchivoCompartido: async (token: string, archivo: File, subidaRuta: string, fechaDocumento: string) => {
    const meta = await subirEnBlobCompartido(archivo, token, subidaRuta);
    if (meta) {
      return request<{ documento: DocumentoCompartidoApi }>(
        `/compartido/${encodeURIComponent(token)}/archivos`,
        { method: "POST", body: { archivo: meta, fechaDocumento } },
      );
    }

    const formulario = new FormData();
    formulario.append("fechaDocumento", fechaDocumento);
    formulario.append("archivo", archivo);
    return subirArchivo<{ documento: DocumentoCompartidoApi }>(
      `/compartido/${encodeURIComponent(token)}/archivos`,
      formulario,
    );
  },

  personal: () => request<ArbolPersonalApi>("/personal"),
  crearCarpetaPersonal: (datos: { raiz: "proyectos" | "documentacion"; rutaPadre?: string; nombre: string }) =>
    request<{ carpeta: CarpetaPersonalApi }>("/personal/carpetas", { method: "POST", body: datos }),
  eliminarCarpetaPersonal: (id: string) =>
    request<{ ok: boolean }>(`/personal/carpetas/${encodeURIComponent(id)}`, { method: "DELETE" }),
  googleEstado: () => request<EstadoGoogleApi>("/google/estado"),
  googleConectar: () => request<{ url: string }>("/google/conectar"),
  googleDesconectar: () => request<{ ok: boolean }>("/google/desconectar", { method: "POST" }),
  googleEventos: (desde: string, hasta: string) =>
    request<{ eventos: EventoGoogleApi[] }>(`/google/calendario?desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}`),
  googleCrearEvento: (datos: { titulo: string; descripcion?: string; lugar?: string; inicio: string; fin: string; todoElDia?: boolean }) =>
    request<{ id: string; enlace: string | null }>("/google/calendario", { method: "POST", body: datos }),
  googleCorreos: (q = "") => request<{ correos: CorreoGoogleApi[] }>(`/google/gmail${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  subirArchivoPersonal: async (usuarioId: string, carpetaId: string, archivo: File, fechaDocumento: string) => {
    const meta = await subirEnBlob(archivo, "personal", `personal/${usuarioId}`);
    if (meta) {
      return request<{ archivo: ArchivoPersonalApi }>("/personal/archivos", {
        method: "POST",
        body: { carpetaId, archivo: meta, fechaDocumento },
      });
    }

    const formulario = new FormData();
    formulario.append("carpetaId", carpetaId);
    formulario.append("fechaDocumento", fechaDocumento);
    formulario.append("archivo", archivo);
    return subirArchivo<{ archivo: ArchivoPersonalApi }>("/personal/archivos", formulario);
  },
  archivoPersonalUrl: (id: string) =>
    `${API_URL}/personal/archivos/${encodeURIComponent(id)}/archivo`,
  eliminarArchivoPersonal: (id: string) =>
    request<{ ok: boolean }>(`/personal/archivos/${encodeURIComponent(id)}`, { method: "DELETE" }),
  importarDocumentosZip: async (archivo: File, proyectoId: string) => {
    const meta = await subirEnBlob(archivo, "paquetes");
    if (meta) {
      return request<ResumenZipApi>("/documentos/zip", {
        method: "POST",
        body: { proyectoId, archivo: meta },
      });
    }

    const formulario = new FormData();
    formulario.append("proyectoId", proyectoId);
    formulario.append("archivo", archivo);
    return subirArchivo<ResumenZipApi>("/documentos/zip", formulario);
  },
  edt: (proyectoId: string) =>
    request<EdtApi>(`/edt/${encodeURIComponent(proyectoId)}`),
  crearFaseEdt: (
    proyectoId: string,
    datos: { nombre: string; descripcion?: string; dependeDeFaseId?: string | null },
  ) =>
    request<{ fase: EdtFaseApi }>(`/edt/${encodeURIComponent(proyectoId)}/fases`, {
      method: "POST",
      body: datos,
    }),
  actualizarFaseEdt: (
    id: string,
    datos: { nombre?: string; descripcion?: string; dependeDeFaseId?: string | null },
  ) =>
    request<{ fase: EdtFaseApi }>(`/edt/fases/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: datos,
    }),
  eliminarFaseEdt: (id: string) =>
    request<{ ok: boolean }>(`/edt/fases/${encodeURIComponent(id)}`, { method: "DELETE" }),
  crearEdtActividad: (proyectoId: string, datos: NuevaEdtActividad) =>
    request<{ actividad: EdtActividadApi }>(`/edt/${encodeURIComponent(proyectoId)}`, {
      method: "POST",
      body: datos,
    }),
  actualizarEdtActividad: (
    id: string,
    datos: Partial<NuevaEdtActividad> & { padreId?: string | null },
  ) =>
    request<{ actividad: EdtActividadApi }>(`/edt/actividades/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: datos,
    }),
  eliminarEdtActividad: (id: string) =>
    request<{ ok: boolean }>(`/edt/actividades/${encodeURIComponent(id)}`, { method: "DELETE" }),
  cargarPlantillaEdt: (proyectoId: string) =>
    request<
      EdtApi & {
        plantilla: TipoContrato;
        fasesPlantilla: number;
        creados: number;
        tablerosCreados: number;
        tareasCreadas: number;
      }
    >(`/edt/${encodeURIComponent(proyectoId)}/plantilla`, { method: "POST" }),
  enviarCorreoActividad: (id: string, mensaje?: string) =>
    request<{ ok: boolean; asunto: string; enviadoEn: string | null; documentoId: string | null }>(
      `/edt/actividades/${encodeURIComponent(id)}/correo`,
      { method: "POST", body: { mensaje } },
    ),
  sincronizarCorreos: (proyectoId?: string) =>
    request<{
      ok: boolean;
      revisados: number;
      registrados: number;
      documentos: number;
      ignorados: number;
      adjuntos: number;
      correo: boolean;
    }>(`/edt/correos/sincronizar${query({ proyectoId })}`, { method: "POST" }),

  contactosExternos: (buscar?: string) =>
    request<{ contactos: ContactoExternoApi[] }>(
      `/contactos-externos${query({ buscar })}`,
    ),
  crearContactoExterno: (datos: { nombre: string; email: string; organizacion?: string }) =>
    request<{ contacto: ContactoExternoApi }>("/contactos-externos", {
      method: "POST",
      body: datos,
    }),
  actualizarContactoExterno: (
    id: string,
    datos: { nombre?: string; email?: string; organizacion?: string; activo?: boolean },
  ) =>
    request<{ contacto: ContactoExternoApi }>(
      `/contactos-externos/${encodeURIComponent(id)}`,
      { method: "PATCH", body: datos },
    ),

  informes: (proyecto?: string) =>
    request<{ informes: InformeApi[] }>(`/informes${query({ proyecto })}`),
  crearInforme: (datos: {
    tipo: "Semanal";
    proyecto: string;
    periodoInicio: string;
    periodoFin: string;
    contenido: string;
  }) => request<{ informe: InformeApi }>("/informes", { method: "POST", body: datos }),
  consolidarInforme: (
    datos:
      | { tipo: "Mensual"; proyecto: string; anio: number; mes: number }
      | { tipo: "Trimestral"; proyecto: string; anio: number; trimestre: number },
  ) =>
    request<{ informe: InformeApi; orígenes: number }>("/informes/consolidar", {
      method: "POST",
      body: datos,
    }),
  auditoria: (registro?: string) =>
    request<{ auditoria: AuditoriaApi[] }>(`/auditoria${query({ registro })}`),

  valores: () => request<{ valores: ValorReferenciaApi[] }>("/valores"),
  subirValor: async (
    archivo: File,
    datos: { tipo: string; nombre?: string; descripcion?: string },
  ) => {
    const meta = await subirEnBlob(archivo, "valores");
    if (meta) {
      return request<{ valor: ValorReferenciaApi }>("/valores", {
        method: "POST",
        body: { ...datos, archivo: meta },
      });
    }

    const formulario = new FormData();
    formulario.append("tipo", datos.tipo);
    if (datos.nombre?.trim()) formulario.append("nombre", datos.nombre.trim());
    if (datos.descripcion?.trim()) formulario.append("descripcion", datos.descripcion.trim());
    formulario.append("archivo", archivo);
    return subirArchivo<{ valor: ValorReferenciaApi }>("/valores", formulario);
  },
  valorArchivoUrl: (id: string, descargar = false) =>
    `${API_URL}/valores/${encodeURIComponent(id)}/archivo${descargar ? "?descargar=1" : ""}`,
  actualizarValor: (
    id: string,
    datos: { nombre?: string; tipo?: string; descripcion?: string | null },
  ) =>
    request<{ valor: ValorReferenciaApi }>(`/valores/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: datos,
    }),
  reemplazarValorArchivo: async (id: string, archivo: File) => {
    const meta = await subirEnBlob(archivo, "valores");
    if (meta) {
      return request<{ valor: ValorReferenciaApi }>(
        `/valores/${encodeURIComponent(id)}/archivo`,
        { method: "POST", body: { archivo: meta } },
      );
    }

    const formulario = new FormData();
    formulario.append("archivo", archivo);
    return subirArchivo<{ valor: ValorReferenciaApi }>(
      `/valores/${encodeURIComponent(id)}/archivo`,
      formulario,
    );
  },
  valorEstilos: (id: string, hoja: string) =>
    request<{ estilos: EstilosLibroApi }>(
      `/valores/${encodeURIComponent(id)}/estilos${query({ hoja })}`,
    ),
  valorTablas: (id: string) =>
    request<{ tablas: ValorTablaApi[] }>(`/valores/${encodeURIComponent(id)}/tablas`),
  valorTablaFilas: (id: string, tablaId: string) =>
    request<{ tabla: ValorTablaApi & { filas: string[][] } }>(
      `/valores/${encodeURIComponent(id)}/tablas/${encodeURIComponent(tablaId)}/filas`,
    ),
  guardarValorTabla: (id: string, datos: NuevaValorTabla) =>
    request<{ tabla: ValorTablaApi }>(`/valores/${encodeURIComponent(id)}/tablas`, {
      method: "POST",
      body: datos,
    }),
  eliminarValorTabla: (id: string, tablaId: string) =>
    request<{ ok: boolean }>(
      `/valores/${encodeURIComponent(id)}/tablas/${encodeURIComponent(tablaId)}`,
      { method: "DELETE" },
    ),
  eliminarValor: (id: string) =>
    request<{ ok: boolean }>(`/valores/${encodeURIComponent(id)}`, { method: "DELETE" }),
  formatos: () => request<{ formatos: FormatoApi[] }>("/formatos"),
  crearFormato: (datos: { nombre: string; descripcion?: string; campos: string[]; valorId?: string | null }) =>
    request<{ formato: FormatoApi }>("/formatos", { method: "POST", body: datos }),
  actualizarFormato: (
    id: string,
    datos: { nombre?: string; descripcion?: string | null; campos?: string[]; valorId?: string | null },
  ) =>
    request<{ formato: FormatoApi }>(`/formatos/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: datos,
    }),
  eliminarFormato: (id: string) =>
    request<{ ok: boolean }>(`/formatos/${encodeURIComponent(id)}`, { method: "DELETE" }),
  registrosFormato: (formatoId: string) =>
    request<{ registros: RegistroFormatoApi[] }>(`/formatos/${encodeURIComponent(formatoId)}/registros`),
  crearRegistroFormato: (formatoId: string, valores: Record<string, string>) =>
    request<{ registro: RegistroFormatoApi }>(`/formatos/${encodeURIComponent(formatoId)}/registros`, {
      method: "POST",
      body: { valores },
    }),

  tableros: () => request<{ tableros: (TableroApi & { totalTareas: number })[] }>("/tableros"),
  crearTablero: (datos: { nombre: string; descripcion: string }) =>
    request<{ tablero: TableroApi & { totalTareas: number } }>("/tableros", {
      method: "POST",
      body: datos,
    }),
  tablero: (id: string) => request<{ tablero: TableroApi; tareas: TareaTablero[] }>(`/tableros/${id}`),
  tableroGeneral: (proyectoId?: string, faseId?: string) =>
    request<TableroGeneralApi>(`/tableros/general${query({ proyectoId, faseId })}`),
  miTablero: () =>
    request<{
      tareasProyecto: TareaTablero[];
      tareasPersonales: TareaPersonal[];
      proyectos: Array<{ id: string; nombre: string }>;
    }>("/mi-tablero"),
  crearTareaPersonal: (datos: NuevaTareaPersonal) =>
    request<{ tarea: TareaPersonal }>("/mi-tablero/personales", { method: "POST", body: datos }),
  actualizarTareaPersonal: (id: string, datos: Partial<NuevaTareaPersonal>) =>
    request<{ tarea: TareaPersonal }>(`/mi-tablero/personales/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: datos,
    }),
  eliminarTareaPersonal: (id: string) =>
    request<{ ok: boolean }>(`/mi-tablero/personales/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  /** Contabilidad de todos los proyectos (sección del contador). */
  contabilidadGeneral: (filtros: { desde?: string; hasta?: string } = {}) => {
    const q = new URLSearchParams(Object.entries(filtros).filter(([, v]) => v) as [string, string][]).toString();
    return request<ContabilidadGeneralApi>(`/contabilidad/resumen${q ? `?${q}` : ""}`);
  },
  catalogosLicitacion: () => request<CatalogosLicitacionApi>("/licitaciones/catalogos"),
  carpetasLicitacion: (seccion: SeccionLicitacion) =>
    request<{ carpetas: CarpetaLicitacionApi[] }>(`/licitaciones/carpetas?seccion=${seccion}`),
  crearCarpetaLicitacion: (datos: NuevaCarpetaLicitacion) =>
    request<{ carpeta: CarpetaLicitacionApi }>("/licitaciones/carpetas", { method: "POST", body: datos }),
  actualizarCarpetaLicitacion: (id: string, datos: Partial<NuevaCarpetaLicitacion>) =>
    request<{ carpeta: CarpetaLicitacionApi }>(`/licitaciones/carpetas/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: datos,
    }),
  eliminarCarpetaLicitacion: (id: string) =>
    request<{ ok: boolean }>(`/licitaciones/carpetas/${encodeURIComponent(id)}`, { method: "DELETE" }),
  archivosLicitacion: (carpetaId: string) =>
    request<{ archivos: ArchivoLicitacionApi[] }>(`/licitaciones/carpetas/${encodeURIComponent(carpetaId)}/archivos`),
  /** Sube un documento: el nombre final siempre es "AAAA-MM-DD Nombre.ext". */
  subirArchivoLicitacion: async (
    carpetaId: string,
    archivo: File,
    datos: { nombre: string; fechaDocumento: string },
  ) => {
    const ruta = `/licitaciones/carpetas/${encodeURIComponent(carpetaId)}/archivos`;
    const meta = await subirEnBlob(archivo, "licitaciones");
    if (meta) {
      return request<{ archivo: ArchivoLicitacionApi }>(ruta, { method: "POST", body: { ...datos, archivo: meta } });
    }
    const formulario = new FormData();
    formulario.append("nombre", datos.nombre);
    formulario.append("fechaDocumento", datos.fechaDocumento);
    formulario.append("archivo", archivo);
    return subirArchivo<{ archivo: ArchivoLicitacionApi }>(ruta, formulario);
  },
  renombrarArchivoLicitacion: (id: string, datos: { nombre: string; fechaDocumento: string }) =>
    request<{ archivo: ArchivoLicitacionApi }>(`/licitaciones/archivos/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: datos,
    }),
  eliminarArchivoLicitacion: (id: string) =>
    request<{ ok: boolean }>(`/licitaciones/archivos/${encodeURIComponent(id)}`, { method: "DELETE" }),
  archivoLicitacionUrl: (id: string, descargar = false) =>
    `${API_URL}/licitaciones/archivos/${encodeURIComponent(id)}${descargar ? "?descargar=1" : ""}`,

  /** Tarea libre: sin proyecto ni EDT; el servidor la guarda en el tablero "Tareas libres". */
  crearTareaLibre: (datos: Omit<NuevaTarea, "proyectoId" | "edtActividadId">) =>
    request<{ tarea: TareaTablero }>("/tableros/libre/tareas", { method: "POST", body: datos }),
  crearTarea: (tableroId: string, datos: NuevaTarea) =>
    request<{ tarea: TareaTablero }>(`/tableros/${tableroId}/tareas`, { method: "POST", body: datos }),
  actualizarTarea: (tableroId: string, tareaId: string, datos: Partial<NuevaTarea>) =>
    request<{ tarea: TareaTablero }>(`/tableros/${tableroId}/tareas/${tareaId}`, {
      method: "PATCH",
      body: datos,
    }),
  eliminarTarea: (tableroId: string, tareaId: string) =>
    request<{ ok: boolean }>(tareaPath(tableroId, tareaId), { method: "DELETE" }),
  marcarEntendido: (tableroId: string, tareaId: string) =>
    request<{ tarea: TareaTablero }>(`${tareaPath(tableroId, tareaId)}/entendido`, {
      method: "POST",
    }),
  enviarRevision: (tableroId: string, tareaId: string) =>
    request<{ tarea: TareaTablero }>(`${tareaPath(tableroId, tareaId)}/enviar-revision`, {
      method: "POST",
    }),
  aprobarTarea: (tableroId: string, tareaId: string) =>
    request<{ tarea: TareaTablero }>(`${tareaPath(tableroId, tareaId)}/aprobar`, {
      method: "POST",
    }),
  devolverTarea: (tableroId: string, tareaId: string, motivo: string) =>
    request<{ tarea: TareaTablero }>(`${tareaPath(tableroId, tareaId)}/devolver`, {
      method: "POST",
      body: { motivo },
    }),

  comentariosTarea: (tableroId: string, tareaId: string) =>
    request<{ comentarios: ComentarioTarea[] }>(`${tareaPath(tableroId, tareaId)}/comentarios`),
  crearComentario: (tableroId: string, tareaId: string, contenido: string) =>
    request<{ comentario: ComentarioTarea }>(`${tareaPath(tableroId, tareaId)}/comentarios`, {
      method: "POST",
      body: { contenido },
    }),
  eliminarComentario: (tableroId: string, tareaId: string, comentarioId: string) =>
    request<{ ok: boolean }>(
      `${tareaPath(tableroId, tareaId)}/comentarios/${encodeURIComponent(comentarioId)}`,
      { method: "DELETE" },
    ),
  adjuntosTarea: (tableroId: string, tareaId: string) =>
    request<{ adjuntos: AdjuntoTarea[] }>(`${tareaPath(tableroId, tareaId)}/adjuntos`),
  subirAdjunto: async (tableroId: string, tareaId: string, archivo: File, fechaDocumento?: string) => {
    const ruta = `${tareaPath(tableroId, tareaId)}/adjuntos`;
    const meta = await subirEnBlob(archivo, "tareas");
    if (meta) {
      return request<{ adjunto: AdjuntoTarea }>(ruta, { method: "POST", body: { archivo: meta, fechaDocumento } });
    }

    const datos = new FormData();
    if (fechaDocumento) datos.append("fechaDocumento", fechaDocumento);
    datos.append("archivo", archivo);
    return subirArchivo<{ adjunto: AdjuntoTarea }>(ruta, datos);
  },
  eliminarAdjunto: (tableroId: string, tareaId: string, adjuntoId: string) =>
    request<{ ok: boolean }>(
      `${tareaPath(tableroId, tareaId)}/adjuntos/${encodeURIComponent(adjuntoId)}`,
      { method: "DELETE" },
    ),
  adjuntoUrl: (tableroId: string, tareaId: string, adjuntoId: string, descargar = false) =>
    `${API_URL}${tareaPath(tableroId, tareaId)}/adjuntos/${encodeURIComponent(adjuntoId)}/archivo${
      descargar ? "?descargar=1" : ""
    }`,

  usuariosAsignables: () =>
    request<{ usuarios: UsuarioAsignable[] }>("/usuarios/asignables"),
  usuarios: () => request<{ usuarios: UsuarioAdmin[] }>("/usuarios"),
  crearUsuario: (datos: { email: string; nombre: string; rol: Rol; password: string }) =>
    request<{ usuario: UsuarioAdmin }>("/usuarios", { method: "POST", body: datos }),
  actualizarUsuario: (id: string, datos: { nombre?: string; rol?: Rol; activo?: boolean }) =>
    request<{ usuario: UsuarioAdmin }>(`/usuarios/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: datos,
    }),
  aprobarUsuario: (id: string, rol: Rol) =>
    request<{ usuario: UsuarioAdmin }>(`/usuarios/${encodeURIComponent(id)}/aprobar`, {
      method: "POST",
      body: { rol },
    }),
  proyectosDeUsuario: (id: string) =>
    request<{ proyectos: { proyectoId: string; nombre: string; acceso: "lectura" | "edicion" }[] }>(
      `/usuarios/${encodeURIComponent(id)}/proyectos`,
    ),
  asignarProyectos: (id: string, proyectos: { proyectoId: string; acceso: "lectura" | "edicion" }[]) =>
    request<{ ok: boolean; total: number }>(`/usuarios/${encodeURIComponent(id)}/proyectos`, {
      method: "PUT",
      body: { proyectos },
    }),
  rechazarSolicitud: (id: string) =>
    request<{ ok: boolean }>(`/usuarios/${encodeURIComponent(id)}/solicitud`, {
      method: "DELETE",
    }),
  reiniciar2faUsuario: (id: string) =>
    request<{ ok: boolean }>(`/usuarios/${encodeURIComponent(id)}/2fa/reset`, {
      method: "POST",
    }),

  notificaciones: () =>
    request<{
      notificaciones: NotificacionTarea[];
      total: number;
      alcance: AlcanceNotificaciones;
    }>("/notificaciones"),

  calendario: (desde: string, hasta: string, alcance: "mias" | "equipo" = "mias") =>
    request<CalendarioDatos>(`/calendario${query({ desde, hasta, alcance })}`),
  crearEvento: (datos: NuevoEvento) =>
    request<{ evento: EventoCalendario }>("/calendario/eventos", { method: "POST", body: datos }),
  actualizarEvento: (id: string, datos: Partial<NuevoEvento>) =>
    request<{ evento: EventoCalendario }>(`/calendario/eventos/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: datos,
    }),
  eliminarEvento: (id: string) =>
    request<{ ok: boolean }>(`/calendario/eventos/${encodeURIComponent(id)}`, { method: "DELETE" }),
};
