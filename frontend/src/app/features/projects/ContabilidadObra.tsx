import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Download, Plus, RefreshCw, Trash2 } from "lucide-react";
import { api, type LineaPresupuestoApi, type MovimientoContabilidadObraApi, type NuevoMovimientoContabilidadObra } from "../../api/client";
import { fmt } from "../../lib/format";
import type { Project } from "../../types";
import { descargarContabilidadObra } from "./exportarContabilidadObra";

const CLASIFICACIONES = ["Inversión", "Ejecución de presupuesto", "Caja menor", "Maquinaria", "Equipos", "Herramienta menor", "Material", "Mano de obra", "Transporte", "PMT", "PMA", "SST", "Calidad", "Consultoria", "Impuestos", "Indirectos"];
const fechaLocal = () => {
  const fecha = new Date();
  return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, "0")}-${String(fecha.getDate()).padStart(2, "0")}`;
};
const moneda = (valor: number) => fmt(Number(valor) || 0);

export function ContabilidadObra({ proyecto, onShowToast, lineaPresupuesto, onCerrarMovimientoVinculado }: { proyecto: Project; onShowToast: (mensaje: string) => void; lineaPresupuesto: LineaPresupuestoApi | null; onCerrarMovimientoVinculado: () => void }) {
  const [movimientos, setMovimientos] = useState<MovimientoContabilidadObraApi[]>([]);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [descargando, setDescargando] = useState(false);
  const [error, setError] = useState("");
  const [mostrarFormulario, setMostrarFormulario] = useState(false);
  const [filtro, setFiltro] = useState<"Todos" | "Mano de obra" | "Préstamos">("Todos");
  const [fecha, setFecha] = useState(fechaLocal);
  const [clasificacion, setClasificacion] = useState(CLASIFICACIONES[0]);
  const [tercero, setTercero] = useState("");
  const [actividad, setActividad] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [ingresos, setIngresos] = useState("");
  const [egresos, setEgresos] = useState("");
  const [deudas, setDeudas] = useState("");
  const [facturaElectronica, setFacturaElectronica] = useState(false);
  const [codigoFactura, setCodigoFactura] = useState("");
  const [observaciones, setObservaciones] = useState("");
  const [esPrestamo, setEsPrestamo] = useState(false);
  const [cargo, setCargo] = useState("");
  const [periodo, setPeriodo] = useState("");
  const [descripcionLaboral, setDescripcionLaboral] = useState("");
  const [fechaInicio, setFechaInicio] = useState("");
  const [fechaFin, setFechaFin] = useState("");
  const [pagoExtra, setPagoExtra] = useState("");
  const [lineaPresupuestoId, setLineaPresupuestoId] = useState<string | null>(null);

  const cargar = useCallback(async (mostrarCarga = true) => {
    if (mostrarCarga) setCargando(true);
    setError("");
    try { const data = await api.contabilidadObra(proyecto.id); setMovimientos(data.movimientos); }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudo cargar la contabilidad de obra."); }
    finally { if (mostrarCarga) setCargando(false); }
  }, [proyecto.id]);
  useEffect(() => { void cargar(); }, [cargar]);
  useEffect(() => {
    if (!lineaPresupuesto) return;
    setLineaPresupuestoId(lineaPresupuesto.id);
    setClasificacion("Ejecución de presupuesto");
    setActividad([lineaPresupuesto.codigo, lineaPresupuesto.descripcion].filter(Boolean).join(" · ").slice(0, 240));
    setDescripcion(lineaPresupuesto.descripcion.slice(0, 1000));
    setMostrarFormulario(true);
  }, [lineaPresupuesto]);
  useEffect(() => {
    const temporizador = window.setInterval(() => { if (document.visibilityState === "visible") void cargar(false); }, 30_000);
    return () => window.clearInterval(temporizador);
  }, [cargar]);

  const ordenados = useMemo(() => [...movimientos].sort((a, b) => a.fecha.localeCompare(b.fecha)), [movimientos]);
  let saldoAcumulado = 0;
  const conSaldo = ordenados.map((movimiento, indice) => {
    saldoAcumulado += Number(movimiento.ingresos) - Number(movimiento.egresos);
    return { movimiento, saldo: saldoAcumulado, indice: indice + 1 };
  });
  const filas = conSaldo.filter(({ movimiento: m }) => filtro === "Todos" || (filtro === "Mano de obra" ? m.clasificacion.toLowerCase() === "mano de obra" : m.esPrestamo));
  const totalIngresos = movimientos.reduce((s, m) => s + Number(m.ingresos), 0);
  const totalEgresos = movimientos.reduce((s, m) => s + Number(m.egresos), 0);
  const totalDeudas = movimientos.reduce((s, m) => s + Number(m.deudas), 0);

  const reiniciar = () => {
    setFecha(fechaLocal()); setClasificacion(CLASIFICACIONES[0]); setTercero(""); setActividad(""); setDescripcion("");
    setIngresos(""); setEgresos(""); setDeudas(""); setFacturaElectronica(false); setCodigoFactura(""); setObservaciones("");
    setEsPrestamo(false); setCargo(""); setPeriodo(""); setDescripcionLaboral(""); setFechaInicio(""); setFechaFin(""); setPagoExtra("");
    setLineaPresupuestoId(null);
  };
  const guardar = async (evento: FormEvent) => {
    evento.preventDefault();
    const numero = (valor: string) => Math.round(Number(valor) || 0);
    const ingreso = numero(ingresos), egreso = numero(egresos), deuda = numero(deudas);
    if (ingreso <= 0 && egreso <= 0 && deuda <= 0) { setError("Registra un ingreso, egreso o deuda mayor que cero."); return; }
    setGuardando(true); setError("");
    const datos: NuevoMovimientoContabilidadObra = {
      fecha, clasificacion, tercero: tercero.trim(), actividad: actividad.trim(), descripcion: descripcion.trim(),
      ingresos: ingreso, egresos: egreso, deudas: deuda, facturaElectronica, codigoFactura: codigoFactura.trim(),
      observaciones: observaciones.trim(), esPrestamo, cargo: cargo.trim(), periodo: periodo.trim(),
      descripcionLaboral: descripcionLaboral.trim(), fechaInicio: fechaInicio || null, fechaFin: fechaFin || null, pagoExtra: numero(pagoExtra),
      lineaPresupuestoId,
    };
    try {
      const { movimiento } = await api.crearMovimientoContabilidadObra(proyecto.id, datos);
      setMovimientos((actuales) => [...actuales, { ...movimiento, lineaPresupuestoId, lineaPresupuestoCodigo: lineaPresupuesto?.codigo ?? null, lineaPresupuestoDescripcion: lineaPresupuesto?.descripcion ?? null }]);
      setMostrarFormulario(false); reiniciar(); if (lineaPresupuestoId) onCerrarMovimientoVinculado();
      onShowToast("Movimiento añadido a la contabilidad de obra.");
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo guardar el movimiento."); }
    finally { setGuardando(false); }
  };
  const eliminar = async (movimiento: MovimientoContabilidadObraApi) => {
    if (!window.confirm(`¿Eliminar el movimiento «${movimiento.descripcion}» del ${movimiento.fecha}?`)) return;
    try { await api.eliminarMovimientoContabilidadObra(proyecto.id, movimiento.id); setMovimientos((actuales) => actuales.filter((m) => m.id !== movimiento.id)); }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudo eliminar el movimiento."); }
  };
  const exportar = async () => {
    setDescargando(true); setError("");
    try { await descargarContabilidadObra(proyecto, movimientos); onShowToast("Libro ADM-DOC-012 descargado con los datos del proyecto."); }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudo generar el libro de contabilidad."); }
    finally { setDescargando(false); }
  };
  const cerrarFormulario = () => {
    setMostrarFormulario(false);
    if (lineaPresupuestoId) onCerrarMovimientoVinculado();
    reiniciar();
  };
  const alternarFormularioGeneral = () => {
    if (mostrarFormulario) { cerrarFormulario(); return; }
    reiniciar();
    setMostrarFormulario(true);
  };

  return <section className="overflow-hidden rounded-lg border border-slate-200/80 bg-white">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-slate-50/60 px-4 py-3"><div><h3 className="text-sm font-bold text-slate-800">Contabilidad de obra</h3><p className="mt-1 text-[11px] text-slate-500">Movimientos fechados del presupuesto contractual, saldo acumulado y exportación ADM-DOC-012.</p></div><div className="flex flex-wrap gap-2"><button type="button" onClick={() => void cargar()} title="Actualizar movimientos guardados" className="inline-flex items-center gap-1.5 rounded-md border bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"><RefreshCw className="h-3.5 w-3.5"/>Actualizar</button><button type="button" onClick={alternarFormularioGeneral} className="inline-flex items-center gap-1.5 rounded-md bg-[#C2410C] px-3 py-2 text-xs font-bold text-white hover:bg-[#9A3412]"><Plus className="h-3.5 w-3.5"/>{mostrarFormulario ? "Cerrar registro" : "Registrar movimiento"}</button><button type="button" onClick={() => void exportar()} disabled={descargando || cargando} className="inline-flex items-center gap-1.5 rounded-md border bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Download className="h-3.5 w-3.5"/>{descargando ? "Generando…" : "Descargar Excel ADM"}</button></div></header>
    {error && <p role="alert" className="m-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
    <div className="grid gap-2 border-b p-4 sm:grid-cols-2 lg:grid-cols-4"><Tarjeta etiqueta="Ingresos" valor={totalIngresos} color="text-emerald-700"/><Tarjeta etiqueta="Egresos" valor={totalEgresos} color="text-rose-700"/><Tarjeta etiqueta="Deudas" valor={totalDeudas} color="text-amber-700"/><Tarjeta etiqueta="Saldo disponible" valor={totalIngresos-totalEgresos} color={totalIngresos >= totalEgresos ? "text-emerald-800" : "text-rose-800"}/></div>
    {mostrarFormulario && <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/45 p-3 sm:p-6"><form onSubmit={(e) => void guardar(e)} className="max-h-[94vh] w-full max-w-5xl space-y-3 overflow-y-auto rounded-xl border bg-white p-4 shadow-2xl sm:p-6">
      <div className="flex items-start justify-between gap-3"><div><h4 className="text-sm font-bold text-slate-800">Registrar movimiento</h4>{lineaPresupuestoId && <p className="mt-1 text-xs text-orange-800">Partida del presupuesto: <b>{lineaPresupuesto?.codigo} · {lineaPresupuesto?.descripcion}</b></p>}</div><button type="button" onClick={cerrarFormulario} className="rounded-md border px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">Cerrar</button></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Campo etiqueta="Fecha"><input required type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={input}/></Campo>
        <Campo etiqueta="Clasificación"><select value={clasificacion} onChange={(e) => setClasificacion(e.target.value)} className={input}>{CLASIFICACIONES.map((c) => <option key={c}>{c}</option>)}</select></Campo>
        <Campo etiqueta="Involucrado / proveedor"><input value={tercero} onChange={(e) => setTercero(e.target.value)} maxLength={240} className={input}/></Campo>
        <Campo etiqueta="Actividad"><input value={actividad} onChange={(e) => setActividad(e.target.value)} maxLength={240} className={input}/></Campo>
        <Campo etiqueta="Descripción" clase="sm:col-span-2"><input required value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={1000} className={input}/></Campo>
        <Campo etiqueta="Ingresos"><input type="number" min="0" step="1" value={ingresos} onChange={(e) => setIngresos(e.target.value)} className={input}/></Campo>
        <Campo etiqueta="Egresos"><input type="number" min="0" step="1" value={egresos} onChange={(e) => setEgresos(e.target.value)} className={input}/></Campo>
        <Campo etiqueta="Deudas"><input type="number" min="0" step="1" value={deudas} onChange={(e) => setDeudas(e.target.value)} className={input}/></Campo>
        <div className="flex items-end pb-2"><label className="flex items-center gap-2 text-xs font-medium text-slate-600"><input type="checkbox" checked={facturaElectronica} onChange={(e) => setFacturaElectronica(e.target.checked)}/>Factura electrónica</label></div>
        <Campo etiqueta="Código de factura"><input value={codigoFactura} onChange={(e) => setCodigoFactura(e.target.value)} maxLength={120} className={input}/></Campo>
        <Campo etiqueta="Observaciones" clase="sm:col-span-2"><input value={observaciones} onChange={(e) => setObservaciones(e.target.value)} maxLength={2000} className={input}/></Campo>
      </div>
      {clasificacion === "Mano de obra" && <details className="rounded-md border bg-white p-3"><summary className="cursor-pointer text-xs font-semibold text-slate-700">Detalle de mano de obra (opcional)</summary><div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><Campo etiqueta="Cargo"><input value={cargo} onChange={(e) => setCargo(e.target.value)} className={input}/></Campo><Campo etiqueta="Periodo"><input value={periodo} onChange={(e) => setPeriodo(e.target.value)} className={input}/></Campo><Campo etiqueta="Descripción laboral"><input value={descripcionLaboral} onChange={(e) => setDescripcionLaboral(e.target.value)} className={input}/></Campo><Campo etiqueta="Pago extra"><input type="number" min="0" value={pagoExtra} onChange={(e) => setPagoExtra(e.target.value)} className={input}/></Campo><Campo etiqueta="Inicio"><input type="date" value={fechaInicio} onChange={(e) => setFechaInicio(e.target.value)} className={input}/></Campo><Campo etiqueta="Fin"><input type="date" value={fechaFin} onChange={(e) => setFechaFin(e.target.value)} className={input}/></Campo></div></details>}
      <label className="flex items-center gap-2 text-xs font-medium text-slate-600"><input type="checkbox" checked={esPrestamo} onChange={(e) => setEsPrestamo(e.target.checked)}/>Incluir en la hoja «Préstamos»</label>
      <div className="flex justify-end"><button type="submit" disabled={guardando} className="rounded-md bg-slate-800 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{guardando ? "Guardando…" : "Guardar movimiento"}</button></div>
    </form></div>}
    <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3"><div className="flex flex-wrap gap-1">{(["Todos", "Mano de obra", "Préstamos"] as const).map((tab) => <button key={tab} type="button" onClick={() => setFiltro(tab)} className={`rounded-md px-3 py-1.5 text-[11px] font-semibold ${filtro === tab ? "bg-slate-800 text-white" : "text-slate-500 hover:bg-slate-100"}`}>{tab}</button>)}</div><span className="text-[10px] text-slate-400">{movimientos.length} movimiento(s) · saldo actualizado al ordenar por fecha</span></div>
    {cargando ? <p className="px-4 py-10 text-center text-sm text-slate-400">Cargando contabilidad…</p> : <div className="overflow-x-auto"><table className="w-full min-w-[1120px] text-xs"><thead><tr className="border-b bg-slate-50/50 text-left text-slate-500">{["No.","Fecha","Clasificación","Proveedor","Actividad","Descripción","Ingresos","Egresos","Deudas","Saldo","Factura","Observaciones",""].map((h) => <th key={h} className={`px-3 py-2.5 font-semibold ${["Ingresos","Egresos","Deudas","Saldo"].includes(h) ? "text-right" : ""}`}>{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{filas.map(({ movimiento: m, saldo: acumulado, indice }) => <tr key={m.id} className="hover:bg-slate-50/50"><td className="px-3 py-2 text-slate-400">{indice}</td><td className="px-3 py-2 whitespace-nowrap">{m.fecha}</td><td className="px-3 py-2">{m.clasificacion}</td><td className="px-3 py-2">{m.tercero || "—"}</td><td className="px-3 py-2">{m.actividad || "—"}</td><td className="max-w-56 truncate px-3 py-2" title={m.descripcion}>{m.descripcion}</td><td className="px-3 py-2 text-right text-emerald-700">{m.ingresos ? moneda(m.ingresos) : "—"}</td><td className="px-3 py-2 text-right text-rose-700">{m.egresos ? moneda(m.egresos) : "—"}</td><td className="px-3 py-2 text-right text-amber-700">{m.deudas ? moneda(m.deudas) : "—"}</td><td className="px-3 py-2 text-right font-semibold">{moneda(acumulado)}</td><td className="px-3 py-2">{m.facturaElectronica ? m.codigoFactura || "Sí" : "No"}</td><td className="max-w-48 truncate px-3 py-2" title={m.observaciones}>{m.observaciones || "—"}</td><td className="px-3 py-2"><button type="button" aria-label={`Eliminar movimiento ${m.descripcion}`} onClick={() => void eliminar(m)} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-3.5 w-3.5"/></button></td></tr>)}{!filas.length && <tr><td colSpan={13} className="px-3 py-10 text-center text-slate-400">{filtro === "Todos" ? "Aún no hay registros contables." : `No hay registros de ${filtro.toLowerCase()}.`}</td></tr>}</tbody><tfoot><tr className="border-t bg-slate-50 font-bold"><td colSpan={6} className="px-3 py-2.5">Totales visibles</td><td className="px-3 py-2.5 text-right text-emerald-700">{moneda(filas.reduce((s, f) => s + Number(f.movimiento.ingresos),0))}</td><td className="px-3 py-2.5 text-right text-rose-700">{moneda(filas.reduce((s, f) => s + Number(f.movimiento.egresos),0))}</td><td className="px-3 py-2.5 text-right text-amber-700">{moneda(filas.reduce((s, f) => s + Number(f.movimiento.deudas),0))}</td><td className="px-3 py-2.5 text-right">{filas.length ? moneda(filas[filas.length-1].saldo) : moneda(0)}</td><td colSpan={3}/></tr></tfoot></table></div>}
  </section>;
}

const input = "mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700 outline-none focus:border-orange-400";
function Campo({ etiqueta, clase, children }: { etiqueta: string; clase?: string; children: React.ReactNode }) {
  return <label className={`block text-[11px] font-semibold text-slate-600 ${clase ?? ""}`}>{etiqueta}{children}</label>;
}
function Tarjeta({ etiqueta, valor, color }: { etiqueta: string; valor: number; color: string }) {
  return <div className="rounded-md border border-slate-100 bg-slate-50/50 px-3 py-2"><span className="block text-[10px] font-medium text-slate-500">{etiqueta}</span><b className={`text-sm ${color}`}>{moneda(valor)}</b></div>;
}
