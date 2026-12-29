import { useCallback, useEffect, useState } from "react";
import { puede } from "../../lib/permisos";
import {
  AlarmClock, Bot, Briefcase, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, FolderPlus,
  Loader2, Radar, RefreshCw, Search, SlidersHorizontal, Sparkles, Star,
} from "lucide-react";
import {
  api,
  ApiError,
  type DecisionOportunidad,
  type ListadoOportunidadesApi,
  type OportunidadApi,
} from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import { SectionHero } from "../../components/SectionHero";
import { CargandoModule, ErrorModule } from "../../components/DataState";
import { ConfiguracionModal } from "./ConfiguracionModal";
import { guardarPrefillProyecto } from "./prefill";

const DECISIONES: DecisionOportunidad[] = ["Nueva", "En estudio", "Vamos a ofertar", "Descartada"];

const COLOR_DECISION: Record<DecisionOportunidad, string> = {
  Nueva: "bg-sky-50 text-sky-700 ring-sky-200",
  "En estudio": "bg-amber-50 text-amber-800 ring-amber-200",
  "Vamos a ofertar": "bg-emerald-50 text-emerald-700 ring-emerald-200",
  Descartada: "bg-slate-100 text-slate-500 ring-slate-200",
};

const selectCls =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#F39200] focus:outline-none focus:ring-4 focus:ring-[#F39200]/15";

const pesos = (valor: number) =>
  new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }).format(valor || 0);

function fechaHora(iso: string | null): string {
  if (!iso) return "Sin fecha";
  return new Intl.DateTimeFormat("es-CO", {
    timeZone: "America/Bogota",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

function plazo(iso: string | null): { texto: string; clase: string } | null {
  if (!iso) return null;
  const horas = (new Date(iso).getTime() - Date.now()) / 3_600_000;
  if (horas < 0) return { texto: "Plazo vencido", clase: "bg-slate-100 text-slate-500" };
  if (horas < 24) return { texto: `Cierra en ${Math.max(1, Math.round(horas))} h`, clase: "bg-red-50 text-red-700" };
  const dias = Math.floor(horas / 24);
  if (dias <= 3) return { texto: `Cierra en ${dias} día${dias === 1 ? "" : "s"}`, clase: "bg-amber-50 text-amber-800" };
  return { texto: `Cierra en ${dias} días`, clase: "bg-slate-50 text-slate-600" };
}

function colorPuntaje(p: number): string {
  if (p >= 70) return "bg-emerald-600 text-white";
  if (p >= 45) return "bg-amber-500 text-[#1B1B1B]";
  return "bg-slate-400 text-white";
}

type Filtros = {
  estado: "abiertas" | "todas";
  decision: string;
  tipo: string;
  departamento: string;
  q: string;
  pagina: number;
};

const FILTROS_INICIALES: Filtros = { estado: "abiertas", decision: "", tipo: "", departamento: "", q: "", pagina: 1 };

export function OportunidadesView({
  onShowToast,
  onCrearProyecto,
}: {
  onShowToast: (mensaje: string) => void;
  onCrearProyecto: () => void;
}) {
  const { usuario } = useAuth();
  const esAdmin = puede(usuario?.rol, "secop");
  const [filtros, setFiltros] = useState<Filtros>(FILTROS_INICIALES);
  const [busqueda, setBusqueda] = useState("");
  const [datos, setDatos] = useState<ListadoOportunidadesApi | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sincronizando, setSincronizando] = useState(false);
  const [configAbierta, setConfigAbierta] = useState(false);

  const cargar = useCallback(async (f: Filtros) => {
    setCargando(true);
    setError(null);
    try {
      setDatos(
        await api.oportunidades({
          estado: f.estado,
          decision: f.decision || undefined,
          tipo: f.tipo || undefined,
          departamento: f.departamento || undefined,
          q: f.q || undefined,
          pagina: f.pagina,
        }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar las oportunidades");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar(filtros);
  }, [filtros, cargar]);

  // Abrir el módulo marca como vistas las oportunidades de la campana.
  useEffect(() => {
    void api.marcarOportunidadesVistas().catch(() => {});
  }, []);

  // La búsqueda por texto espera a que se deje de escribir.
  useEffect(() => {
    const t = window.setTimeout(() => {
      setFiltros((f) => (f.q === busqueda.trim() ? f : { ...f, q: busqueda.trim(), pagina: 1 }));
    }, 400);
    return () => window.clearTimeout(t);
  }, [busqueda]);

  const cambiar = (cambios: Partial<Filtros>) => setFiltros((f) => ({ ...f, ...cambios, pagina: cambios.pagina ?? 1 }));

  const reemplazar = (o: OportunidadApi) =>
    setDatos((d) => (d ? { ...d, oportunidades: d.oportunidades.map((x) => (x.id === o.id ? o : x)) } : d));

  const sincronizar = async () => {
    setSincronizando(true);
    try {
      const r = await api.sincronizarOportunidades();
      onShowToast(
        r.nuevos
          ? `SECOP revisado: ${r.nuevos} proceso${r.nuevos === 1 ? "" : "s"} nuevo${r.nuevos === 1 ? "" : "s"}.`
          : `SECOP revisado: ${r.revisados} procesos, ninguno nuevo.`,
      );
      await cargar(filtros);
    } catch (e) {
      onShowToast(e instanceof ApiError ? e.message : "No se pudo consultar SECOP II.");
    } finally {
      setSincronizando(false);
    }
  };

  if (!datos && cargando) return <CargandoModule mensaje="Cargando oportunidades de SECOP II…" />;
  if (!datos && error) return <ErrorModule mensaje={error} onRetry={() => void cargar(filtros)} />;
  if (!datos) return null;

  const paginas = Math.max(1, Math.ceil(datos.total / datos.tamanoPagina));

  return (
    <div className="space-y-5">
      <SectionHero
        eyebrow="SECOP II · datos abiertos"
        icon={Radar}
        title="Oportunidades SECOP"
        subtitle={`Procesos de obra, interventoría y consultoría que cumplen los filtros de la empresa. Última revisión: ${
          datos.ultimaSincronizacion ? fechaHora(datos.ultimaSincronizacion) : "todavía no se ha revisado"
        }.`}
        kpis={[
          { label: "Abiertas", value: datos.resumen.abiertas, icon: Briefcase },
          { label: "Nuevas (24 h)", value: datos.resumen.nuevasHoy, icon: Sparkles },
          { label: "Cierran en 3 días", value: datos.resumen.cierranPronto, icon: AlarmClock },
          { label: "Vamos a ofertar", value: datos.resumen.vamosAOfertar, icon: Star },
        ]}
        actions={
          esAdmin ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setConfigAbierta(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:border-[#F39200]"
              >
                <SlidersHorizontal className="h-4 w-4" /> Filtros de búsqueda
              </button>
              <button
                type="button"
                onClick={() => void sincronizar()}
                disabled={sincronizando}
                className="inline-flex items-center gap-2 rounded-lg bg-[#C2410C] px-3 py-2 text-sm font-semibold text-white hover:bg-[#9A3412] disabled:opacity-60"
              >
                {sincronizando ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                Revisar SECOP ahora
              </button>
            </div>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-end gap-2 rounded-lg border border-slate-200/80 bg-white p-3 shadow-sm">
        <label className="relative min-w-[220px] flex-1">
          <span className="sr-only">Buscar</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por objeto, entidad, municipio o referencia"
            className={`${selectCls} w-full pl-9`}
          />
        </label>
        <select aria-label="Estado" value={filtros.estado} onChange={(e) => cambiar({ estado: e.target.value as Filtros["estado"] })} className={selectCls}>
          <option value="abiertas">Solo abiertas</option>
          <option value="todas">Todas</option>
        </select>
        <select aria-label="Decisión" value={filtros.decision} onChange={(e) => cambiar({ decision: e.target.value })} className={selectCls}>
          <option value="">Todas las decisiones</option>
          {DECISIONES.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <select aria-label="Tipo de contrato" value={filtros.tipo} onChange={(e) => cambiar({ tipo: e.target.value })} className={selectCls}>
          <option value="">Todos los tipos</option>
          {datos.valoresFiltro.tipos.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select aria-label="Departamento" value={filtros.departamento} onChange={(e) => cambiar({ departamento: e.target.value })} className={selectCls}>
          <option value="">Todos los departamentos</option>
          {datos.valoresFiltro.departamentos.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        {cargando && <Loader2 className="mb-2.5 h-4 w-4 animate-spin text-slate-400" aria-label="Actualizando" />}
      </div>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {datos.oportunidades.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <Radar className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-3 text-sm font-semibold text-slate-700">No hay procesos con estos filtros</p>
          <p className="mt-1 text-xs text-slate-500">
            {datos.ultimaSincronizacion
              ? "Cambia los filtros o espera la próxima revisión automática (cada 2 horas)."
              : esAdmin
                ? "Pulsa «Revisar SECOP ahora» para traer los procesos de la última semana."
                : "Un administrador debe hacer la primera revisión de SECOP."}
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {datos.oportunidades.map((o) => (
            <TarjetaOportunidad
              key={o.id}
              oportunidad={o}
              esAdmin={esAdmin}
              iaDisponible={datos.ia.disponible}
              onCambio={reemplazar}
              onShowToast={onShowToast}
              onCrearProyecto={() => {
                guardarPrefillProyecto(o);
                onCrearProyecto();
              }}
            />
          ))}
        </ul>
      )}

      {paginas > 1 && (
        <nav aria-label="Páginas" className="flex items-center justify-center gap-3 text-sm text-slate-600">
          <button type="button" disabled={filtros.pagina <= 1} onClick={() => cambiar({ pagina: filtros.pagina - 1 })} className="rounded-lg border border-slate-300 bg-white p-2 disabled:opacity-40" aria-label="Página anterior">
            <ChevronLeft className="h-4 w-4" />
          </button>
          Página {filtros.pagina} de {paginas} · {datos.total} procesos
          <button type="button" disabled={filtros.pagina >= paginas} onClick={() => cambiar({ pagina: filtros.pagina + 1 })} className="rounded-lg border border-slate-300 bg-white p-2 disabled:opacity-40" aria-label="Página siguiente">
            <ChevronRight className="h-4 w-4" />
          </button>
        </nav>
      )}

      {configAbierta && (
        <ConfiguracionModal
          onClose={() => setConfigAbierta(false)}
          onGuardado={() => {
            setConfigAbierta(false);
            onShowToast("Filtros guardados. Se aplican desde la próxima revisión de SECOP.");
          }}
        />
      )}
    </div>
  );
}

function TarjetaOportunidad({
  oportunidad: o,
  esAdmin,
  iaDisponible,
  onCambio,
  onShowToast,
  onCrearProyecto,
}: {
  oportunidad: OportunidadApi;
  esAdmin: boolean;
  iaDisponible: boolean;
  onCambio: (o: OportunidadApi) => void;
  onShowToast: (mensaje: string) => void;
  onCrearProyecto: () => void;
}) {
  const [abierta, setAbierta] = useState(false);
  const [analizando, setAnalizando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const cierre = o.abierta ? plazo(o.fechaCierre) : null;

  const decidir = async (decision: DecisionOportunidad) => {
    setGuardando(true);
    try {
      const { oportunidad } = await api.decidirOportunidad(o.id, decision);
      onCambio(oportunidad);
      onShowToast(`Proceso marcado como «${decision}».`);
    } catch (e) {
      onShowToast(e instanceof ApiError ? e.message : "No se pudo guardar la decisión.");
    } finally {
      setGuardando(false);
    }
  };

  const analizar = async () => {
    setAnalizando(true);
    try {
      const { oportunidad } = await api.analizarOportunidad(o.id);
      onCambio(oportunidad);
      setAbierta(true);
    } catch (e) {
      onShowToast(e instanceof ApiError ? e.message : "Claude no pudo analizar el proceso.");
    } finally {
      setAnalizando(false);
    }
  };

  return (
    <li className={`rounded-lg border bg-white shadow-sm ${o.decision === "Vamos a ofertar" ? "border-emerald-300" : "border-slate-200/80"}`}>
      <div className="flex gap-3 p-4">
        {o.iaPuntaje !== null && (
          <div
            className={`flex h-12 w-12 flex-shrink-0 flex-col items-center justify-center rounded-lg ${colorPuntaje(o.iaPuntaje)}`}
            title="Puntaje de conveniencia calculado por Claude"
          >
            <span className="text-lg font-bold leading-none">{o.iaPuntaje}</span>
            <span className="text-[9px] uppercase tracking-wide opacity-80">IA</span>
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className={`rounded-full px-2 py-0.5 font-semibold ring-1 ${COLOR_DECISION[o.decision]}`}>{o.decision}</span>
            {o.tipoContrato && <span className="rounded-full bg-orange-50 px-2 py-0.5 font-semibold text-[#9A3412]">{o.tipoContrato}</span>}
            {cierre && <span className={`rounded-full px-2 py-0.5 font-semibold ${cierre.clase}`}>{cierre.texto}</span>}
            {!o.abierta && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-500">{o.estado || "Cerrado"}</span>}
          </div>
          <button
            type="button"
            onClick={() => setAbierta((v) => !v)}
            aria-expanded={abierta}
            className="mt-1.5 flex w-full items-start gap-2 text-left"
          >
            <span className="flex-1 text-sm font-semibold leading-snug text-[#1B1B1B]">{o.objeto || "Proceso sin objeto"}</span>
            <ChevronDown className={`mt-0.5 h-4 w-4 flex-shrink-0 text-slate-400 transition-transform ${abierta ? "rotate-180" : ""}`} />
          </button>
          <p className="mt-1 text-xs text-slate-500">
            {o.entidad} · {[o.ciudad, o.departamento].filter(Boolean).join(", ")}
          </p>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
            <div><dt className="text-slate-400">Precio base</dt><dd className="font-semibold text-slate-800">{pesos(o.precioBase)}</dd></div>
            <div><dt className="text-slate-400">Modalidad</dt><dd className="text-slate-700">{o.modalidad || "—"}</dd></div>
            <div><dt className="text-slate-400">Cierre de ofertas</dt><dd className="text-slate-700">{fechaHora(o.fechaCierre)}</dd></div>
            <div><dt className="text-slate-400">Referencia</dt><dd className="truncate text-slate-700">{o.referencia || o.id}</dd></div>
          </dl>
        </div>
      </div>

      {abierta && (
        <div className="space-y-3 border-t border-slate-100 px-4 py-3 text-sm">
          {o.descripcion && <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-600">{o.descripcion}</p>}
          <p className="text-xs text-slate-500">
            Publicado {fechaHora(o.fechaPublicacion)}{o.duracion ? ` · Duración ${o.duracion}` : ""}
            {o.decisionPor ? ` · Decisión de ${o.decisionPor}` : ""}
          </p>
          {o.iaAnalisis && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <Bot className="h-3.5 w-3.5 text-[#F39200]" /> Análisis de Claude · Recomendación: {o.iaAnalisis.recomendacion}
              </p>
              <p className="mt-1.5 text-xs text-slate-700">{o.iaAnalisis.resumen}</p>
              <div className="mt-2 grid gap-3 sm:grid-cols-3">
                {([
                  ["Fortalezas", o.iaAnalisis.fortalezas],
                  ["Riesgos", o.iaAnalisis.riesgos],
                  ["Requisitos clave", o.iaAnalisis.requisitosClave],
                ] as const).map(([titulo, lista]) =>
                  lista.length ? (
                    <div key={titulo}>
                      <p className="sei-label text-slate-500">{titulo}</p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-slate-700">
                        {lista.map((x, i) => <li key={i}>{x}</li>)}
                      </ul>
                    </div>
                  ) : null,
                )}
              </div>
              <p className="mt-2 text-[11px] text-slate-400">Revisa siempre el pliego en SECOP antes de decidir.</p>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-4 py-2.5">
        {o.url && (
          <a href={o.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#F39200]">
            <ExternalLink className="h-3.5 w-3.5" /> Ver en SECOP
          </a>
        )}
        {esAdmin && (
          <>
            <label className="sr-only" htmlFor={`decision-${o.id}`}>Decisión</label>
            <select
              id={`decision-${o.id}`}
              value={o.decision}
              disabled={guardando}
              onChange={(e) => void decidir(e.target.value as DecisionOportunidad)}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs disabled:opacity-60"
            >
              {DECISIONES.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            {iaDisponible && (
              <button type="button" onClick={() => void analizar()} disabled={analizando} className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B1B1B] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-black disabled:opacity-60">
                {analizando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 text-[#F39200]" />}
                {o.iaAnalisis ? "Volver a analizar" : "Analizar con Claude"}
              </button>
            )}
            {o.decision === "Vamos a ofertar" && (
              <button type="button" onClick={onCrearProyecto} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">
                <FolderPlus className="h-3.5 w-3.5" /> Crear proyecto
              </button>
            )}
          </>
        )}
      </div>
    </li>
  );
}
