import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertTriangle, CheckCircle2, Edit2, Gauge, Plus, Target, Trash2, X, XCircle } from "lucide-react";
import {
  api,
  ApiError,
  mapIndicador,
  mapProyecto,
  type DatosIndicadorApi,
  type EdtFaseApi,
} from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import { SectionHero } from "../../components/SectionHero";
import { CargandoModule, ErrorModule } from "../../components/DataState";
import { Bar2, IndBadge } from "../../components/shared";
import { IND_CFG } from "../../constants";
import type { Indicator, IndicatorStatus, Project } from "../../types";

const ESTADOS = Object.keys(IND_CFG) as IndicatorStatus[];
const inputCls =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#F39200] focus:outline-none focus:ring-4 focus:ring-[#F39200]/15 disabled:bg-slate-50 disabled:text-slate-500";
const labelCls = "mb-1.5 block sei-label text-slate-500";

const hoyIso = () => new Date().toISOString().slice(0, 10);

type Formulario = DatosIndicadorApi & { proyectoId: string };

const VACIO: Formulario = {
  proyectoId: "",
  nombre: "",
  meta: "",
  avance: "",
  cumplimiento: 0,
  estado: "Pendiente",
  responsable: "",
  fecha: hoyIso(),
  origen: "Manual",
  edtFaseId: null,
  actividadesIds: [],
};

export function IndicadoresView({
  onSelectProject,
  onShowToast,
}: {
  onSelectProject: (id: string, tab?: string) => void;
  onShowToast: (mensaje: string) => void;
}) {
  const { usuario } = useAuth();
  const [indicadores, setIndicadores] = useState<Indicator[]>([]);
  const [proyectos, setProyectos] = useState<Project[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filtroProyecto, setFiltroProyecto] = useState("");
  const [filtroEstado, setFiltroEstado] = useState("");
  const [editando, setEditando] = useState<Indicator | "nuevo" | null>(null);
  const [eliminando, setEliminando] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const [ind, proy] = await Promise.all([api.indicadores(), api.proyectos()]);
      setIndicadores(ind.indicadores.map(mapIndicador));
      setProyectos(proy.proyectos.map(mapProyecto));
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar los indicadores.");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const visibles = useMemo(
    () =>
      indicadores.filter(
        (i) => (!filtroProyecto || i.projectId === filtroProyecto) && (!filtroEstado || i.status === filtroEstado),
      ),
    [indicadores, filtroProyecto, filtroEstado],
  );
  const conteo = (estado: IndicatorStatus) => indicadores.filter((i) => i.status === estado).length;
  const nombreProyecto = (id: string) => proyectos.find((p) => p.id === id)?.name || id;

  const eliminar = async (indicador: Indicator) => {
    if (!window.confirm(`¿Eliminar el indicador “${indicador.name}”? Esta acción no se puede deshacer.`)) return;
    setEliminando(indicador.id);
    try {
      await api.eliminarIndicador(indicador.id);
      setIndicadores((lista) => lista.filter((i) => i.id !== indicador.id));
      onShowToast("Indicador eliminado.");
    } catch (e) {
      window.alert(e instanceof ApiError ? e.message : "No se pudo eliminar el indicador.");
    } finally {
      setEliminando(null);
    }
  };

  if (cargando) return <CargandoModule mensaje="Cargando indicadores…" />;
  if (error) return <ErrorModule mensaje={error} onRetry={() => void cargar()} />;

  return (
    <div className="space-y-5">
      <SectionHero
        eyebrow="Área proyectos"
        icon={Target}
        title="Indicadores"
        subtitle="Metas de cada proyecto. Los indicadores ligados al EDT calculan su cumplimiento con las actividades completadas."
        kpis={[
          { label: "Indicadores", value: indicadores.length, icon: Gauge },
          { label: "Cumplidos", value: conteo("Cumplido"), icon: CheckCircle2 },
          { label: "En riesgo", value: conteo("En riesgo"), icon: AlertTriangle },
          { label: "No cumplidos", value: conteo("No cumplido"), icon: XCircle },
        ]}
      />

      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200/80 bg-white px-4 py-3 shadow-sm">
        <div className="min-w-[220px] flex-1">
          <label htmlFor="ind-filtro-proyecto" className={labelCls}>Proyecto</label>
          <select id="ind-filtro-proyecto" value={filtroProyecto} onChange={(e) => setFiltroProyecto(e.target.value)} className={inputCls}>
            <option value="">Todos los proyectos</option>
            {proyectos.map((p) => <option key={p.id} value={p.id}>{p.id} – {p.name}</option>)}
          </select>
        </div>
        <div className="min-w-[180px]">
          <label htmlFor="ind-filtro-estado" className={labelCls}>Estado</label>
          <select id="ind-filtro-estado" value={filtroEstado} onChange={(e) => setFiltroEstado(e.target.value)} className={inputCls}>
            <option value="">Todos los estados</option>
            {ESTADOS.map((e) => <option key={e}>{e}</option>)}
          </select>
        </div>
        <button
          type="button"
          onClick={() => setEditando("nuevo")}
          disabled={!usuario || proyectos.length === 0}
          className="inline-flex items-center gap-2 rounded-lg bg-[#F39200] px-4 py-2 text-sm font-bold text-[#1B1B1B] hover:bg-[#FFAA2B] disabled:opacity-60"
        >
          <Plus className="h-4 w-4" /> Nuevo indicador
        </button>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200/80 bg-white shadow-sm">
        {visibles.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-slate-400">
            {indicadores.length === 0 ? "Aún no hay indicadores registrados." : "Ningún indicador coincide con los filtros."}
          </p>
        ) : (
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-slate-50 text-left">
              <tr>
                {["Proyecto", "Indicador", "Meta", "Cumplimiento", "Estado", "Responsable", "Fecha", "Origen", ""].map((h) => (
                  <th key={h} className="px-3 py-2.5 sei-label text-slate-500">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibles.map((i) => (
                <tr key={i.id} className="align-top hover:bg-slate-50/60">
                  <td className="px-3 py-2.5">
                    <button type="button" onClick={() => onSelectProject(i.projectId)} className="font-mono text-xs font-semibold text-[#C2410C] hover:underline" title={`Abrir ${i.projectId}`}>
                      {i.projectId}
                    </button>
                    <p className="text-[11px] text-slate-400">{nombreProyecto(i.projectId)}</p>
                  </td>
                  <td className="px-3 py-2.5 font-semibold text-slate-800">
                    {i.name}
                    {i.advance && i.advance !== "Sin reportar" && <p className="text-xs font-normal text-slate-500">{i.advance}</p>}
                  </td>
                  <td className="px-3 py-2.5 text-slate-600">{i.goal}</td>
                  <td className="w-40 px-3 py-2.5">
                    <div className="mb-1 text-xs font-semibold tabular-nums text-slate-700">{i.compliance}%</div>
                    <Bar2 value={i.compliance} color={IND_CFG[i.status].bar} />
                  </td>
                  <td className="px-3 py-2.5"><IndBadge status={i.status} /></td>
                  <td className="px-3 py-2.5 text-slate-600">{i.responsible}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">{i.date}</td>
                  <td className="px-3 py-2.5 text-xs text-slate-500">{i.origen === "EDT" ? `EDT · ${i.edtFaseNombre ?? "fase"}` : "Manual"}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right">
                    <button type="button" onClick={() => setEditando(i)} title={`Editar ${i.name}`} aria-label={`Editar ${i.name}`} className="rounded p-2 text-gray-500 hover:bg-orange-50 hover:text-orange-600">
                      <Edit2 className="h-4 w-4" />
                    </button>
                    <button type="button" onClick={() => void eliminar(i)} disabled={eliminando === i.id} title={`Eliminar ${i.name}`} aria-label={`Eliminar ${i.name}`} className="rounded p-2 text-gray-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-50">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {editando && (
        <IndicadorModal
          indicador={editando === "nuevo" ? null : editando}
          proyectos={proyectos}
          proyectoInicial={filtroProyecto}
          onClose={() => setEditando(null)}
          onGuardado={(nuevo, esNuevo) => {
            const mapeado = mapIndicador(nuevo);
            setIndicadores((lista) => (esNuevo ? [...lista, mapeado] : lista.map((i) => (i.id === mapeado.id ? mapeado : i))));
            setEditando(null);
            onShowToast(esNuevo ? "Indicador creado." : "Indicador actualizado.");
          }}
        />
      )}
    </div>
  );
}

function IndicadorModal({
  indicador,
  proyectos,
  proyectoInicial,
  onClose,
  onGuardado,
}: {
  indicador: Indicator | null;
  proyectos: Project[];
  proyectoInicial: string;
  onClose: () => void;
  onGuardado: (indicador: Parameters<typeof mapIndicador>[0], esNuevo: boolean) => void;
}) {
  const [form, setForm] = useState<Formulario>(() =>
    indicador
      ? {
          proyectoId: indicador.projectId,
          nombre: indicador.name,
          meta: indicador.goal,
          avance: indicador.advance === "Sin reportar" ? "" : indicador.advance,
          cumplimiento: indicador.compliance,
          estado: indicador.status,
          responsable: indicador.responsible === "Sin asignar" ? "" : indicador.responsible,
          fecha: indicador.dateIso?.slice(0, 10) || hoyIso(),
          origen: indicador.origen,
          edtFaseId: indicador.edtFaseId,
          actividadesIds: indicador.edtActividadesIds,
        }
      : { ...VACIO, proyectoId: proyectoInicial },
  );
  const [fases, setFases] = useState<EdtFaseApi[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!form.proyectoId || form.origen !== "EDT") return;
    let activo = true;
    api.edt(form.proyectoId)
      .then((r) => { if (activo) setFases(r.fases); })
      .catch(() => { if (activo) setFases([]); });
    return () => { activo = false; };
  }, [form.proyectoId, form.origen]);

  const upd = <K extends keyof Formulario>(campo: K, valor: Formulario[K]) => {
    setForm((f) => ({ ...f, [campo]: valor }));
    setError(null);
  };

  const guardar = async (evento: FormEvent) => {
    evento.preventDefault();
    if (guardando) return;
    if (!form.proyectoId) return setError("Selecciona el proyecto.");
    if (!form.nombre.trim() || !form.meta.trim()) return setError("El nombre y la meta son obligatorios.");
    if (form.origen === "EDT" && !form.edtFaseId) return setError("Selecciona la fase del EDT que mide el indicador.");
    setGuardando(true);
    const datos: DatosIndicadorApi = {
      nombre: form.nombre.trim(),
      meta: form.meta.trim(),
      avance: form.avance.trim() || "Sin reportar",
      cumplimiento: Math.min(100, Math.max(0, Math.round(Number(form.cumplimiento) || 0))),
      estado: form.estado,
      responsable: form.responsable.trim() || "Sin asignar",
      fecha: form.fecha,
      origen: form.origen,
      edtFaseId: form.origen === "EDT" ? form.edtFaseId : null,
      actividadesIds: form.origen === "EDT" ? form.actividadesIds : [],
    };
    try {
      const { indicador: guardado } = indicador
        ? await api.actualizarIndicador(indicador.id, datos)
        : await api.crearIndicador({ ...datos, proyectoId: form.proyectoId });
      onGuardado(guardado, !indicador);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No se pudo guardar el indicador.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="indicador-titulo">
      <form onSubmit={(e) => void guardar(e)} className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white p-5 shadow-2xl sm:p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 id="indicador-titulo" className="text-lg font-bold text-gray-900">{indicador ? "Editar indicador" : "Nuevo indicador"}</h2>
          <button type="button" onClick={onClose} disabled={guardando} aria-label="Cerrar" className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100"><X className="h-4 w-4" /></button>
        </div>
        <fieldset disabled={guardando} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="ind-proyecto" className={labelCls}>Proyecto *</label>
            <select id="ind-proyecto" value={form.proyectoId} disabled={Boolean(indicador)} onChange={(e) => { upd("proyectoId", e.target.value); upd("edtFaseId", null); }} className={inputCls}>
              <option value="">Selecciona un proyecto</option>
              {proyectos.map((p) => <option key={p.id} value={p.id}>{p.id} – {p.name}</option>)}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="ind-nombre" className={labelCls}>Nombre del indicador *</label>
            <input id="ind-nombre" value={form.nombre} maxLength={200} onChange={(e) => upd("nombre", e.target.value)} className={inputCls} placeholder="Ej.: Cumplimiento del cronograma de obra" />
          </div>
          <div>
            <label htmlFor="ind-meta" className={labelCls}>Meta *</label>
            <input id="ind-meta" value={form.meta} maxLength={200} onChange={(e) => upd("meta", e.target.value)} className={inputCls} placeholder="Ej.: ≥ 95 % de actividades a tiempo" />
          </div>
          <div>
            <label htmlFor="ind-avance" className={labelCls}>Avance reportado</label>
            <input id="ind-avance" value={form.avance} maxLength={200} onChange={(e) => upd("avance", e.target.value)} className={inputCls} placeholder="Descripción breve del avance" />
          </div>
          <div>
            <label htmlFor="ind-origen" className={labelCls}>Origen del cumplimiento</label>
            <select id="ind-origen" value={form.origen} onChange={(e) => upd("origen", e.target.value as Formulario["origen"])} className={inputCls}>
              <option value="Manual">Manual (lo registra el responsable)</option>
              <option value="EDT">Automático desde el EDT</option>
            </select>
          </div>
          {form.origen === "EDT" ? (
            <div>
              <label htmlFor="ind-fase" className={labelCls}>Fase del EDT *</label>
              <select id="ind-fase" value={form.edtFaseId ?? ""} onChange={(e) => upd("edtFaseId", e.target.value || null)} className={inputCls} disabled={!form.proyectoId}>
                <option value="">{form.proyectoId ? "Selecciona la fase" : "Primero elige el proyecto"}</option>
                {fases.map((f) => <option key={f.id} value={f.id}>{f.nombre}</option>)}
              </select>
            </div>
          ) : (
            <div>
              <label htmlFor="ind-cumplimiento" className={labelCls}>Cumplimiento (%)</label>
              <input id="ind-cumplimiento" type="number" min={0} max={100} value={form.cumplimiento} onChange={(e) => upd("cumplimiento", Number(e.target.value))} className={inputCls} />
            </div>
          )}
          <div>
            <label htmlFor="ind-estado" className={labelCls}>Estado</label>
            <select id="ind-estado" value={form.estado} onChange={(e) => upd("estado", e.target.value as IndicatorStatus)} className={inputCls}>
              {ESTADOS.map((e) => <option key={e}>{e}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="ind-fecha" className={labelCls}>Fecha de corte *</label>
            <input id="ind-fecha" type="date" value={form.fecha} onChange={(e) => upd("fecha", e.target.value)} className={inputCls} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="ind-responsable" className={labelCls}>Responsable</label>
            <input id="ind-responsable" value={form.responsable} maxLength={120} onChange={(e) => upd("responsable", e.target.value)} className={inputCls} placeholder="Sin asignar" />
          </div>
        </fieldset>
        {error && <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="mt-5 flex justify-end gap-3">
          <button type="button" onClick={onClose} disabled={guardando} className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">Cancelar</button>
          <button type="submit" disabled={guardando} className="rounded-lg bg-[#C2410C] px-5 py-2 text-sm font-semibold text-white hover:bg-[#9A3412] disabled:opacity-60">
            {guardando ? "Guardando…" : indicador ? "Guardar cambios" : "Crear indicador"}
          </button>
        </div>
      </form>
    </div>
  );
}
