import { useEffect, useMemo, useState } from "react";
import { Search, Star, X } from "lucide-react";
import { api, type ApuCatalogoApi } from "../../api/client";
import { fmt } from "../../lib/format";

/**
 * Buscador de APU guardados: el catálogo solo se carga cuando se pide, por región,
 * e incluye los APU generales y los que se hayan anexado a este proyecto (★).
 */

const normalizar = (texto: string) => texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const MAXIMO = 80;

export function BuscarApuModal({
  proyectoId,
  regiones,
  regionInicial,
  catalogos,
  onCatalogo,
  onElegir,
  onCerrar,
}: {
  proyectoId: string;
  regiones: string[];
  regionInicial: string;
  catalogos: Record<string, ApuCatalogoApi[]>;
  onCatalogo: (region: string, apus: ApuCatalogoApi[]) => void;
  onElegir: (apu: ApuCatalogoApi, region: string) => void;
  onCerrar: () => void;
}) {
  const [region, setRegion] = useState(regionInicial);
  const [busqueda, setBusqueda] = useState("");
  const [origen, setOrigen] = useState<"todos" | "proyecto" | "general">("todos");
  const [error, setError] = useState("");
  const lista = catalogos[region];

  useEffect(() => {
    if (catalogos[region]) return;
    let activo = true;
    setError("");
    api.listarCatalogoApu(region, "", proyectoId)
      .then(({ apus }) => { if (activo) onCatalogo(region, apus); })
      .catch((e: unknown) => { if (activo) setError(e instanceof Error ? e.message : "No se pudo cargar el catálogo APU."); });
    return () => { activo = false; };
  }, [region, catalogos, proyectoId, onCatalogo]);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") onCerrar(); };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [onCerrar]);

  const propios = (lista ?? []).filter((a) => a.proyectoId).length;
  const filtrados = useMemo(() => {
    const palabras = normalizar(busqueda).split(/\s+/).filter(Boolean);
    return (lista ?? []).filter((a) => {
      if (origen === "proyecto" && !a.proyectoId) return false;
      if (origen === "general" && a.proyectoId) return false;
      const texto = normalizar(`${a.codigo} ${a.descripcion} ${a.unidad}`);
      return palabras.every((p) => texto.includes(p));
    });
  }, [lista, busqueda, origen]);

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/40 p-4" role="dialog" aria-modal="true" aria-label="Buscar APU guardado">
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b px-5 py-4">
          <div>
            <h3 className="text-sm font-bold text-slate-800">Buscar APU guardado</h3>
            <p className="mt-0.5 text-[11px] text-slate-500">Catálogo general de la región y APU anexados a este proyecto (★). Elige uno para traer su desglose al ítem.</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="rounded p-1 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </header>
        <div className="flex flex-wrap items-center gap-2 border-b px-5 py-3">
          <select value={region} onChange={(e) => setRegion(e.target.value)} aria-label="Región" className="rounded-lg border border-slate-200 px-2.5 py-2 text-xs">
            {regiones.map((r) => <option key={r}>{r}</option>)}
          </select>
          <label className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input autoFocus value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Código o descripción (ej.: concreto 3000, excavación)" className="w-full rounded-lg border border-slate-200 py-2 pl-8 pr-3 text-xs" />
          </label>
          <div className="flex rounded-lg border border-slate-200 p-0.5 text-[11px] font-semibold">
            {([["todos", "Todos"], ["proyecto", `Del proyecto (${propios})`], ["general", "Catálogo general"]] as const).map(([valor, etiqueta]) => (
              <button key={valor} type="button" onClick={() => setOrigen(valor)} className={`rounded-md px-2.5 py-1.5 ${origen === valor ? "bg-slate-800 text-white" : "text-slate-600 hover:bg-slate-100"}`}>{etiqueta}</button>
            ))}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {error ? <p role="alert" className="m-5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>
            : !lista ? <p className="px-5 py-10 text-center text-xs text-slate-400">Cargando APU de {region}…</p>
              : !filtrados.length ? <p className="px-5 py-10 text-center text-xs text-slate-400">No hay APU que coincidan{origen === "proyecto" ? " entre los anexados a este proyecto" : ""}.</p>
                : (
                  <ul className="divide-y divide-slate-100">
                    {filtrados.slice(0, MAXIMO).map((a) => (
                      <li key={a.id}>
                        <button type="button" onClick={() => onElegir(a, region)} className="flex w-full items-start gap-3 px-5 py-2.5 text-left hover:bg-orange-50/60">
                          <span className="w-16 flex-shrink-0 pt-0.5 font-mono text-[11px] text-slate-500">{a.proyectoId && <Star className="mr-0.5 inline h-3 w-3 fill-amber-400 text-amber-400" aria-label="Anexado al proyecto" />}{a.codigo}</span>
                          <span className="min-w-0 flex-1 text-xs text-slate-700"><span className="line-clamp-2">{a.descripcion.replace(/\s+/g, " ")}</span></span>
                          <span className="w-12 flex-shrink-0 text-[11px] text-slate-500">{a.unidad}</span>
                          <span className="w-28 flex-shrink-0 text-right text-xs font-semibold text-slate-800">{a.disponible ? fmt(a.valorUnitario) : <span className="font-normal text-amber-700">Sin precio</span>}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
        </div>
        <footer className="border-t bg-slate-50 px-5 py-2.5 text-[11px] text-slate-500">
          {lista ? `${Math.min(filtrados.length, MAXIMO)} de ${filtrados.length} resultado(s) · ${lista.length} APU en ${region}${filtrados.length > MAXIMO ? " · escribe más palabras para afinar" : ""}` : "\u00a0"}
        </footer>
      </div>
    </div>
  );
}
