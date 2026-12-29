import { useMemo, useState, type FormEvent } from "react";
import { Pencil, Trash2, UserPlus, X } from "lucide-react";
import { api, type MovimientoContabilidadObraApi, type NuevoMovimientoContabilidadObra } from "../../api/client";
import { fmt } from "../../lib/format";

/**
 * Bloque "Sociedad" de la hoja General del ADM-DOC-012, calculado con los movimientos:
 * - Aporte capital = ingresos clasificados como "Inversión", agrupados por involucrado (el socio).
 * - Participación = aporte del socio / total de aportes.
 * - Egresos = total de egresos de la obra × participación; Saldo bruto = ingresos − egresos.
 * - Impuestos = egresos clasificados como "Impuestos" × participación; Saldo neto = bruto − impuestos (como en el Excel).
 */

export const CLASIFICACION_APORTE = "Inversión";
const esAporte = (m: MovimientoContabilidadObraApi) => m.clasificacion.trim().toLowerCase() === CLASIFICACION_APORTE.toLowerCase() && Number(m.ingresos) > 0;

export function calcularSociedad(movimientos: MovimientoContabilidadObraApi[]) {
  const aportes = new Map<string, number>();
  for (const m of movimientos.filter(esAporte)) {
    const socio = m.tercero.trim() || "Sin nombre";
    aportes.set(socio, (aportes.get(socio) ?? 0) + Number(m.ingresos));
  }
  const totalAportes = [...aportes.values()].reduce((a, b) => a + b, 0);
  const totalEgresos = movimientos.reduce((s, m) => s + Math.abs(Number(m.egresos) || 0), 0);
  const totalImpuestos = movimientos
    .filter((m) => m.clasificacion.trim().toLowerCase() === "impuestos")
    .reduce((s, m) => s + Math.abs(Number(m.egresos) || 0), 0);
  const socios = [...aportes.entries()].map(([nombre, aporte]) => {
    const participacion = totalAportes ? aporte / totalAportes : 0;
    // Pesos enteros, sin "-0" cuando no hay impuestos.
    const egresos = Math.round(-totalEgresos * participacion) || 0;
    const bruto = aporte + egresos;
    const impuestos = Math.round(-totalImpuestos * participacion) || 0;
    return { nombre, participacion, aporte, ingresos: aporte, egresos, bruto, impuestos, neto: bruto - impuestos };
  });
  const suma = (k: keyof (typeof socios)[number]) => socios.reduce((s, x) => s + (x[k] as number), 0);
  return {
    socios,
    total: { participacion: suma("participacion"), aporte: suma("aporte"), ingresos: suma("ingresos"), egresos: suma("egresos"), bruto: suma("bruto"), impuestos: suma("impuestos"), neto: suma("neto") },
  };
}

const COLUMNAS = ["Sociedad", "Participación", "Aporte capital", "Ingresos", "Egresos", "Saldo bruto", "Impuestos", "Saldo neto"];
const color = (v: number) => (v < 0 ? "text-rose-700" : v > 0 ? "text-emerald-700" : "text-slate-500");

const hoy = () => new Date().toISOString().slice(0, 10);
const entrada = "mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-[#F39200] focus:ring-4 focus:ring-[#F39200]/15";

/** Formulario propio del aporte: solo socio, fecha, valor y observaciones (no el formulario general de movimientos). */
function FormularioAporte({
  proyectoId, socios, aporte, onListo, onCerrar,
}: {
  proyectoId: string;
  socios: string[];
  aporte: MovimientoContabilidadObraApi | null;
  onListo: (movimiento: MovimientoContabilidadObraApi, editado: boolean) => void;
  onCerrar: () => void;
}) {
  const [socio, setSocio] = useState(aporte?.tercero ?? "");
  const [fecha, setFecha] = useState(aporte?.fecha ?? hoy());
  const [valor, setValor] = useState(aporte ? String(aporte.ingresos) : "");
  const [observaciones, setObservaciones] = useState(aporte?.observaciones ?? "");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  const guardar = async (evento: FormEvent) => {
    evento.preventDefault();
    const monto = Number(valor.replace(/\./g, "").replace(",", "."));
    if (!socio.trim()) { setError("Escribe el nombre del socio."); return; }
    if (!Number.isFinite(monto) || monto <= 0) { setError("El aporte debe ser mayor que cero."); return; }
    const datos: NuevoMovimientoContabilidadObra = {
      fecha, clasificacion: CLASIFICACION_APORTE, tercero: socio.trim(), actividad: "Aporte de socio", descripcion: "Aporte de capital",
      ingresos: monto, egresos: 0, deudas: 0, facturaElectronica: false, codigoFactura: "", observaciones: observaciones.trim(),
      esPrestamo: false, cargo: "", periodo: "", descripcionLaboral: "", fechaInicio: null, fechaFin: null, pagoExtra: 0, lineaPresupuestoId: null, grupoApu: null, insumoApu: "",
    };
    setGuardando(true); setError("");
    try {
      const { movimiento } = aporte
        ? await api.actualizarMovimientoContabilidadObra(proyectoId, aporte.id, datos)
        : await api.crearMovimientoContabilidadObra(proyectoId, datos);
      onListo(movimiento, Boolean(aporte));
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el aporte.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/45 p-4">
      <form onSubmit={(e) => void guardar(e)} className="w-full max-w-lg space-y-3 rounded-xl border bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold text-slate-800">{aporte ? "Editar aporte de socio" : "Registrar aporte de socio"}</h4>
            <p className="mt-0.5 text-[11px] text-slate-500">Capital que aporta el socio a la obra. La participación se calcula con el total de aportes.</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="rounded p-1 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>
        <label className="block text-xs font-semibold text-slate-600">Socio
          <input list="socios-obra" value={socio} onChange={(e) => setSocio(e.target.value)} placeholder="Nombre del socio o empresa" className={entrada} autoFocus />
          <datalist id="socios-obra">{socios.map((s) => <option key={s} value={s} />)}</datalist>
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-semibold text-slate-600">Fecha del aporte
            <input type="date" required value={fecha} onChange={(e) => setFecha(e.target.value)} className={entrada} />
          </label>
          <label className="block text-xs font-semibold text-slate-600">Valor del aporte
            <input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0" className={`${entrada} text-right`} />
          </label>
        </div>
        <label className="block text-xs font-semibold text-slate-600">Observaciones (opcional)
          <input value={observaciones} onChange={(e) => setObservaciones(e.target.value)} placeholder="Consignación, transferencia, soporte…" className={entrada} />
        </label>
        {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onCerrar} className="rounded-md border px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">Cancelar</button>
          <button type="submit" disabled={guardando} className="rounded-md bg-slate-800 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{guardando ? "Guardando…" : "Guardar aporte"}</button>
        </div>
      </form>
    </div>
  );
}

export function SociedadObra({
  proyectoId, movimientos, onGuardado, onEliminar,
}: {
  proyectoId: string;
  movimientos: MovimientoContabilidadObraApi[];
  onGuardado: (movimiento: MovimientoContabilidadObraApi, editado: boolean) => void;
  onEliminar: (movimiento: MovimientoContabilidadObraApi) => void;
}) {
  const { socios, total } = useMemo(() => calcularSociedad(movimientos), [movimientos]);
  const aportes = useMemo(() => movimientos.filter(esAporte).sort((a, b) => a.fecha.localeCompare(b.fecha)), [movimientos]);
  const [formulario, setFormulario] = useState<{ aporte: MovimientoContabilidadObraApi | null } | null>(null);
  const onRegistrarAporte = () => setFormulario({ aporte: null });
  return (
    <div className="space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-[11px] text-slate-500">
          Registra aquí el capital de cada socio. Los egresos de la obra y los impuestos (movimientos con clasificación «Impuestos») se reparten según la participación.
          Es el mismo bloque «Sociedad» de la hoja General del Excel ADM.
        </p>
        <button type="button" onClick={onRegistrarAporte} className="inline-flex items-center gap-1.5 rounded-md bg-slate-800 px-3 py-2 text-xs font-bold text-white hover:bg-slate-700">
          <UserPlus className="h-3.5 w-3.5" />Registrar aporte de socio
        </button>
      </div>
      {socios.length > 3 && <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">El formato Excel ADM-DOC-012 tiene espacio para 3 socios: al descargarlo se incluyen los 3 primeros de esta tabla.</p>}
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[860px] text-xs">
          <thead className="bg-slate-50 text-slate-500">
            <tr>{COLUMNAS.map((c, i) => <th key={c} className={`px-3 py-2.5 font-semibold ${i ? "text-right" : "text-left"}`}>{c}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {socios.map((s, i) => (
              <tr key={s.nombre}>
                <td className="px-3 py-2 font-semibold text-slate-700">{i + 1}. {s.nombre}</td>
                <td className="px-3 py-2 text-right">{(s.participacion * 100).toFixed(2)}%</td>
                <td className="px-3 py-2 text-right">{fmt(s.aporte)}</td>
                <td className="px-3 py-2 text-right text-emerald-700">{fmt(s.ingresos)}</td>
                <td className="px-3 py-2 text-right text-rose-700">{fmt(s.egresos)}</td>
                <td className={`px-3 py-2 text-right ${color(s.bruto)}`}>{fmt(s.bruto)}</td>
                <td className="px-3 py-2 text-right text-rose-700">{fmt(s.impuestos)}</td>
                <td className={`px-3 py-2 text-right font-semibold ${color(s.neto)}`}>{fmt(s.neto)}</td>
              </tr>
            ))}
            {!socios.length && (
              <tr><td colSpan={COLUMNAS.length} className="px-3 py-8 text-center text-slate-400">
                Aún no hay aportes de socios. Usa «Registrar aporte de socio».
              </td></tr>
            )}
          </tbody>
          {!!socios.length && (
            <tfoot className="bg-slate-50 font-bold">
              <tr>
                <td className="px-3 py-2.5">Total</td>
                <td className="px-3 py-2.5 text-right">{(total.participacion * 100).toFixed(0)}%</td>
                <td className="px-3 py-2.5 text-right">{fmt(total.aporte)}</td>
                <td className="px-3 py-2.5 text-right text-emerald-700">{fmt(total.ingresos)}</td>
                <td className="px-3 py-2.5 text-right text-rose-700">{fmt(total.egresos)}</td>
                <td className={`px-3 py-2.5 text-right ${color(total.bruto)}`}>{fmt(total.bruto)}</td>
                <td className="px-3 py-2.5 text-right text-rose-700">{fmt(total.impuestos)}</td>
                <td className={`px-3 py-2.5 text-right ${color(total.neto)}`}>{fmt(total.neto)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {!!aportes.length && (
        <div className="rounded-lg border">
          <h4 className="border-b bg-slate-50 px-3 py-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">Aportes registrados</h4>
          <ul className="divide-y divide-slate-100 text-xs">
            {aportes.map((a) => (
              <li key={a.id} className="flex items-center gap-3 px-3 py-2">
                <span className="w-24 text-slate-500">{a.fecha}</span>
                <span className="flex-1 font-medium text-slate-700">{a.tercero || "Sin nombre"}{a.observaciones ? <span className="ml-2 font-normal text-slate-400">· {a.observaciones}</span> : null}</span>
                <span className="font-semibold text-emerald-700">{fmt(a.ingresos)}</span>
                <button type="button" onClick={() => setFormulario({ aporte: a })} aria-label={`Editar aporte de ${a.tercero}`} className="rounded p-1 text-slate-400 hover:bg-orange-50 hover:text-orange-600"><Pencil className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => onEliminar(a)} aria-label={`Eliminar aporte de ${a.tercero}`} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {formulario && (
        <FormularioAporte
          proyectoId={proyectoId}
          socios={socios.map((x) => x.nombre)}
          aporte={formulario.aporte}
          onCerrar={() => setFormulario(null)}
          onListo={(movimiento, editado) => { setFormulario(null); onGuardado(movimiento, editado); }}
        />
      )}
    </div>
  );
}
