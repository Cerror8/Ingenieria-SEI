import { useEffect, useMemo, useState } from "react";
import { CalendarCheck, X } from "lucide-react";
import { api, ApiError, type CorteEjecucionApi, type LineaPresupuestoApi } from "../../api/client";
import { fmt } from "../../lib/format";

const isoLocal = (fecha: Date) =>
  `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, "0")}-${String(fecha.getDate()).padStart(2, "0")}`;

/** Las semanas cierran el domingo: el corte por defecto es el domingo de la semana actual. */
export function domingoDeLaSemana(base = new Date()) {
  const fecha = new Date(base);
  fecha.setDate(fecha.getDate() + ((7 - fecha.getDay()) % 7));
  return isoLocal(fecha);
}

const cantidadFmt = (valor: number) => valor.toLocaleString("es-CO", { maximumFractionDigits: 3 });

/**
 * Registro semanal de cantidades ejecutadas por ítem. Con estas cantidades se calcula el
 * "ejecutado según ítems" de la curva S (cantidad ejecutada × valor unitario del contrato).
 */
export function EjecucionItemsModal({
  proyectoId,
  lineas,
  onClose,
  onGuardado,
}: {
  proyectoId: string;
  lineas: LineaPresupuestoApi[];
  onClose: () => void;
  onGuardado: () => void;
}) {
  const items = useMemo(() => lineas.filter((l) => l.clase === "Item"), [lineas]);
  const [fecha, setFecha] = useState(domingoDeLaSemana());
  const [cortes, setCortes] = useState<CorteEjecucionApi[]>([]);
  const [cantidades, setCantidades] = useState<Record<string, string>>({});
  const [observaciones, setObservaciones] = useState("");
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let activo = true;
    api.ejecucionPresupuesto(proyectoId)
      .then(({ cortes: lista }) => { if (activo) setCortes(lista); })
      .catch((e: unknown) => { if (activo) setError(e instanceof Error ? e.message : "No se pudo cargar la ejecución registrada."); })
      .finally(() => { if (activo) setCargando(false); });
    return () => { activo = false; };
  }, [proyectoId]);

  // Al cambiar de corte se muestran las cantidades ya guardadas para esa fecha.
  useEffect(() => {
    const delCorte = Object.fromEntries(cortes.filter((c) => c.fecha === fecha).map((c) => [c.lineaId, String(c.cantidad)]));
    setCantidades(delCorte);
    setObservaciones(cortes.find((c) => c.fecha === fecha)?.observaciones ?? "");
  }, [fecha, cortes]);

  const acumuladoPrevio = (lineaId: string) =>
    cortes.filter((c) => c.lineaId === lineaId && c.fecha !== fecha && c.fecha < fecha).reduce((s, c) => s + c.cantidad, 0);
  const valorSemana = items.reduce((suma, l) => suma + (Number(cantidades[l.id]) || 0) * l.valorUnitario, 0);
  const fechasRegistradas = [...new Set(cortes.map((c) => c.fecha))].sort().reverse();

  const guardar = async () => {
    const lista = items
      .filter((l) => cantidades[l.id] !== undefined && cantidades[l.id] !== "")
      .map((l) => ({ lineaId: l.id, cantidad: Number(cantidades[l.id]) }));
    if (!lista.length) { setError("Registra la cantidad ejecutada de al menos un ítem."); return; }
    if (lista.some((c) => !Number.isFinite(c.cantidad) || c.cantidad < 0)) { setError("Las cantidades deben ser números mayores o iguales a cero."); return; }
    setGuardando(true); setError("");
    try {
      await api.registrarEjecucion(proyectoId, fecha, lista, observaciones.trim());
      onGuardado();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No se pudo guardar el corte.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="ejecucion-titulo">
      <div className="flex max-h-[90dvh] w-full max-w-5xl flex-col overflow-hidden rounded-lg bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 id="ejecucion-titulo" className="flex items-center gap-2 text-base font-bold text-slate-900"><CalendarCheck className="h-4 w-4 text-sky-600" />Avance de obra por ítems</h2>
            <p className="mt-0.5 text-xs text-slate-500">Cantidad ejecutada en la semana de cada ítem. Alimenta la línea "Ejecutado según ítems" de la curva S.</p>
          </div>
          <button type="button" onClick={onClose} disabled={guardando} aria-label="Cerrar" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </header>

        <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 px-5 py-3">
          <label className="text-xs font-semibold text-slate-600">Corte (cierre de semana)
            <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="mt-1 block rounded-lg border border-slate-200 px-3 py-2 text-sm" />
          </label>
          {fechasRegistradas.length > 0 && (
            <label className="text-xs font-semibold text-slate-600">Cortes registrados
              <select value={fechasRegistradas.includes(fecha) ? fecha : ""} onChange={(e) => e.target.value && setFecha(e.target.value)} className="mt-1 block rounded-lg border border-slate-200 px-3 py-2 text-sm">
                <option value="">Elegir…</option>
                {fechasRegistradas.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            </label>
          )}
          <label className="min-w-64 flex-1 text-xs font-semibold text-slate-600">Observaciones del corte
            <input value={observaciones} maxLength={1000} onChange={(e) => setObservaciones(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="Frentes de obra, restricciones…" />
          </label>
        </div>

        <div className="flex-1 overflow-y-auto">
          {error && <p role="alert" className="mx-5 mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
          {cargando ? <p className="px-5 py-10 text-center text-sm text-slate-400">Cargando…</p> : !items.length ? (
            <p className="px-5 py-10 text-center text-sm text-slate-400">El presupuesto aún no tiene ítems.</p>
          ) : (
            <table className="w-full min-w-[820px] text-xs">
              <thead className="sticky top-0 bg-slate-50 text-left text-slate-500">
                <tr>{["Código", "Ítem", "Unidad", "Contratado", "Ejecutado antes", "Esta semana", "Acumulado", "Valor semana"].map((h) => <th key={h} className={`px-3 py-2 font-semibold ${["Contratado", "Ejecutado antes", "Acumulado", "Valor semana"].includes(h) ? "text-right" : ""}`}>{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((l) => {
                  const previo = acumuladoPrevio(l.id);
                  const semana = Number(cantidades[l.id]) || 0;
                  const acumulado = previo + semana;
                  const excede = acumulado > l.cantidad * 1.0001;
                  return (
                    <tr key={l.id} className="hover:bg-slate-50/60">
                      <td className="px-3 py-2 font-mono text-slate-500">{l.codigo || "—"}</td>
                      <td className="px-3 py-2 text-slate-800">{l.descripcion}</td>
                      <td className="px-3 py-2">{l.unidad || "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{cantidadFmt(l.cantidad)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-500">{cantidadFmt(previo)}</td>
                      <td className="px-3 py-2">
                        <input type="number" min="0" step="any" value={cantidades[l.id] ?? ""} aria-label={`Cantidad ejecutada de ${l.descripcion}`}
                          onChange={(e) => setCantidades((actual) => ({ ...actual, [l.id]: e.target.value }))}
                          className="w-28 rounded border border-slate-300 px-2 py-1 text-right tabular-nums focus:border-sky-500 focus:outline-none" />
                      </td>
                      <td className={`px-3 py-2 text-right tabular-nums font-semibold ${excede ? "text-amber-700" : "text-slate-700"}`} title={excede ? "Supera la cantidad contratada (mayor cantidad de obra)" : undefined}>
                        {cantidadFmt(acumulado)}{excede ? " ⚠" : ""}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmt(Math.round(semana * l.valorUnitario))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50 px-5 py-3">
          <span className="text-xs text-slate-600">Valor ejecutado en el corte (costo directo): <strong className="text-slate-900">{fmt(Math.round(valorSemana))}</strong> · deja en 0 un ítem para quitarlo del corte.</span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} disabled={guardando} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Cancelar</button>
            <button type="button" onClick={() => void guardar()} disabled={guardando || cargando} className="rounded-lg bg-sky-700 px-4 py-2 text-xs font-bold text-white hover:bg-sky-800 disabled:opacity-50">
              {guardando ? "Guardando…" : "Guardar corte"}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
