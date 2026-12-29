import { useCallback, useEffect, useMemo, useState } from "react";
import { Calculator, Download, Eye, FileWarning, Landmark, Receipt, Wallet } from "lucide-react";
import { api, type ContabilidadGeneralApi, type MovimientoGeneralApi } from "../../api/client";
import { CargandoModule, ErrorModule } from "../../components/DataState";
import { SectionHero } from "../../components/SectionHero";
import { SegmentedTabs } from "../../components/SegmentedTabs";
import { fmt } from "../../lib/format";

const campoCls =
  "rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none focus:border-[#F39200] focus:ring-2 focus:ring-[#F39200]/20";

const PESTANAS = [
  { id: "proyectos", label: "Por proyecto" },
  { id: "movimientos", label: "Todos los movimientos" },
  { id: "desembolsos", label: "Desembolsos y actas" },
];

const COMPONENTES = ["Material", "Equipo", "Mano de obra", "Transporte"];
const SOPORTES = ["Factura electrónica", "Cuenta de cobro", "Recibo de caja menor"];

/** Categoría legible de un movimiento: componente APU, indirecto, préstamo o sociedad. */
function categoria(m: MovimientoGeneralApi) {
  if (m.esPrestamo) return "Préstamo";
  if (m.clasificacion === "Inversión") return "Sociedad (aporte)";
  if (m.grupoApu) return `Ítem APU · ${m.grupoApu}`;
  if (m.claseLinea === "Indirecto" || m.clasificacion) return m.clasificacion || "Indirecto";
  return "—";
}

export function ContabilidadGeneralView({ onSelectProject }: { onSelectProject: (id: string, pestana?: string) => void }) {
  const [datos, setDatos] = useState<ContabilidadGeneralApi | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pestana, setPestana] = useState("proyectos");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [proyecto, setProyecto] = useState("");
  const [tipo, setTipo] = useState<"" | "Ingreso" | "Egreso">("");
  const [componente, setComponente] = useState("");
  const [soporte, setSoporte] = useState("");
  const [busqueda, setBusqueda] = useState("");

  const cargar = useCallback(async () => {
    setError(null);
    try {
      setDatos(await api.contabilidadGeneral({ desde: desde || undefined, hasta: hasta || undefined }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar la contabilidad.");
    }
  }, [desde, hasta]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const movimientos = useMemo(() => {
    if (!datos) return [];
    const texto = busqueda.trim().toLowerCase();
    return datos.movimientos.filter((m) => {
      if (proyecto && m.proyectoId !== proyecto) return false;
      if (tipo === "Ingreso" && !(m.ingresos > 0)) return false;
      if (tipo === "Egreso" && !(m.egresos > 0)) return false;
      if (componente && m.grupoApu !== componente) return false;
      if (soporte === "sin" && (m.facturaNombre || m.tipoSoporte)) return false;
      if (soporte && soporte !== "sin" && m.tipoSoporte !== soporte) return false;
      if (
        texto &&
        ![m.tercero, m.descripcion, m.actividad, m.clasificacion, m.codigoFactura, m.proyectoNombre, m.insumoApu]
          .join(" ")
          .toLowerCase()
          .includes(texto)
      )
        return false;
      return true;
    });
  }, [datos, proyecto, tipo, componente, soporte, busqueda]);

  const totales = useMemo(() => {
    const base = { ingresos: 0, egresos: 0, desembolsado: 0, sinSoporte: 0 };
    for (const p of datos?.proyectos ?? []) {
      if (proyecto && p.id !== proyecto) continue;
      base.ingresos += p.ingresos;
      base.egresos += p.egresos;
      base.desembolsado += p.desembolsado;
      base.sinSoporte += p.sinSoporte;
    }
    return { ...base, saldo: base.ingresos + base.desembolsado - base.egresos };
  }, [datos, proyecto]);

  async function exportar() {
    const XLSX = await import("xlsx-js-style");
    const filas = movimientos.map((m) => ({
      Fecha: m.fecha,
      Proyecto: `${m.proyectoId} · ${m.proyectoNombre}`,
      "N.º soporte": m.numeroSoporte ?? "",
      Tercero: m.tercero,
      Categoría: categoria(m),
      Actividad: m.actividad,
      Descripción: m.descripcion,
      Ingresos: m.ingresos,
      Egresos: m.egresos,
      Deudas: m.deudas,
      "Tipo de soporte": m.tipoSoporte || (m.facturaNombre ? "PDF adjunto" : "Sin soporte"),
      "Código factura": m.codigoFactura,
      Observaciones: m.observaciones,
    }));
    const libro = XLSX.utils.book_new();
    const hoja = XLSX.utils.json_to_sheet(filas);
    hoja["!cols"] = [10, 36, 10, 26, 22, 22, 36, 14, 14, 12, 20, 16, 30].map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(libro, hoja, "Movimientos");
    const resumen = XLSX.utils.json_to_sheet(
      (datos?.proyectos ?? []).map((p) => ({
        Proyecto: `${p.id} · ${p.nombre}`,
        Tipo: p.tipoContrato,
        Desembolsado: p.desembolsado,
        "Otros ingresos": p.ingresos,
        Egresos: p.egresos,
        Saldo: p.saldo,
        Movimientos: p.movimientos,
        "Egresos sin soporte": p.sinSoporte,
      })),
    );
    resumen["!cols"] = [40, 14, 16, 16, 16, 16, 12, 18].map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(libro, resumen, "Por proyecto");
    XLSX.writeFile(libro, `Contabilidad general ${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  if (error) return <ErrorModule mensaje={error} onRetry={() => void cargar()} />;
  if (!datos) return <CargandoModule mensaje="Cargando la contabilidad de todos los proyectos…" />;

  return (
    <div className="space-y-5">
      <SectionHero
        eyebrow="Contabilidad"
        icon={Calculator}
        title="Contabilidad general"
        subtitle="Toda la contabilidad de obra de todos los proyectos: movimientos, soportes, desembolsos y saldos."
        actions={
          <button
            type="button"
            onClick={() => void exportar()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#F39200] px-4 py-2 text-sm font-semibold text-[#1B1B1B] hover:bg-[#FFAA2B]"
          >
            <Download className="h-4 w-4" /> Exportar a Excel
          </button>
        }
        kpis={[
          { label: "Desembolsado", value: fmt(totales.desembolsado), icon: Landmark },
          { label: "Otros ingresos", value: fmt(totales.ingresos), icon: Wallet },
          { label: "Egresos", value: fmt(totales.egresos), icon: Receipt },
          { label: "Saldo", value: fmt(totales.saldo), icon: Calculator },
          { label: "Egresos sin soporte", value: totales.sinSoporte, icon: FileWarning },
        ]}
      />

      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        <label className="space-y-1 text-[11px] font-semibold text-slate-500">
          Proyecto
          <select value={proyecto} onChange={(e) => setProyecto(e.target.value)} className={`${campoCls} block min-w-[200px]`}>
            <option value="">Todos los proyectos</option>
            {datos.proyectos.map((p) => (
              <option key={p.id} value={p.id}>{p.id} · {p.nombre}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-[11px] font-semibold text-slate-500">
          Desde
          <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className={`${campoCls} block`} />
        </label>
        <label className="space-y-1 text-[11px] font-semibold text-slate-500">
          Hasta
          <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} className={`${campoCls} block`} />
        </label>
        {pestana === "movimientos" && (
          <>
            <label className="space-y-1 text-[11px] font-semibold text-slate-500">
              Tipo
              <select value={tipo} onChange={(e) => setTipo(e.target.value as typeof tipo)} className={`${campoCls} block`}>
                <option value="">Ingresos y egresos</option>
                <option value="Ingreso">Solo ingresos</option>
                <option value="Egreso">Solo egresos</option>
              </select>
            </label>
            <label className="space-y-1 text-[11px] font-semibold text-slate-500">
              Componente
              <select value={componente} onChange={(e) => setComponente(e.target.value)} className={`${campoCls} block`}>
                <option value="">Todos</option>
                {COMPONENTES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label className="space-y-1 text-[11px] font-semibold text-slate-500">
              Soporte
              <select value={soporte} onChange={(e) => setSoporte(e.target.value)} className={`${campoCls} block`}>
                <option value="">Todos</option>
                <option value="sin">Sin soporte</option>
                {SOPORTES.map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
            <label className="min-w-[180px] flex-1 space-y-1 text-[11px] font-semibold text-slate-500">
              Buscar
              <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Tercero, descripción, factura…" className={`${campoCls} block w-full`} />
            </label>
          </>
        )}
      </div>

      <SegmentedTabs tabs={PESTANAS} value={pestana} onChange={setPestana} ariaLabel="Vistas de la contabilidad general" />

      {pestana === "proyectos" && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[820px] text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-400">
                <th className="px-3 py-2">Proyecto</th>
                <th className="px-3 py-2">Tipo</th>
                <th className="px-3 py-2 text-right">Desembolsado</th>
                <th className="px-3 py-2 text-right">Otros ingresos</th>
                <th className="px-3 py-2 text-right">Egresos</th>
                <th className="px-3 py-2 text-right">Saldo</th>
                <th className="px-3 py-2 text-right">Movimientos</th>
                <th className="px-3 py-2 text-right">Sin soporte</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {datos.proyectos
                .filter((p) => !proyecto || p.id === proyecto)
                .map((p) => (
                  <tr key={p.id} className="border-b border-slate-100 hover:bg-orange-50/40">
                    <td className="px-3 py-2">
                      <span className="block font-mono text-[10px] text-slate-400">{p.id}</span>
                      <span className="font-semibold text-slate-700">{p.nombre}</span>
                    </td>
                    <td className="px-3 py-2 text-slate-500">{p.tipoContrato}</td>
                    <td className="px-3 py-2 text-right">{fmt(p.desembolsado)}</td>
                    <td className="px-3 py-2 text-right">{fmt(p.ingresos)}</td>
                    <td className="px-3 py-2 text-right text-red-700">{fmt(p.egresos)}</td>
                    <td className={`px-3 py-2 text-right font-bold ${p.saldo < 0 ? "text-red-700" : "text-emerald-700"}`}>{fmt(p.saldo)}</td>
                    <td className="px-3 py-2 text-right">{p.movimientos}</td>
                    <td className={`px-3 py-2 text-right font-semibold ${p.sinSoporte ? "text-amber-700" : "text-slate-300"}`}>{p.sinSoporte}</td>
                    <td className="px-3 py-2 text-right">
                      <div className="inline-flex gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setProyecto(p.id);
                            setPestana("movimientos");
                          }}
                          className="rounded-md border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-600 hover:border-[#F39200]"
                        >
                          Ver movimientos
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectProject(p.id, "presupuesto")}
                          className="rounded-md bg-[#C2410C] px-2 py-1 text-[10px] font-semibold text-white hover:bg-[#9A3412]"
                        >
                          Registrar
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}

      {pestana === "movimientos" && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[1000px] text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-400">
                <th className="px-3 py-2">Fecha</th>
                <th className="px-3 py-2">Proyecto</th>
                <th className="px-3 py-2">N.º</th>
                <th className="px-3 py-2">Tercero</th>
                <th className="px-3 py-2">Categoría</th>
                <th className="px-3 py-2">Descripción</th>
                <th className="px-3 py-2 text-right">Ingreso</th>
                <th className="px-3 py-2 text-right">Egreso</th>
                <th className="px-3 py-2">Soporte</th>
              </tr>
            </thead>
            <tbody>
              {movimientos.map((m) => (
                <tr key={m.id} className="border-b border-slate-100 align-top">
                  <td className="px-3 py-2 font-mono text-slate-500">{m.fecha}</td>
                  <td className="px-3 py-2">
                    <button type="button" onClick={() => onSelectProject(m.proyectoId, "presupuesto")} className="text-left font-semibold text-slate-700 hover:text-[#C2410C]">
                      {m.proyectoNombre}
                    </button>
                  </td>
                  <td className="px-3 py-2 text-slate-500">{m.numeroSoporte ?? "—"}</td>
                  <td className="px-3 py-2">{m.tercero || "—"}</td>
                  <td className="px-3 py-2">{categoria(m)}</td>
                  <td className="px-3 py-2 text-slate-600">{m.descripcion || m.actividad || "—"}</td>
                  <td className="px-3 py-2 text-right text-emerald-700">{m.ingresos ? fmt(m.ingresos) : ""}</td>
                  <td className="px-3 py-2 text-right text-red-700">{m.egresos ? fmt(m.egresos) : ""}</td>
                  <td className="px-3 py-2">
                    {m.facturaNombre ? (
                      <a
                        href={api.facturaMovimientoUrl(m.proyectoId, m.id)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-[#C2410C] hover:underline"
                      >
                        <Eye className="h-3.5 w-3.5" /> {m.tipoSoporte || "PDF"}
                      </a>
                    ) : m.tipoSoporte ? (
                      <span className="text-slate-500">{m.tipoSoporte} (sin PDF)</span>
                    ) : m.egresos > 0 ? (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">Sin soporte</span>
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {movimientos.length === 0 && <p className="px-3 py-8 text-center text-xs text-slate-400">No hay movimientos con estos filtros.</p>}
          <p className="border-t border-slate-100 px-3 py-2 text-[11px] text-slate-500">
            {movimientos.length} movimientos · Ingresos {fmt(movimientos.reduce((s, m) => s + m.ingresos, 0))} · Egresos{" "}
            {fmt(movimientos.reduce((s, m) => s + m.egresos, 0))}
          </p>
        </div>
      )}

      {pestana === "desembolsos" && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[700px] text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-400">
                <th className="px-3 py-2">Fecha</th>
                <th className="px-3 py-2">Proyecto</th>
                <th className="px-3 py-2">Clase</th>
                <th className="px-3 py-2">N.º acta</th>
                <th className="px-3 py-2">Concepto</th>
                <th className="px-3 py-2 text-right">Valor</th>
              </tr>
            </thead>
            <tbody>
              {datos.desembolsos
                .filter((d) => !proyecto || d.proyectoId === proyecto)
                .map((d) => (
                  <tr key={d.id} className="border-b border-slate-100">
                    <td className="px-3 py-2 font-mono text-slate-500">{d.fecha}</td>
                    <td className="px-3 py-2 font-semibold text-slate-700">{d.proyectoNombre}</td>
                    <td className="px-3 py-2">{d.clase}</td>
                    <td className="px-3 py-2">{d.numeroActa || "—"}</td>
                    <td className="px-3 py-2">{d.concepto}</td>
                    <td className="px-3 py-2 text-right font-semibold">{fmt(d.valor)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
