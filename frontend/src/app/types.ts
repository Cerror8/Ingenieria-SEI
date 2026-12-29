export type Rol = "admin" | "licitador" | "contador" | "usuario" | "externo";

export type Proveedor = "google" | "local";

export type Usuario = {
  id: string;
  email: string;
  nombre: string;
  fotoUrl: string | null;
  telefono: string | null;
  whatsappOptIn: boolean;
  proveedor: Proveedor;
  rol: Rol;
  totpHabilitado: boolean;
  ultimoAcceso: string | null;
};

export type UsuarioAsignable = Pick<Usuario, "id" | "nombre" | "fotoUrl" | "rol">;

export type UsuarioAdmin = Usuario & {
  activo: boolean;
  pendienteAprobacion: boolean;
  creadoEn: string;
  tareasAsignadas: number;
  tareasCompletadas: number;
};

export type ProjectStatus =
  | "En formulación"
  | "En ejecución"
  | "En ejecución, prorrogado en tiempo"
  | "En ejecución, adición presupuestal"
  | "En ejecución, modificado"
  | "Suspendido"
  | "Finalizado"
  | "Cerrado";
export type IndicatorStatus = "Cumplido" | "En riesgo" | "No cumplido" | "Pendiente";
export type DocStatus = "Aprobado" | "En revisión" | "Borrador" | "Rechazado";
export type ViewType =
  | "dashboard"
  | "projects"
  | "create-project"
  | "edit-project"
  | "project-detail"
  | "antecedentes"
  | "informes"
  | "documentos"
  | "seguimiento"
  | "presupuesto"
  | "tableros"
  | "licitaciones"
  | "contabilidad"
  | "mi-tablero"
  | "calendario"
  | "formatos"
  | "usuarios"
  | "indicadores"
  | "oportunidades"
  | "perfil";

export interface Project {
  id: string;
  name: string;
  correoContacto?: string;
  celularContacto?: string;
  tieneLogo?: boolean;
  miAcceso?: "lectura" | "edicion";
  nombreCorto: string;
  numeroContrato: string;
  organizadores: string;
  entidadContratante: string;
  entidadContratista: string;
  fechaAsignacion: string;
  creadoPor: string | null;
  creadoEn: string;
  liderId: string | null;
  liderNombre: string | null;
  estructura: string | null;
  line: string;
  tipoContrato: "Obra" | "Interventoría" | "Consultoría";
  responsible: string;
  status: ProjectStatus;
  progress: number;
  progressSource: "Manual" | "EDT" | "Gantt";
  budget: number;
  budgetNegotiation: number;
  budgetExecution: number;
  budgetAlert: number;
  budgetExecuted: number;
  startDate: string;
  endDate: string;
  startIso: string;
  endIso: string;
  daysLeft: number;
  dependency: string;
  objective: string;
}

export interface Indicator {
  id: string;
  name: string;
  goal: string;
  advance: string;
  compliance: number;
  status: IndicatorStatus;
  responsible: string;
  date: string;
  dateIso: string;
  projectId: string;
  origen: "Manual" | "EDT";
  edtFaseId: string | null;
  edtFaseNombre: string | null;
  edtActividadesIds: string[];
}

export interface Document {
  id: string;
  name: string;
  type: string;
  version: string;
  date: string;
  documentDate: string;
  documentNumber: string | null;
  user: string;
  status: DocStatus;
  projectId: string;
  fileName: string | null;
  fileSize: number | null;
  folder: string | null;
  edtActividadId: string | null;
}

export interface AuditEntry {
  date: string;
  user: string;
  action: string;
  entity: string;
  record: string;
  prevValue: string;
  newValue: string;
}

export interface Report {
  id: string;
  date: string;
  type: string;
  period: string;
  project: string;
  generatedBy: string;
  format: string;
  periodStart: string | null;
  periodEnd: string | null;
  content: string;
  consolidated: boolean;
}

export interface Desembolso {
  id: string;
  fecha: string;
  concepto: string;
  valor: number;
  clase: "Desembolso" | "Acta parcial";
  numeroActa: string | null;
  projectId: string;
}

export interface GanttActivity {
  id: string;
  name: string;
  responsible: string;
  startMonth: number;
  endMonth: number;
  progress: number;
  status: "Pendiente" | "En curso" | "Completada" | "Retrasada";
  isMilestone?: boolean;
  faseId?: string | null;
  faseNombre?: string | null;
  faseOrden?: number | null;
  edtActividadId?: string | null;
  fechaCumplimiento?: string | null;
}

export type PrioridadTablero = "Alta" | "Media" | "Baja";

export type ColumnaTablero = "por-hacer" | "en-curso" | "en-revision" | "completado";

export interface TareaTablero {
  id: string;
  tableroId: string;
  tableroNombre: string | null;
  tableroProyectoId: string | null;
  tableroFaseId: string | null;
  tableroTipo: "Manual" | "Fase" | null;
  faseNombre: string | null;
  faseOrden: number | null;
  proyectoId: string | null;
  proyectoNombre: string | null;
  proyectoLiderId: string | null;
  proyectoLiderNombre: string | null;
  tableroCreadoPor: string | null;
  tableroCreadoPorNombre: string | null;
  titulo: string;
  descripcion: string;
  columna: ColumnaTablero;
  responsable: string;
  responsableId: string | null;
  responsableFoto: string | null;
  edtActividadId: string | null;
  edtActividadNombre: string | null;
  edtEtapa: number | null;
  edtEstado: string | null;
  edtTipo: "Actividad" | "Documento" | "Acta" | null;
  edtRequiereDocumento: boolean | null;
  creadoPor: string | null;
  creadoPorNombre: string | null;
  prioridad: PrioridadTablero;
  fechaLimite: string;
  etiqueta: string;
  completadoEn: string | null;
  ultimaDevolucionEn: string | null;
  comentarios: number;
  adjuntos: number;
}

export type ColumnaPersonal = "por-hacer" | "en-curso" | "completado";

export interface TareaPersonal {
  id: string;
  titulo: string;
  descripcion: string;
  proyectoId: string | null;
  proyectoNombre: string | null;
  columna: ColumnaPersonal;
  prioridad: PrioridadTablero;
  fechaLimite: string | null;
  etiqueta: string;
  orden: number;
  completadoEn: string | null;
  creadoEn: string;
  actualizadoEn: string;
}

export type ComentarioTarea = {
  id: string;
  contenido: string;
  autor: string;
  usuarioId: string | null;
  autorFoto: string | null;
  creadoEn: string;
};

export type AdjuntoTarea = {
  id: string;
  nombre: string;
  mime: string | null;
  tamano: number;
  usuarioId: string | null;
  subidoPor: string;
  autorFoto: string | null;
  creadoEn: string;
};

export type AlcanceNotificaciones = "todas" | "mias";

export type NotificacionTarea = {
  id: string;
  titulo: string;
  prioridad: PrioridadTablero;
  columna: ColumnaTablero;
  responsable: string;
  fechaLimite: string;
  tableroId: string;
  tablero: string;
  diasRestantes: number;
};

export type EventoCalendario = {
  id: string;
  titulo: string;
  descripcion: string;
  fechaInicio: string;
  fechaFin: string;
  todoElDia: boolean;
  usuarioId: string;
  creadoEn: string;
};

export type TareaCalendario = {
  id: string;
  titulo: string;
  descripcion: string;
  prioridad: PrioridadTablero;
  columna: ColumnaTablero;
  fechaLimite: string;
  tableroId: string;
  tablero: string;
  responsable?: string | null;
};

export type CalendarioDatos = {
  tareas: TareaCalendario[];
  eventos: EventoCalendario[];
};

export type NuevoEvento = {
  titulo: string;
  descripcion: string;
  fechaInicio: string;
  fechaFin: string;
  todoElDia: boolean;
};
