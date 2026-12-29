import { useEffect, useMemo, useState } from "react";
import { History, Search, X } from "lucide-react";
import { api, ApiError, type InsumoPrevioApi, type LineaPresupuestoApi, type NuevoInsumoApi, type RecursoApuApi } from "../../api/client";
import { fmt } from "../../lib/format";

const TIPOS: RecursoApuApi["tipo"][] = ["Equipo", "Material", "Transporte", "Mano de obra"];
const campo = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-[#F39200] focus:ring-4 focus:ring-[#F39200]/15";
const clave = (i: InsumoPrevioApi) => `${i.tipo}|${i.descripcion}|${i.unidad}|${i.valorUnitario}|${i.proyectoId}|${i.apuCodigo}`;

/**
 * "APU previas": insumos de APU cargados en otros proyectos y de ítems ya presupuestados.
 * Los APU no se mezclan entre proyectos; aquí se piden insumos sueltos para el ítem actual,
 * con su consumo por unidad editable antes de agregarlos.
 */
export function ApuPreviasModal({
  proyectoId,
  linea,
  onClose,
  onAgregados,
}: {
  proyectoId: string;
  linea: LineaPresupuestoApi;
  onClose: () => void;
  onAgregados: (resultado: { recursos: RecursoApuApi[]; lineas: LineaPresupuestoApi[] }) => void;
}) {
  const [q, setQ] = useState("");
  const [tipo, setTipo] = useState("");
  const [insumos, setInsumos] = useState<InsumoPrevioApi[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [seleccion, setSeleccion] = useState<Record<string, { insumo: InsumoPrevioApi; rendimiento: string }>>({});
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    let activo = true;
    const espera = window.setTimeout(() => {
      setCargando(true);
      api.insumosPrevios(proyectoId, q.trim(), tipo)
        .then(({ insumos: lista }) => { if (activo) { setInsumos(lista); setError(""); } })
        .catch((e: unknown) => { if (activo) setError(e instanceof Error ? e.message : "No se pudieron cargar las APU previas."); })
        .finally(() => { if (activo) setCargando(false); });
    }, 250);
    return () => { activo = false; window.clearTimeout(espera); };
  }, [proyectoId, q, tipo]);

  const elegidos = Object.values(seleccion);
  const aporte = useMemo(
    () => elegidos.reduce((suma, { insumo, rendimiento }) => suma + (Number(rendimiento) || 0) * insumo.valorUnitario, 0),
    [elegidos],
  );

  const alternar = (insumo: InsumoPrevioApi) => {
    setSeleccion((actual) => {
      const k = clave(insumo);
      if (actual[k]) {
        const { [k]: _quitado, ...resto } = actual;
        return resto;
      }
      return { ...actual, [k]: { insumo, rendimiento: String(insumo.rendimiento) } };
    });
  };

  const agregar = async () => {
    const recursos: NuevoInsumoApi[] = elegidos.map(({ insumo, rendimiento }) => ({
      tipo: insumo.tipo,
      codigo: insumo.codigo,
      descripcion: insumo.descripcion,
      unidad: insumo.unidad,
      rendimiento: Number(rendimiento),
      valorUnitario: insumo.valorUnitario,
      categoria: insumo.categoria || `APU previa · ${insumo.origen}`.slice(0, 160),
    }));
    if (recursos.some((r) => !(r.rendimiento > 0))) { setError("Cada insumo necesita un consumo por unidad mayor que cero."); return; }
    setGuardando(true); setError("");
    try {
      onAgregados(await api.agregarInsumosLinea(proyectoId, linea.id, recursos));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No se pudieron agregar los insumos.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="apu-previas-titulo">
      <div className="flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-lg bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 id="apu-previas-titulo" className="flex items-center gap-2 text-base font-bold text-slate-900"><History className="h-4 w-4 text-orange-600" />APU previas · pedir insumos</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Para el ítem <strong>{linea.codigo || "sin código"} · {linea.descripcion}</strong> ({linea.unidad || "sin unidad"}).
              El valor unitario del ítem se recalcula con la suma de sus insumos.
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={guardando} aria-label="Cerrar" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </header>

        <div className="flex flex-wrap gap-3 border-b border-slate-100 px-5 py-3">
          <label className="relative min-w-60 flex-1">
            <span className="sr-only">Buscar insumo</span>
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar insumo, código o APU de origen…" className={`${campo} pl-9`} />
          </label>
          <label className="w-48">
            <span className="sr-only">Grupo</span>
            <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={campo}>
              <option value="">Todos los grupos</option>
              {TIPOS.map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
        </div>

        <div className="flex-1 overflow-y-auto">
          {error && <p role="alert" className="mx-5 mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
          {cargando ? (
            <p className="px-5 py-10 text-center text-sm text-slate-400">Buscando insumos…</p>
          ) : !insumos.length ? (
            <p className="px-5 py-10 text-center text-sm text-slate-400">
              No hay insumos previos{q ? " con esa búsqueda" : ""}. Aparecen aquí los APU que se suban en otros proyectos y los insumos de sus ítems.
            </p>
          ) : (
            <table className="w-full min-w-[760px] text-xs">
              <thead className="sticky top-0 bg-slate-50 text-left text-slate-500">
                <tr>{["", "Grupo", "Insumo", "Unidad", "Precio", "Consumo / unidad", "Origen"].map((h) => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {insumos.map((insumo) => {
                  const k = clave(insumo);
                  const elegido = seleccion[k];
                  return (
                    <tr key={k} className={elegido ? "bg-orange-50/60" : "hover:bg-slate-50"}>
                      <td className="px-3 py-2"><input type="checkbox" checked={Boolean(elegido)} onChange={() => alternar(insumo)} aria-label={`Elegir ${insumo.descripcion}`} className="accent-[#F39200]" /></td>
                      <td className="px-3 py-2 text-slate-500">{insumo.tipo}</td>
                      <td className="px-3 py-2 font-medium text-slate-800">{insumo.descripcion}{insumo.codigo && <span className="ml-1 font-mono text-[10px] text-slate-400">{insumo.codigo}</span>}</td>
                      <td className="px-3 py-2">{insumo.unidad || "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmt(insumo.valorUnitario)}</td>
                      <td className="px-3 py-2">
                        {elegido ? (
                          <input type="number" min="0" step="any" value={elegido.rendimiento} aria-label={`Consumo de ${insumo.descripcion}`}
                            onChange={(e) => setSeleccion((actual) => ({ ...actual, [k]: { ...actual[k], rendimiento: e.target.value } }))}
                            className="w-24 rounded border border-orange-300 px-2 py-1 text-right text-xs tabular-nums" />
                        ) : <span className="tabular-nums text-slate-500">{insumo.rendimiento.toLocaleString("es-CO", { maximumFractionDigits: 4 })}</span>}
                      </td>
                      <td className="px-3 py-2 text-[11px] text-slate-500">{insumo.origen}<span className="block text-slate-400">APU {insumo.apuCodigo} · {insumo.apuDescripcion.slice(0, 50)}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50 px-5 py-3">
          <span className="text-xs text-slate-600">{elegidos.length} insumo(s) · aporte al valor unitario <strong className="text-slate-900">{fmt(Math.round(aporte))}</strong></span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} disabled={guardando} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Cancelar</button>
            <button type="button" onClick={() => void agregar()} disabled={guardando || !elegidos.length} className="rounded-lg bg-[#C2410C] px-4 py-2 text-xs font-bold text-white hover:bg-[#9A3412] disabled:opacity-50">
              {guardando ? "Agregando…" : "Agregar al ítem"}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
