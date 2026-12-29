import { useCallback, useEffect, useState } from "react";
import {
  FileText, FolderKanban, ChevronRight,
  Download, Eye, Edit2, ArrowLeft, X, Upload,
  Clock, Sliders, Archive, FileUp, ListChecks, Trash2
} from "lucide-react";
import {
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend, LineChart, Line,
  BarChart, Bar, Cell, ReferenceLine,
} from "recharts";
import type { AuditEntry, Desembolso, Document, GanttActivity, Project } from "../../../types";
import {
  api, mapActividad, mapAuditoria, mapDesembolso, mapDocumento, mapProyecto,
  type CurvaSApi, type EstructuraApi, type ResumenZipApi,
} from "../../../api/client";
import { CargandoModule, ErrorModule } from "../../../components/DataState";
import { SubirDocumentoModal } from "../../documentos/SubirDocumentoModal";
import { ActualizarDocumentoModal } from "../../documentos/ActualizarDocumentoModal";
import { ChecklistDocumentalModal } from "../ChecklistDocumentalModal";
import { VistaGeneralCarpetas } from "../../documentos/VistaGeneralCarpetas";
import { EdtTab } from "../EdtTab";
import { GanttTab } from "../GanttTab";
import { PresupuestoTab } from "../PresupuestoTab";
import { InformesView } from "../../informes/InformesView";
import { ACT_STATUS_CFG, GANTT_MONTHS, PROJ_TABS } from "../../../constants";
import { fmt } from "../../../lib/format";
import { nombreCarpeta } from "../../../lib/carpetas";
import { chartColor, ejeChart, estiloTooltipCompacto, gridChart } from "../../../lib/chartColors";
import { StatusBadge, Bar2, Crumb } from "../../../components/shared";
import logoSei from "../../../../assets/brand/logo-sei.png";
import { useAuth } from "../../../auth/AuthProvider";
import { esAdministrativo, esExterno } from "../../../lib/permisos";

// Un usuario externo solo consulta el resumen y los documentos del proyecto.
const TABS_EXTERNO = ["resumen", "documentos"];

const DOC_SIN_CARPETA = "__sin-carpeta";

export function ProjectDetailView({ projectId, initialTab = "resumen", onBack, onEdit, onShowToast, onTabChange }: {
  projectId: string; initialTab?: string; onBack: () => void; onEdit: () => void;
  onShowToast: (msg: string) => void;
  /** Avisa el cambio de pestaña para reflejarlo en la URL. */
  onTabChange?: (tab: string) => void;
}) {
  const [tab, setTab] = useState(initialTab);
  // La URL manda: al volver con el navegador se muestra la pestaña de esa dirección.
  useEffect(() => { setTab(initialTab); }, [initialTab]);
  useEffect(() => { onTabChange?.(tab); }, [tab, onTabChange]);
  const [docCat, setDocCat] = useState("Todos");
  const [docFolder, setDocFolder] = useState("Todas");
  const [docVistaGeneral, setDocVistaGeneral] = useState(false);
  const [seguimientoAvance, setSeguimientoAvance] = useState(0);
  const [guardandoAvance, setGuardandoAvance] = useState(false);
  const [mostrarSubida, setMostrarSubida] = useState(false);
  const [mostrarChecklist, setMostrarChecklist] = useState(false);
  const [docEditando, setDocEditando] = useState<Document | null>(null);
  const [mostrarZip, setMostrarZip] = useState(false);
  const [zipArchivo, setZipArchivo] = useState<File | null>(null);
  const [zipEnviando, setZipEnviando] = useState(false);
  const [zipError, setZipError] = useState<string | null>(null);
  const [zipResumen, setZipResumen] = useState<ResumenZipApi | null>(null);

  const [project, setProject] = useState<Project | null>(null);
  const [estructura, setEstructura] = useState<EstructuraApi | null>(null);
  const [projDocs, setProjDocs] = useState<Document[]>([]);
  const [desembolsos, setDesembolsos] = useState<Desembolso[]>([]);
  const [auditoria, setAuditoria] = useState<AuditEntry[]>([]);
  const [ganttActivities, setGanttActivities] = useState<GanttActivity[]>([]);
  const [curvaS, setCurvaS] = useState<CurvaSApi | null>(null);
  const [cargando, setCargando] = useState(true);
  const { usuario } = useAuth();
  const externo = esExterno(usuario?.rol);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const [detalle, auditoriaRes, curvaRes] = await Promise.all([
        api.proyecto(projectId),
        externo ? Promise.resolve({ auditoria: [] }) : api.auditoria(projectId),
        api.curvaS(projectId).catch(() => null),
      ]);
      const proyecto = mapProyecto(detalle.proyecto);
      setProject(proyecto);
      let estructuraDetalle: EstructuraApi | null = null;
      if (detalle.proyecto.estructura) {
        estructuraDetalle = (
          await api.estructura(detalle.proyecto.estructura).catch(() => ({ estructura: null }))
        ).estructura;
      }
      setEstructura(estructuraDetalle);
      setSeguimientoAvance(proyecto.progress);
      setProjDocs(detalle.documentos.map(mapDocumento));
      setDesembolsos(detalle.desembolsos.map(mapDesembolso));
      setGanttActivities(detalle.actividades.map(mapActividad));
      setCurvaS(curvaRes);
      setAuditoria(auditoriaRes.auditoria.map(mapAuditoria));
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar el proyecto.");
    } finally {
      setCargando(false);
    }
  }, [projectId, externo]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const recargarResumen = useCallback(async () => {
    const [detalle, curvaRes] = await Promise.all([
      api.proyecto(projectId),
      api.curvaS(projectId).catch(() => null),
    ]);
    setProject(mapProyecto(detalle.proyecto));
    setProjDocs(detalle.documentos.map(mapDocumento));
    setDesembolsos(detalle.desembolsos.map(mapDesembolso));
    setGanttActivities(detalle.actividades.map(mapActividad));
    setCurvaS(curvaRes);
  }, [projectId]);

  const recargarDocs = recargarResumen;

  const guardarAvance = async () => {
    if (!project || guardandoAvance) return;
    setGuardandoAvance(true);
    try {
      const { proyecto } = await api.actualizarProyecto(projectId, { avance: seguimientoAvance });
      setProject(mapProyecto(proyecto));
      setCurvaS(await api.curvaS(projectId).catch(() => null));
      onShowToast("Avance técnico actualizado.");
    } catch (e) {
      onShowToast(e instanceof Error ? e.message : "No se pudo actualizar el avance.");
    } finally {
      setGuardandoAvance(false);
    }
  };

  const importarZip = async () => {
    if (!zipArchivo) {
      setZipError("Selecciona el archivo ZIP.");
      return;
    }

    setZipEnviando(true);
    setZipError(null);
    setZipResumen(null);

    try {
      const resumen = await api.importarDocumentosZip(zipArchivo, projectId);
      setZipResumen(resumen);
      await recargarDocs();
      onShowToast(
        `Paquete aplicado: ${resumen.actualizados} reemplazado(s) y ${resumen.creados} nuevo(s).`,
      );
    } catch (e) {
      setZipError(e instanceof Error ? e.message : "No se pudo actualizar desde el ZIP.");
    } finally {
      setZipEnviando(false);
    }
  };

  if (cargando) return <CargandoModule mensaje="Cargando detalle del proyecto…" />;
  if (error) return <ErrorModule mensaje={error} onRetry={() => void cargar()} />;
  if (!project) return <ErrorModule mensaje="Proyecto no encontrado." />;

  const docCategories = ["Todos", "Actas", "Informes", "Antecedentes", "Evidencias", "Documentación técnica", "Comunicaciones", "Otros"];
  const carpetas = estructura?.carpetas ?? [];
  const carpetasConDocumentos = carpetas.filter((carpeta) =>
    projDocs.some((doc) => doc.folder === carpeta || doc.folder?.startsWith(`${carpeta}/`)),
  ).length;
  const docsPorTipo = docCat === "Todos" ? projDocs : projDocs.filter((doc) => doc.type === docCat);
  const docsSinCarpeta = projDocs.filter((doc) => !doc.folder).length;
  const filteredDocs = docsPorTipo.filter((doc) => {
    if (docFolder === "Todas") return true;
    if (docFolder === DOC_SIN_CARPETA) return !doc.folder;
    return (doc.folder ?? "").startsWith(docFolder);
  });

  const actividadesCompletadas = ganttActivities.filter(a => a.status === "Completada").length;
  const avanceActividades = ganttActivities.length > 0
    ? Math.round((actividadesCompletadas / ganttActivities.length) * 100)
    : 0;
  const entregablesAprobados = projDocs.filter(d => d.status === "Aprobado").length;
  const avanceEntregables = projDocs.length > 0
    ? Math.round((entregablesAprobados / projDocs.length) * 100)
    : 0;
  const anioProyecto = Number(project.startIso.slice(0, 4)) || new Date().getFullYear();
  // Cortes semanales (cierre en domingo): día, mes y año corto.
  const etiquetaCurva = (fecha: string) => {
    const [anio, mes, dia] = fecha.split("-");
    return `${Number(dia)} ${(GANTT_MONTHS[Number(mes) - 1] ?? mes).slice(0, 3).toLowerCase()} ${(anio ?? "").slice(2)}`;
  };
  const puntosCurva = curvaS?.puntos ?? [];
  const resumenCurva = curvaS?.resumen;
  const presupuestoCurva = Number(project.budget) || 0;
  const valorProgramadoHoy = resumenCurva?.valorProgramadoHoy
    ?? Math.round(presupuestoCurva * (Number(resumenCurva?.avanceProgramadoHoy) || 0) / 100);
  const valorEjecutadoHoy = resumenCurva?.valorEjecutadoHoy
    ?? Math.round(presupuestoCurva * (Number(project.budgetExecuted) || 0) / 100);
  const diferenciaNeutral = resumenCurva?.diferenciaNeutral
    ?? Math.max(1, Math.round(presupuestoCurva * 0.01));
  // Colorimetría de riesgo: negativo rojo, positivo verde, dentro del umbral (±1 % del contrato) amarillo-naranja.
  const colorRiesgo = (valor: number) =>
    Math.abs(valor) <= diferenciaNeutral ? "#F59E0B" : valor > 0 ? "#16A34A" : "#DC2626";
  const claseRiesgo = (valor: number) =>
    Math.abs(valor) <= diferenciaNeutral
      ? "border-amber-200 bg-amber-50 text-amber-700"
      : valor > 0 ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-700";
  const ejecutadoItemsHoy = resumenCurva?.valorEjecutadoItemsHoy ?? valorEjecutadoHoy;
  const realHoy = resumenCurva?.valorRealHoy ?? 0;
  const diferenciaEjecutadoRealHoy = resumenCurva?.diferenciaEjecutadoRealHoy ?? ejecutadoItemsHoy - realHoy;
  const diferenciaProgramadoHoy = ejecutadoItemsHoy - valorProgramadoHoy;
  const etiquetaEjecutado = resumenCurva?.fuenteEjecutado === "Ítems" ? "Ejecutado · según ítems" : "Ejecutado · actas parciales";
  const diferenciasSemanales = puntosCurva
    .filter((punto) => punto.diferenciaEjecutadoReal !== null && punto.diferenciaEjecutadoReal !== undefined)
    .map((punto) => ({ fecha: punto.fecha, diferencia: punto.diferenciaEjecutadoReal as number }));

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <button onClick={onBack} className="mt-1.5 p-1.5 rounded-lg hover:bg-gray-200 text-gray-500 transition-colors">
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <Crumb items={[{ label: "Área proyectos", onClick: onBack }, { label: project.id }, { label: "Detalle" }]} />
            </div>
            {project.tieneLogo && (
              <div className="flex flex-shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 shadow-sm" title="Logo del proyecto">
                <img src={api.logoProyectoUrl(project.id, String(Date.now()).slice(0, 7))} alt={`Logo de ${project.name}`} className="h-8 max-w-[140px] w-auto object-contain sm:h-9" />
              </div>
            )}
            <div
              className="flex flex-shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 shadow-sm"
              title="SE Ingeniería S.A.S."
            >
              <img
                src={logoSei}
                alt="SE Ingeniería S.A.S."
                className="h-8 w-auto sm:h-9"
              />
            </div>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mt-2">
            <div>
              <div className="flex items-center gap-3 flex-wrap">
                <span className="font-mono text-sm font-black text-orange-700">{project.id}</span>
                <StatusBadge status={project.status} />
                <span className={`border px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.08em] ${
                  project.tipoContrato === "Obra"
                    ? "border-[#F39200]/40 bg-[#F39200]/10 text-[#9A3412]"
                    : "border-slate-300 bg-slate-100 text-slate-600"
                }`}>
                  {project.line || project.tipoContrato}
                </span>
              </div>
              <h1 className="text-lg font-bold text-gray-900 mt-1 leading-tight">{project.name}</h1>
            </div>
            {!externo && (
            <div className="flex gap-2 flex-shrink-0">
              <button onClick={() => setTab("informes")} className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#F39200] text-[#1B1B1B] rounded-lg hover:bg-[#FFAA2B] transition-colors">
                <FileText className="w-3.5 h-3.5" /> Informes
              </button>
              <button onClick={onEdit} className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-gray-200 text-gray-700 rounded-lg hover:bg-gray-50 transition-colors bg-white">
                <Edit2 className="w-3.5 h-3.5" /> Editar
              </button>
            </div>
            )}
          </div>
        </div>
      </div>

      <div className="bg-white rounded-lg border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="scrollbar-hide overflow-x-auto border-b border-slate-200/80">
          <div className="flex min-w-max">
            {PROJ_TABS.filter(t => !externo || TABS_EXTERNO.includes(t.id)).map(t => (
              <button key={t.id} onClick={() => setTab(t.id)}
                className={`whitespace-nowrap border-b-2 px-4 py-3 font-mono text-[11px] font-medium uppercase tracking-[0.12em] transition-colors ${tab === t.id ? "border-[#F39200] text-[#1B1B1B]" : "border-transparent text-slate-400 hover:border-slate-300 hover:text-slate-700"}`}>
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-5">

          {/* ── RESUMEN ── */}
          {tab === "resumen" && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  // El avance técnico y la ejecución presupuestal se consultan en la pestaña Seguimiento.
                  { label: "Valor total", value: fmt(project.budget), color: "", bg: "bg-emerald-50", tc: "text-emerald-800" },
                  { label: "Asignación", value: project.fechaAsignacion || "—", color: "", bg: "bg-gray-50", tc: "text-gray-800" },
                  { label: "Inicio", value: project.startDate, color: "", bg: "bg-gray-50", tc: "text-gray-800" },
                  { label: "Finalización", value: project.endDate, color: "", bg: "bg-gray-50", tc: "text-gray-800" },
                ].map(k => (
                  <div key={k.label} className="relative overflow-hidden rounded-lg border border-slate-200/80 bg-white p-3">
                    <span className="absolute left-0 top-0 h-5 w-[3px] bg-[#F39200]" />
                    <p className="sei-label text-slate-400">{k.label}</p>
                    <p className={`sei-figure mt-1 text-xl font-semibold ${k.tc}`}>{k.value}</p>
                    {k.color && <div className="mt-2"><Bar2 value={parseInt(k.value)} color={k.color} h="h-1.5" /></div>}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <h3 className="mb-3 border-b border-slate-200 pb-2 text-[13px] font-semibold text-[#1B1B1B]">Información del proyecto</h3>
                  <div className="space-y-0 rounded-lg border border-slate-200/80 overflow-hidden divide-y divide-gray-50">
                    {([
                      { label: "N.º de contrato", value: project.numeroContrato || "—", fila: "bg-indigo-50/60", valor: "font-mono text-indigo-700 font-bold" },
                      { label: "Entidad contratante", value: project.entidadContratante || "—" },
                      { label: "Entidad contratista", value: project.entidadContratista || "—" },
                      { label: "Correo de contacto", value: project.correoContacto || "—" },
                      { label: "Celular de contacto", value: project.celularContacto || "—" },
                      { label: "Tipo de contrato", value: project.line || project.tipoContrato, fila: "bg-sky-50/60", valor: "text-sky-700 font-bold" },
                      { label: "Líder del proyecto", value: project.liderNombre || "Sin asignar" },
                      { label: "Área responsable", value: project.dependency || "—" },
                      { label: "Creado por", value: project.creadoPor || "Sin registro" },
                      { label: "Fecha de creación", value: project.creadoEn },
                    ] as Array<{ label: string; value: string; fila?: string; valor?: string }>).map(r => (
                      <div key={r.label} className={`flex gap-3 px-4 py-2.5 ${r.fila ?? ""}`}>
                        <span className="sei-label w-32 flex-shrink-0 text-slate-400">{r.label}</span>
                        <span className={`text-sm text-gray-900 ${r.valor ?? ""}`}>{r.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <h3 className="mb-3 border-b border-slate-200 pb-2 text-[13px] font-semibold text-[#1B1B1B]">Objetivo general</h3>
                  <p className="text-sm text-gray-600 leading-relaxed p-4 bg-gray-50 rounded-lg border border-slate-200/80">{project.objective}</p>
                </div>
              </div>
            </div>
          )}

          {/* ── SEGUIMIENTO ── */}
          {tab === "seguimiento" && (
            <div className="space-y-5">
              <h2 className="text-sm font-bold text-gray-800">Seguimiento del proyecto</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {[
                  { label: "Avance técnico", value: `${project.progress}%`, color: "text-orange-700", bar: project.progress, barColor: "bg-orange-500", hint: curvaS ? `Programado ${curvaS.resumen.avanceProgramadoHoy}%` : `${project.progress}% acumulado` },
                  { label: "Avance presupuestal", value: `${project.budgetExecuted}%`, color: "text-emerald-700", bar: project.budgetExecuted, barColor: "bg-emerald-500", hint: curvaS ? `Programado ${curvaS.resumen.ejecucionProgramadaHoy}%` : `${project.budgetExecuted}% acumulado` },
                  { label: "Actividades", value: `${actividadesCompletadas} / ${ganttActivities.length}`, color: "text-orange-700", bar: avanceActividades, barColor: "bg-amber-500", hint: `${avanceActividades}% completado` },
                  { label: "Entregables", value: String(projDocs.length), color: "text-gray-700", bar: avanceEntregables, barColor: "bg-sky-500", hint: `${entregablesAprobados} aprobado(s)` },
                ].map(k => (
                  <div key={k.label} className="relative overflow-hidden rounded-lg border border-slate-200/80 bg-white p-3">
                    <span className="absolute left-0 top-0 h-5 w-[3px] bg-[#F39200]" />
                    <p className="sei-label text-slate-400">{k.label}</p>
                    <p className={`sei-figure mt-0.5 text-2xl font-semibold ${k.color}`}>{k.value}</p>
                    <div className="mt-2"><Bar2 value={k.bar} color={k.barColor} h="h-1.5" /></div>
                    <p className="mt-1 text-[10px] text-slate-400">{k.hint}</p>
                  </div>
                ))}
              </div>

              {curvaS && (
                <div className="rounded-lg border border-slate-200/80 p-4">
                  <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="sei-label text-slate-500">Curva S de presupuesto · valores COP</h3>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        Cortes semanales con cierre el domingo. Programado {curvaS.fuenteProgramacion === "Gantt"
                          ? "ponderado por la duración de las actividades del Gantt"
                          : "lineal entre las fechas del contrato"}
                        {" · "}{resumenCurva?.fuenteEjecutado === "Ítems"
                          ? "ejecutado con las cantidades registradas por ítem"
                          : "ejecutado con las actas parciales (registra cantidades por ítem en Presupuesto para precisarlo)"}
                        {" · "}real con los egresos de la contabilidad de obra.
                      </p>
                    </div>
                    <span className={`border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] ${
                      curvaS.resumen.diasEquivalentes >= 0
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : "border-red-200 bg-red-50 text-red-700"
                    }`}>
                      {curvaS.resumen.diasEquivalentes >= 0 ? "Adelantado" : "Atrasado"} {Math.abs(curvaS.resumen.diasEquivalentes)} días
                    </span>
                  </div>

                  <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-5">
                    {[
                      { etiqueta: "Programado a hoy", valor: fmt(valorProgramadoHoy), clase: "border-slate-200 bg-slate-50 text-slate-800" },
                      { etiqueta: etiquetaEjecutado, valor: fmt(ejecutadoItemsHoy), clase: "border-sky-200 bg-sky-50 text-sky-800" },
                      { etiqueta: "Real · costo de obra", valor: fmt(realHoy), clase: "border-violet-200 bg-violet-50 text-violet-800" },
                      { etiqueta: "Ejecutado − real", valor: fmt(diferenciaEjecutadoRealHoy), clase: claseRiesgo(diferenciaEjecutadoRealHoy) },
                      { etiqueta: "Ejecutado − programado", valor: fmt(diferenciaProgramadoHoy), clase: claseRiesgo(diferenciaProgramadoHoy) },
                    ].map((k) => (
                      <div key={k.etiqueta} className={`rounded-lg border px-3 py-2 ${k.clase}`}>
                        <p className="text-[10px] font-semibold uppercase tracking-wide opacity-80">{k.etiqueta}</p>
                        <p className="sei-figure mt-0.5 text-base font-bold tabular-nums">{k.valor}</p>
                      </div>
                    ))}
                  </div>

                  <ResponsiveContainer width="100%" height={280}>
                    <LineChart data={puntosCurva} margin={{ top: 6, right: 16, left: 8, bottom: 0 }}>
                      <CartesianGrid key="grid" strokeDasharray="3 3" stroke={gridChart} />
                      <XAxis key="xaxis" dataKey="fecha" tick={{ fontSize: 10, fill: ejeChart }} tickFormatter={etiquetaCurva} interval="preserveStartEnd" minTickGap={24} />
                      <YAxis key="yaxis" tick={{ fontSize: 10, fill: ejeChart }} tickFormatter={(v: number) => fmt(v)} width={96} />
                      <Tooltip key="tooltip" labelFormatter={(f: string) => `Corte ${etiquetaCurva(f)}`} formatter={(v: number, nombre: string) => [v == null ? "—" : fmt(v), nombre]} contentStyle={estiloTooltipCompacto} />
                      <Legend key="legend" iconType="plainline" wrapperStyle={{ fontSize: 11 }} />
                      <Line key="programado" type="monotone" dataKey="valorProgramado" name="Programado" stroke={chartColor(0)} strokeDasharray="6 4" strokeWidth={2} dot={false} />
                      <Line key="ejecutado" type="monotone" dataKey="valorEjecutadoItems" name={etiquetaEjecutado} stroke="#0284C7" strokeWidth={2.5} dot={puntosCurva.length <= 20 ? { r: 2.5 } : false} connectNulls={false} />
                      <Line key="real" type="monotone" dataKey="valorReal" name="Real · costo de obra" stroke="#7C3AED" strokeWidth={2.5} dot={puntosCurva.length <= 20 ? { r: 2.5 } : false} connectNulls={false} />
                    </LineChart>
                  </ResponsiveContainer>

                  {diferenciasSemanales.length > 0 && (
                    <div className="mt-4">
                      <p className="mb-1 text-xs font-semibold text-gray-700">
                        Diferencia semanal acumulada · ejecutado − real
                        <span className="ml-2 font-normal text-slate-400">
                          Verde: ejecutado por encima del costo · Rojo: costo por encima de lo ejecutado · Amarillo: dentro de ±{fmt(diferenciaNeutral)}
                        </span>
                      </p>
                      <ResponsiveContainer width="100%" height={170}>
                        <BarChart data={diferenciasSemanales} margin={{ top: 6, right: 16, left: 8, bottom: 0 }}>
                          <CartesianGrid key="grid" strokeDasharray="3 3" stroke={gridChart} vertical={false} />
                          <XAxis key="xaxis" dataKey="fecha" tick={{ fontSize: 10, fill: ejeChart }} tickFormatter={etiquetaCurva} interval="preserveStartEnd" minTickGap={24} />
                          <YAxis key="yaxis" tick={{ fontSize: 10, fill: ejeChart }} tickFormatter={(v: number) => fmt(v)} width={96} />
                          <Tooltip key="tooltip" labelFormatter={(f: string) => `Corte ${etiquetaCurva(f)}`} formatter={(v: number) => [fmt(v), "Ejecutado − real"]} contentStyle={estiloTooltipCompacto} />
                          <ReferenceLine key="cero" y={0} stroke={ejeChart} />
                          <Bar key="diferencia" dataKey="diferencia" radius={[3, 3, 0, 0]}>
                            {diferenciasSemanales.map((punto) => <Cell key={punto.fecha} fill={colorRiesgo(punto.diferencia)} />)}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              )}

              <div className="rounded-lg border border-slate-200/80 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-gray-800">
                    {project.progressSource === "Manual" ? "Actualizar avance técnico" : "Avance técnico"}
                  </h3>
                  <span className="border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-slate-500">
                    {project.progressSource === "EDT"
                      ? "Automático desde EDT"
                      : project.progressSource === "Gantt"
                        ? "Automático desde Gantt"
                        : "Manual"}
                  </span>
                </div>
                {project.progressSource === "Manual" ? (
                  <>
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-semibold text-gray-700">Porcentaje de avance</span>
                        <span className="text-lg font-black text-orange-700">{seguimientoAvance}%</span>
                      </div>
                      <input type="range" min={0} max={100} value={seguimientoAvance} onChange={e => setSeguimientoAvance(+e.target.value)}
                        className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-orange-600" />
                      <div className="mt-2"><Bar2 value={seguimientoAvance} color="bg-orange-500" h="h-2" /></div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <button onClick={() => void guardarAvance()} disabled={guardandoAvance || seguimientoAvance === project.progress}
                        className="flex items-center gap-1.5 px-4 py-2 text-sm font-semibold bg-[#C2410C] text-white rounded-lg hover:bg-[#9A3412] transition-colors disabled:cursor-not-allowed disabled:opacity-50">
                        <Sliders className="w-3.5 h-3.5" />{guardandoAvance ? "Guardando…" : "Actualizar avance"}
                      </button>
                      <span className="text-xs text-gray-400">Se guarda en el proyecto y alimenta el dashboard.</span>
                    </div>
                  </>
                ) : (
                  <div>
                    <div className="flex items-end justify-between gap-4">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-gray-700">Porcentaje de avance</p>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          {project.progressSource === "EDT" ? "Calculado desde el EDT" : "Calculado desde el cronograma Gantt"}
                          {" · "}se actualiza al cambiar el estado de las actividades.
                        </p>
                      </div>
                      <span className="sei-figure flex-shrink-0 text-3xl font-semibold text-orange-700">{project.progress}%</span>
                    </div>
                    <div className="mt-3"><Bar2 value={project.progress} color="bg-orange-500" h="h-2.5" /></div>
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-slate-200/80 overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between bg-gray-50/40">
                  <h3 className="text-sm font-bold text-gray-800">Actividades del cronograma</h3>
                  <button onClick={() => setTab("gantt")} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-orange-700 border border-orange-200 rounded-lg hover:bg-orange-50 transition-colors">
                    Gestionar en Gantt
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-sm">
                    <thead>
                      <tr className="bg-gray-50/60 border-b border-gray-100">
                        {["Actividad", "Responsable", "Inicio", "Fin", "Avance", "Estado"].map(h => (
                          <th key={h} className="text-left px-4 py-2.5 sei-label text-slate-500">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {ganttActivities.length === 0 && (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-xs text-gray-400">
                            Sin actividades en el cronograma. Agrégalas desde la pestaña Gantt.
                          </td>
                        </tr>
                      )}
                      {ganttActivities.map(a => (
                        <tr key={a.id} className="hover:bg-gray-50/50">
                          <td className="px-4 py-2.5 font-semibold text-gray-800 text-sm">{a.name}</td>
                          <td className="px-4 py-2.5 text-xs text-gray-500">{a.responsible || "Sin asignar"}</td>
                          <td className="px-4 py-2.5 text-xs text-gray-400">{GANTT_MONTHS[a.startMonth - 1]} {anioProyecto}</td>
                          <td className="px-4 py-2.5 text-xs text-gray-400">{GANTT_MONTHS[a.endMonth - 1]} {anioProyecto}</td>
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-2 min-w-[80px]">
                              <Bar2 value={a.progress} color="bg-orange-500" h="h-1.5" />
                              <span className="text-xs font-bold text-gray-700 flex-shrink-0">{a.progress}%</span>
                            </div>
                          </td>
                          <td className="px-4 py-2.5">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${ACT_STATUS_CFG[a.status].bg} ${ACT_STATUS_CFG[a.status].text}`}>
                              {a.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ── EDT ── */}
          {tab === "edt" && (
            <EdtTab
              proyectoId={projectId}
              onShowToast={onShowToast}
              onChanged={() => void recargarResumen()}
            />
          )}

          {/* ── GANTT ── */}
          {tab === "gantt" && (
            <GanttTab
              proyectoId={projectId}
              anio={anioProyecto}
              onChanged={() => void recargarResumen()}
              onShowToast={onShowToast}
            />
          )}

          {/* ── PRESUPUESTO ── */}
          {tab === "presupuesto" && (
            <PresupuestoTab
              proyecto={project}
              desembolsos={desembolsos}
              onRefresh={() => void recargarResumen()}
              onShowToast={onShowToast}
            />
          )}

          {/* ── INDICADORES ── */}
          {/* ── DOCUMENTOS ── */}
          {tab === "documentos" && (
            <div className="space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-sm font-bold text-gray-800">Repositorio documental</h2>
                  {estructura && (
                    <p className="text-[11px] text-gray-400">Plantilla: {estructura.nombre}</p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setDocVistaGeneral((valor) => !valor)}
                    aria-pressed={docVistaGeneral}
                    className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      docVistaGeneral
                        ? "border-[#C2410C] bg-orange-50 text-[#C2410C]"
                        : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                  >
                    <FolderKanban className="w-3.5 h-3.5" /> {docVistaGeneral ? "Ver documentos" : "Vista general"}
                  </button>
                  <button
                    onClick={() => { window.location.href = api.documentosZipUrl(projectId); }}
                    className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 transition-colors hover:bg-gray-50"
                  >
                    <Archive className="w-3.5 h-3.5" /> Descargar ZIP
                  </button>
                  {!externo && (<>
                  <button
                    onClick={() => {
                      setZipArchivo(null);
                      setZipError(null);
                      setZipResumen(null);
                      setMostrarZip(true);
                    }}
                    className="flex items-center gap-1.5 rounded-lg border border-orange-200 bg-orange-50/50 px-3 py-1.5 text-xs font-semibold text-orange-700 transition-colors hover:bg-orange-50"
                  >
                    <FileUp className="w-3.5 h-3.5" /> Actualizar desde ZIP
                  </button>
                  <button
                    onClick={() => setMostrarChecklist(true)}
                    className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 transition-colors hover:bg-gray-50"
                  >
                    <ListChecks className="w-3.5 h-3.5" /> Checklist documental
                  </button>
                  </>)}
                  {(!externo || project.miAcceso === "edicion") && (
                  <button
                    onClick={() => setMostrarSubida(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#C2410C] text-white rounded-lg hover:bg-[#9A3412] transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" /> Cargar documento
                  </button>
                  )}
                </div>
              </div>
              {estructura && (
                <div className="flex flex-col gap-2 rounded-xl border border-orange-100 bg-orange-50/30 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-gray-800">Checklist documental</h3>
                    <p className="mt-0.5 text-[11px] text-gray-500">
                      {carpetasConDocumentos} de {carpetas.length} carpetas con documentos · {projDocs.length} documento(s) cargado(s).
                      Se actualiza con las actividades completadas del EDT.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMostrarChecklist(true)}
                    className="flex flex-shrink-0 items-center gap-1.5 rounded-lg bg-[#C2410C] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#9A3412]"
                  >
                    <ListChecks className="h-3.5 w-3.5" /> Abrir checklist ({carpetasConDocumentos}/{carpetas.length})
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                {docCategories.map(cat => (
                  <button key={cat} onClick={() => setDocCat(cat)}
                    className={`px-3 py-1 text-xs font-semibold rounded-lg border transition-colors ${docCat === cat ? "bg-[#C2410C] text-white border-[#C2410C]" : "bg-white text-gray-600 border-gray-200 hover:bg-gray-100"}`}>
                    {cat}
                  </button>
                ))}
                {!docVistaGeneral && (carpetas.length > 0 || docsSinCarpeta > 0) && (
                  <select
                    value={docFolder}
                    onChange={(e) => setDocFolder(e.target.value)}
                    aria-label="Filtrar documentos por carpeta"
                    className="ml-auto rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-semibold text-gray-600 focus:border-[#F39200] focus:outline-none"
                  >
                    <option value="Todas">Todas las carpetas</option>
                    {carpetas.map((carpeta) => (
                      <option key={carpeta} value={carpeta} title={carpeta}>{nombreCarpeta(carpeta)}</option>
                    ))}
                    {docsSinCarpeta > 0 && (
                      <option value={DOC_SIN_CARPETA}>Sin carpeta ({docsSinCarpeta})</option>
                    )}
                  </select>
                )}
              </div>
              {docVistaGeneral ? (
                <VistaGeneralCarpetas
                  carpetas={carpetas}
                  documentos={docsPorTipo}
                  onVerCarpeta={(ruta) => {
                    setDocFolder(ruta);
                    setDocVistaGeneral(false);
                  }}
                  mensajeVacio={
                    docCat === "Todos"
                      ? "Este proyecto aún no tiene documentos. Carga el primero o actualiza desde un ZIP."
                      : "No hay documentos de este tipo."
                  }
                />
              ) : (
              <div className="rounded-lg border border-slate-200/80 overflow-hidden">
                <div className="overflow-x-auto">
                <table className="w-full min-w-[1000px] text-sm">
                  <thead>
                    <tr className="bg-gray-50/60 border-b border-gray-100">
                      {["Nombre", "N.º documento", "Tipo", "Versión", "Fecha documento", "Fecha subida", "Usuario", "Estado", "Acciones"].map(h => (
                        <th key={h} className="text-left px-4 py-2.5 sei-label text-slate-500">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {filteredDocs.length === 0 && (
                      <tr>
                        <td colSpan={9} className="px-4 py-8 text-center text-xs text-gray-400">
                          {projDocs.length === 0
                            ? "Este proyecto aún no tiene documentos. Carga el primero o actualiza desde un ZIP."
                            : "No hay documentos que coincidan con el tipo y la carpeta seleccionados."}
                        </td>
                      </tr>
                    )}
                    {filteredDocs.map(doc => (
                      <tr key={doc.id} className="hover:bg-gray-50/50">
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <FileText className="w-3.5 h-3.5 text-gray-300 flex-shrink-0" />
                            <span className="text-sm font-semibold text-gray-800">{doc.name}</span>
                          </div>
                          {doc.folder && (
                            <p className="mt-0.5 pl-[22px] text-[10px] text-gray-400" title={doc.folder}>
                              {nombreCarpeta(doc.folder)}
                            </p>
                          )}
                          {doc.edtActividadId && (
                            <button
                              type="button"
                              onClick={() => setTab("edt")}
                              className="ml-[22px] mt-1 inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-sky-700 transition hover:bg-sky-100"
                            >
                              Vinculado al EDT
                            </button>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-gray-500">{doc.documentNumber ?? "—"}</td>
                        <td className="px-4 py-2.5 text-xs text-gray-500">{doc.type}</td>
                        <td className="px-4 py-2.5 font-mono text-xs text-gray-400">{doc.version}</td>
                        <td className="px-4 py-2.5 text-xs text-gray-500">{doc.documentDate}</td>
                        <td className="px-4 py-2.5 text-xs text-gray-500">{doc.date}</td>
                        <td className="px-4 py-2.5 text-xs text-gray-500">{doc.user}</td>
                        <td className="px-4 py-2.5">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${doc.status === "Aprobado" ? "bg-green-50 text-green-700" : doc.status === "En revisión" ? "bg-amber-50 text-amber-700" : "bg-gray-100 text-gray-600"}`}>
                            {doc.status}
                          </span>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              disabled={!doc.fileName}
                              onClick={() => window.open(api.documentoArchivoUrl(doc.id), "_blank", "noopener,noreferrer")}
                              title="Ver"
                              className="p-1 text-gray-300 hover:text-orange-600 hover:bg-orange-50 rounded transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={!doc.fileName}
                              onClick={() => { window.location.href = api.documentoArchivoUrl(doc.id, true); }}
                              title="Descargar"
                              className="p-1 text-gray-300 hover:text-orange-600 hover:bg-orange-50 rounded transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            {!externo && <button type="button" onClick={() => setDocEditando(doc)} className="p-1 text-gray-300 hover:text-amber-600 hover:bg-amber-50 rounded transition-colors" title="Nueva versión"><Clock className="w-3.5 h-3.5" /></button>}
                            {(esAdministrativo(usuario?.rol) || doc.user.trim().toLowerCase() === (usuario?.nombre ?? "").trim().toLowerCase()) && (
                              <button
                                type="button"
                                title="Eliminar (por ejemplo, si se subió el archivo equivocado)"
                                onClick={async () => {
                                  if (!window.confirm(`¿Eliminar el documento “${doc.name}”? No se puede deshacer.`)) return;
                                  try {
                                    await api.eliminarDocumento(doc.id);
                                    await recargarDocs();
                                  } catch (e) {
                                    window.alert(e instanceof Error ? e.message : "No se pudo eliminar el documento.");
                                  }
                                }}
                                className="p-1 text-gray-300 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </div>
              )}
            </div>
          )}

          {/* ── ANTECEDENTES ── */}
          {tab === "antecedentes" && (
            <div className="space-y-3">
              <h2 className="text-sm font-bold text-gray-800">Antecedentes asociados</h2>
              <p className="rounded-lg border border-dashed border-slate-300 px-4 py-8 text-center text-xs text-gray-400">
                Este proyecto no tiene antecedentes asociados. Los antecedentes se relacionan desde el
                módulo Antecedentes y no duplican los documentos.
              </p>
            </div>
          )}

          {/* ── INFORMES ── */}
          {tab === "informes" && <InformesView proyectoId={projectId} />}

          {/* ── AUDITORÍA ── */}
          {tab === "auditoria" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-gray-800">Auditoría del proyecto</h2>
                <button className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-gray-200 text-gray-600 rounded-lg hover:bg-gray-50 transition-colors">
                  <Download className="w-3.5 h-3.5" />Exportar
                </button>
              </div>
              <div className="space-y-2">
                {auditoria.map((entry, i) => (
                  <div key={i} className="rounded-lg border border-slate-200/80 p-4 hover:border-gray-200 transition-colors">
                    <div className="flex items-start gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-3 flex-wrap">
                          <span className="font-mono text-xs font-semibold text-gray-500">{entry.date}</span>
                          <span className="text-xs font-bold text-gray-800">{entry.user}</span>
                          <span className={`px-2 py-0.5 text-xs font-bold rounded-full ${entry.action === "Creación" ? "bg-green-50 text-green-700" : entry.action === "Carga documento" ? "bg-orange-50 text-orange-700" : "bg-amber-50 text-amber-700"}`}>
                            {entry.action}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 mt-1.5 text-xs">
                          <span className="text-gray-400">Entidad:</span>
                          <span className="font-semibold text-gray-700">{entry.entity}</span>
                          <span className="text-gray-300">·</span>
                          <span className="font-mono font-bold text-orange-700">{entry.record}</span>
                        </div>
                        {entry.prevValue !== "—" && (
                          <div className="flex items-center gap-2 mt-1.5 text-xs flex-wrap">
                            <span className="text-red-400 line-through">{entry.prevValue}</span>
                            <ChevronRight className="w-3 h-3 text-gray-400" />
                            <span className="text-green-700 font-semibold">{entry.newValue}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>
      </div>

      <SubirDocumentoModal
        abierto={mostrarSubida}
        proyectoId={projectId}
        onCerrar={() => setMostrarSubida(false)}
        onSubido={() => void recargarDocs()}
      />

      <ChecklistDocumentalModal
        abierto={mostrarChecklist}
        proyectoId={projectId}
        onCerrar={() => setMostrarChecklist(false)}
        onActualizado={() => void recargarDocs()}
        onShowToast={onShowToast}
      />

      <ActualizarDocumentoModal
        abierto={Boolean(docEditando)}
        documento={docEditando}
        onCerrar={() => setDocEditando(null)}
        onActualizado={() => void recargarDocs()}
      />

      {mostrarZip && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4">
          <div className="w-full max-w-lg rounded-t-2xl bg-white shadow-xl sm:rounded-lg">
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
              <h2 className="text-sm font-bold text-gray-900">Actualizar documentos desde ZIP</h2>
              <button
                type="button"
                onClick={() => setMostrarZip(false)}
                aria-label="Cerrar"
                className="rounded-md p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 px-5 py-4">
              <p className="rounded-lg border border-orange-100 bg-orange-50/60 px-3 py-2.5 text-xs leading-relaxed text-orange-900">
                Se reemplaza el contenido de los documentos cuyo nombre de archivo coincide con el
                ZIP y se conservan los demás. Los archivos nuevos se agregan al proyecto{" "}
                <strong className="font-mono">{projectId}</strong>. Puedes usar el ZIP descargado
                desde aquí como plantilla.
              </p>

              <div className="space-y-1.5">
                <label htmlFor="zip-proyecto" className="text-xs font-semibold text-slate-700">
                  Archivo ZIP
                </label>
                <input
                  id="zip-proyecto"
                  type="file"
                  accept=".zip,application/zip"
                  disabled={zipEnviando}
                  onChange={(e) => {
                    setZipArchivo(e.target.files?.[0] ?? null);
                    setZipError(null);
                    setZipResumen(null);
                  }}
                  className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-orange-50 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-[#C2410C] hover:file:bg-orange-100"
                />
                <p className="text-[11px] text-slate-400">
                  Máximo 100 MB · hasta 200 archivos · PDF, Word, Excel, PowerPoint, imágenes o TXT de
                  hasta 20 MB cada uno
                </p>
              </div>

              {zipError && (
                <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {zipError}
                </p>
              )}

              {zipResumen && (
                <div className="rounded-lg border border-green-200 bg-green-50 px-3 py-2.5 text-xs text-green-800">
                  <p className="font-semibold">
                    Paquete aplicado: {zipResumen.actualizados} reemplazado(s) ·{" "}
                    {zipResumen.creados} nuevo(s)
                    {zipResumen.sinCambios > 0 ? ` · ${zipResumen.sinCambios} sin cambios` : ""}
                    {zipResumen.omitidos > 0 ? ` · ${zipResumen.omitidos} omitido(s)` : ""}.
                  </p>
                  {zipResumen.advertencias.length > 0 && (
                    <ul className="mt-2 list-disc space-y-0.5 pl-4 text-[11px] text-green-700">
                      {zipResumen.advertencias.map((item) => (
                        <li key={item.archivo}>
                          <span className="font-mono">{item.archivo}</span>: {item.motivo}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setMostrarZip(false)}
                  className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-600 transition-colors hover:bg-gray-50"
                >
                  {zipResumen ? "Cerrar" : "Cancelar"}
                </button>
                <button
                  type="button"
                  onClick={() => void importarZip()}
                  disabled={zipEnviando || !zipArchivo}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#C2410C] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#9A3412] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <FileUp className="h-4 w-4" />
                  {zipEnviando ? "Actualizando…" : "Actualizar documentos"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
