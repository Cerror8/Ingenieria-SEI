import { useEffect, useState } from "react";
import { DollarSign, FolderKanban } from "lucide-react";
import { api, mapProyecto, type ValorReferenciaApi } from "../../api/client";
import { SectionHero } from "../../components/SectionHero";
import { CargandoModule, ErrorModule } from "../../components/DataState";
import { fmt } from "../../lib/format";
import type { Project } from "../../types";

export function PresupuestosView({ onSelectProject }: { onSelectProject: (id: string) => void }) {
  const [proyectos, setProyectos] = useState<Project[]>([]);
  const [referencias, setReferencias] = useState<ValorReferenciaApi[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let activo = true;
    Promise.all([api.proyectos(), api.valores()]).then(([{ proyectos: datos }, { valores }]) => {
      if (activo) { setProyectos(datos.map(mapProyecto)); setReferencias(valores.filter((valor) => valor.tipo.toLowerCase() === "apu")); }
    }).catch((e: unknown) => {
      if (activo) setError(e instanceof Error ? e.message : "No se pudieron cargar los presupuestos.");
    }).finally(() => { if (activo) setCargando(false); });
    return () => { activo = false; };
  }, []);

  if (cargando) return <CargandoModule mensaje="Cargando presupuestos de proyectos…" />;
  if (error) return <ErrorModule mensaje={error} />;

  const activos = proyectos.filter((p) => !["Finalizado", "Cerrado"].includes(p.status));
  return <div className="space-y-5">
    <SectionHero eyebrow="Área proyectos" icon={DollarSign} title="Presupuesto" subtitle="Presupuesto contractual, ejecución financiera y análisis de precios unitarios por proyecto."
      kpis={[{ label: "Proyectos activos", value: activos.length, icon: FolderKanban }, { label: "Valor contractual", value: fmt(activos.reduce((s, p) => s + p.budget, 0)), icon: DollarSign }]} />
    <div className="overflow-hidden rounded-lg border border-slate-200/80 bg-white">
      <div className="border-b border-slate-100 px-4 py-3"><h2 className="text-sm font-bold text-slate-800">Presupuestos contractuales</h2></div>
      <div className="divide-y divide-slate-100">
        {activos.map((proyecto) => <button key={proyecto.id} type="button" onClick={() => onSelectProject(proyecto.id)} className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left hover:bg-orange-50/50">
          <span className="min-w-0"><span className="block font-mono text-xs font-bold text-orange-700">{proyecto.id}</span><span className="block truncate text-sm font-semibold text-slate-800">{proyecto.name}</span><span className="text-xs text-slate-500">{proyecto.status} · {proyecto.responsible}</span></span>
          <span className="text-right"><span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-400">Presupuesto contractual</span><span className="text-sm font-black text-emerald-700">{fmt(proyecto.budget)}</span></span>
        </button>)}
        {!activos.length && <p className="px-4 py-10 text-center text-sm text-slate-400">No hay proyectos activos.</p>}
      </div>
    </div>
    <div className="overflow-hidden rounded-lg border border-slate-200/80 bg-white">
      <div className="border-b border-slate-100 px-4 py-3"><h2 className="text-sm font-bold text-slate-800">APU generales de obra</h2><p className="mt-0.5 text-xs text-slate-500">Catálogo común desde Formatos · importa sus tablas al presupuesto contractual de cada proyecto.</p></div>
      <div className="divide-y divide-slate-100">
        {referencias.map((valor) => <div key={valor.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"><span><span className="block text-sm font-semibold text-slate-800">{valor.nombre}</span><span className="text-xs text-slate-500">{valor.archivoNombre} · {valor.totalTablas} tabla(s)</span></span><span className="text-xs font-semibold text-orange-700">APU general</span></div>)}
        {!referencias.length && <p className="px-4 py-6 text-center text-xs text-slate-400">Aún no hay referencias clasificadas como APU en Formatos.</p>}
      </div>
    </div>
  </div>;
}
