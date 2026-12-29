import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Download, FileText, Paperclip, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { api, type InsumoProyectoApi, type LineaPresupuestoApi, type MovimientoContabilidadObraApi, type NuevoMovimientoContabilidadObra } from "../../api/client";
import { fmt } from "../../lib/format";
import type { Desembolso, Project } from "../../types";
import { descargarContabilidadObra } from "./exportarContabilidadObra";
import { SociedadObra } from "./SociedadObra";
import { CATEGORIAS_POR_CLASE, clasesPermitidas, etiquetaLinea, OTRAS_CLASIFICACIONES, TIPOS_LINEA, type TipoLineaMovimiento } from "./clasificacionApu";

const CLASIFICACIONES = OTRAS_CLASIFICACIONES;
const fechaLocal = () => {
  const fecha = new Date();
  return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, "0")}-${String(fecha.getDate()).padStart(2, "0")}`;
};
const moneda = (valor: number) => fmt(Number(valor) || 0);

const GRUPOS_APU = ["Material", "Equipo", "Mano de obra", "Transporte"] as const;

const PREFIJO_DESEMBOLSO = "desembolso-";

export function ContabilidadObra({ proyecto, onShowToast, lineaPresupuesto, onCerrarMovimientoVinculado, pestanaDesembolsos, desembolsos = [] }: { proyecto: Project; onShowToast: (mensaje: string) => void; lineaPresupuesto: LineaPresupuestoApi | null; onCerrarMovimientoVinculado: () => void; pestanaDesembolsos?: ReactNode; desembolsos?: Desembolso[] }) {
  const [movimientos, setMovimientos] = useState<MovimientoContabilidadObraApi[]>([]);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [descargando, setDescargando] = useState(false);
  const [error, setError] = useState("");
  const [mostrarFormulario, setMostrarFormulario] = useState(false);
  const [filtro, setFiltro] = useState<"Todos" | "Material" | "Equipo" | "Mano de obra" | "Transporte" | "Préstamos" | "Sociedad" | "Desembolsos y actas">("Todos");
  const [fecha, setFecha] = useState(fechaLocal);
  const [clasificacion, setClasificacion] = useState(CLASIFICACIONES[0]);
  const [tercero, setTercero] = useState("");
  const [actividad, setActividad] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [ingresos, setIngresos] = useState("");
  const [egresos, setEgresos] = useState("");
  const [deudas, setDeudas] = useState("");
  const [tipoSoporte, setTipoSoporte] = useState<NonNullable<MovimientoContabilidadObraApi["tipoSoporte"]>>("");
  // Cambia la "key" del selector de archivo para vaciarlo después de cada guardado.
  const [claveArchivo, setClaveArchivo] = useState(0);
  const [codigoFactura, setCodigoFactura] = useState("");
  const [observaciones, setObservaciones] = useState("");
  const [esPrestamo, setEsPrestamo] = useState(false);
  const [cargo, setCargo] = useState("");
  const [periodo, setPeriodo] = useState("");
  const [descripcionLaboral, setDescripcionLaboral] = useState("");
  const [fechaInicio, setFechaInicio] = useState("");
  const [fechaFin, setFechaFin] = useState("");
  const [pagoExtra, setPagoExtra] = useState("");
  const [lineaPresupuestoId, setLineaPresupuestoIdBase] = useState<string | null>(null);
  // Componente del APU (Material, Equipo, Mano de obra, Transporte) y el insumo dentro del ítem elegido.
  const [grupoApu, setGrupoApu] = useState<MovimientoContabilidadObraApi["grupoApu"]>(null);
  const [insumoApu, setInsumoApu] = useState("");
  const [insumosProyecto, setInsumosProyecto] = useState<InsumoProyectoApi[] | null>(null);
  const setLineaPresupuestoId = (id: string | null) => {
    if (id !== lineaPresupuestoId) { setGrupoApu(null); setInsumoApu(""); }
    setLineaPresupuestoIdBase(id);
  };
  const [editandoId, setEditandoId] = useState<string | null>(null);
  // PDF de la factura: se sube después de guardar el movimiento (necesita su id).
  const [archivoFactura, setArchivoFactura] = useState<File | null>(null);
  const [subiendoFactura, setSubiendoFactura] = useState<string | null>(null);
  const movimientoEditado = movimientos.find((m) => m.id === editandoId) ?? null;
  const numeroSoporte = (n: number | null | undefined) => (n ? `N.º ${String(n).padStart(4, "0")}` : "");
  const subirFactura = async (movimientoId: string, archivo: File) => {
    if (!archivo.name.toLowerCase().endsWith(".pdf")) { setError("La factura debe ser un archivo PDF."); return false; }
    if (archivo.size > 4 * 1024 * 1024) { setError("El PDF supera el límite de 4 MB."); return false; }
    setSubiendoFactura(movimientoId);
    try {
      const { facturaNombre } = await api.subirFacturaMovimiento(proyecto.id, movimientoId, archivo);
      setMovimientos((actuales) => actuales.map((m) => (m.id === movimientoId ? { ...m, facturaNombre } : m)));
      return true;
    } catch (e) {
      setError(e instanceof Error ? `El movimiento se guardó, pero la factura no: ${e.message}` : "No se pudo subir la factura.");
      return false;
    } finally {
      setSubiendoFactura(null);
    }
  };
  const quitarFactura = async (movimiento: MovimientoContabilidadObraApi) => {
    if (!window.confirm(`¿Quitar el PDF de la factura del movimiento ${numeroSoporte(movimiento.numeroSoporte)}?`)) return;
    try {
      await api.quitarFacturaMovimiento(proyecto.id, movimiento.id);
      setMovimientos((actuales) => actuales.map((m) => (m.id === movimiento.id ? { ...m, facturaNombre: null } : m)));
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo quitar la factura."); }
  };
  // Líneas del presupuesto contractual: la clasificación del movimiento se hace como allá,
  // primero el tipo de línea (Ítem APU / Indirecto / Otro) y luego la partida.
  const [lineasPresupuesto, setLineasPresupuesto] = useState<LineaPresupuestoApi[]>([]);
  // Mismos tipos de línea que el presupuesto según el contrato (obra: ítems e indirectos; interventoría/consultoría: indirectos y otros).
  const clasesContrato = useMemo(() => clasesPermitidas(proyecto.tipoContrato), [proyecto.tipoContrato]);
  const tiposDisponibles = TIPOS_LINEA.filter((t) => t.valor === "General" || clasesContrato.includes(t.valor));
  const [tipoLinea, setTipoLinea] = useState<TipoLineaMovimiento>(clasesContrato[0]);
  const lineasDelTipo = useMemo(() => lineasPresupuesto.filter((l) => l.clase === tipoLinea), [lineasPresupuesto, tipoLinea]);
  // Indirectos y otros se clasifican por categoría (como en el presupuesto); la partida es opcional.
  const categoriasDelTipo = tipoLinea === "Indirecto" || tipoLinea === "Otro" ? CATEGORIAS_POR_CLASE[tipoLinea] : [];
  const lineasDeCategoria = lineasDelTipo.filter((l) => !categoriasDelTipo.length || l.categoria === clasificacion);
  const lineaElegida = lineasPresupuesto.find((l) => l.id === lineaPresupuestoId) ?? null;
  useEffect(() => {
    if (tipoLinea !== "Item" || insumosProyecto !== null) return;
    api.insumosPresupuestoApu(proyecto.id).then(({ insumos }) => setInsumosProyecto(insumos)).catch(() => setInsumosProyecto([]));
  }, [tipoLinea, insumosProyecto, proyecto.id]);
  const insumosLinea = useMemo(
    () => (insumosProyecto ?? []).filter((i) => lineaElegida && (i.lineaId ? i.lineaId === lineaElegida.id : i.itemCodigo === lineaElegida.codigo && i.itemDescripcion === lineaElegida.descripcion)),
    [insumosProyecto, lineaElegida],
  );
  const presupuestoGrupo = (grupo: string) => insumosLinea.filter((i) => i.tipo === grupo).reduce((s, i) => s + Math.round(i.rendimiento * i.itemCantidad * i.valorUnitario), 0);
  const cargarLineas = useCallback(async () => {
    try { const datos = await api.presupuestoContractual(proyecto.id); setLineasPresupuesto(datos.lineas); }
    catch { /* el formulario sigue funcionando con las clasificaciones generales */ }
  }, [proyecto.id]);
  useEffect(() => { void cargarLineas(); }, [cargarLineas]);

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
    setEditandoId(null);
    setLineaPresupuestoId(lineaPresupuesto.id);
    setTipoLinea(lineaPresupuesto.clase);
    setClasificacion(lineaPresupuesto.clase === "Item" ? etiquetaLinea(lineaPresupuesto) : lineaPresupuesto.categoria || "Otros");
    setMostrarFormulario(true);
    void cargarLineas();
  }, [lineaPresupuesto, cargarLineas]);
  useEffect(() => {
    const temporizador = window.setInterval(() => { if (document.visibilityState === "visible") void cargar(false); }, 30_000);
    return () => window.clearInterval(temporizador);
  }, [cargar]);

  // Los desembolsos de la entidad entran como ingresos de la contabilidad (se registran una sola vez,
  // en la pestaña "Desembolsos y actas"). Las actas parciales son cobros: no suman como dinero recibido.
  const ingresosEntidad = useMemo<MovimientoContabilidadObraApi[]>(() => desembolsos.filter((d) => d.clase === "Desembolso").map((d) => ({
    id: `${PREFIJO_DESEMBOLSO}${d.id}`, fecha: d.fecha.slice(0, 10), clasificacion: "Desembolso de la entidad", tercero: proyecto.entidadContratante || "Entidad contratante",
    actividad: "Desembolso", descripcion: d.concepto, ingresos: d.valor, egresos: 0, deudas: 0, facturaElectronica: false, codigoFactura: "",
    observaciones: "Registrado en Desembolsos y actas", esPrestamo: false, cargo: "", periodo: "", descripcionLaboral: "", fechaInicio: null, fechaFin: null,
    pagoExtra: 0, lineaPresupuestoId: null, grupoApu: null, insumoApu: "",
  })), [desembolsos, proyecto.entidadContratante]);
  const todosMovimientos = useMemo(() => [...movimientos, ...ingresosEntidad], [movimientos, ingresosEntidad]);
  const ordenados = useMemo(() => [...todosMovimientos].sort((a, b) => a.fecha.localeCompare(b.fecha)), [todosMovimientos]);
  let saldoAcumulado = 0;
  const conSaldo = ordenados.map((movimiento, indice) => {
    saldoAcumulado += Number(movimiento.ingresos) - Number(movimiento.egresos);
    return { movimiento, saldo: saldoAcumulado, indice: indice + 1 };
  });
  // Componentes: el grupo del APU elegido o, en movimientos anteriores, la clasificación equivalente.
  const ANTERIORES: Record<string, string> = { material: "Material", "mano de obra": "Mano de obra", maquinaria: "Equipo", equipos: "Equipo", "herramienta menor": "Equipo" };
  const componenteDe = (m: MovimientoContabilidadObraApi) => m.grupoApu ?? ANTERIORES[m.clasificacion.toLowerCase()] ?? null;
  const filas = conSaldo.filter(({ movimiento: m }) => {
    if (filtro === "Todos") return true;
    if (filtro === "Préstamos") return m.esPrestamo;
    if (filtro === "Transporte") return componenteDe(m) === "Transporte" || m.clasificacion === "Transporte";
    return componenteDe(m) === filtro;
  });
  const totalIngresos = todosMovimientos.reduce((s, m) => s + Number(m.ingresos), 0);
  const totalEgresos = todosMovimientos.reduce((s, m) => s + Number(m.egresos), 0);
  const totalDeudas = todosMovimientos.reduce((s, m) => s + Number(m.deudas), 0);

  const reiniciar = () => {
    setFecha(fechaLocal()); setClasificacion(CLASIFICACIONES[0]); setTercero(""); setActividad(""); setDescripcion("");
    setIngresos(""); setEgresos(""); setDeudas(""); setTipoSoporte(""); setCodigoFactura(""); setObservaciones(""); setClaveArchivo((n) => n + 1);
    setEsPrestamo(false); setCargo(""); setPeriodo(""); setDescripcionLaboral(""); setFechaInicio(""); setFechaFin(""); setPagoExtra("");
    setLineaPresupuestoId(null); setEditandoId(null); setTipoLinea(clasesContrato[0]); setGrupoApu(null); setInsumoApu(""); setArchivoFactura(null);
  };
  const editar = (m: MovimientoContabilidadObraApi) => {
    setEditandoId(m.id); setFecha(m.fecha); setClasificacion(m.clasificacion); setTercero(m.tercero); setActividad(m.actividad);
    setDescripcion(m.descripcion); setIngresos(m.ingresos ? String(m.ingresos) : ""); setEgresos(m.egresos ? String(m.egresos) : "");
    setDeudas(m.deudas ? String(m.deudas) : ""); setTipoSoporte(m.tipoSoporte || (m.facturaElectronica ? "Factura electrónica" : "")); setCodigoFactura(m.codigoFactura); setClaveArchivo((n) => n + 1);
    setObservaciones(m.observaciones); setEsPrestamo(m.esPrestamo); setCargo(m.cargo); setPeriodo(m.periodo);
    setDescripcionLaboral(m.descripcionLaboral); setFechaInicio(m.fechaInicio ?? ""); setFechaFin(m.fechaFin ?? "");
    setPagoExtra(m.pagoExtra ? String(m.pagoExtra) : ""); setLineaPresupuestoIdBase(m.lineaPresupuestoId ?? null);
    setGrupoApu(m.grupoApu ?? null); setInsumoApu(m.insumoApu ?? ""); setArchivoFactura(null);
    const claseCategoria = (["Indirecto", "Otro"] as const).find((c) => clasesContrato.includes(c) && CATEGORIAS_POR_CLASE[c].includes(m.clasificacion) && !CLASIFICACIONES.includes(m.clasificacion));
    // Movimientos anteriores con clasificaciones de costo directo se abren como Ítem APU con su componente.
    const DIRECTOS: Record<string, MovimientoContabilidadObraApi["grupoApu"]> = { material: "Material", "mano de obra": "Mano de obra", maquinaria: "Equipo", equipos: "Equipo", "herramienta menor": "Equipo" };
    const grupoAnterior = !m.lineaPresupuestoId && !m.grupoApu && clasesContrato.includes("Item") ? DIRECTOS[m.clasificacion.toLowerCase()] ?? null : null;
    if (grupoAnterior) setGrupoApu(grupoAnterior);
    setTipoLinea(m.lineaPresupuestoId ? lineasPresupuesto.find((l) => l.id === m.lineaPresupuestoId)?.clase ?? clasesContrato[0] : m.grupoApu || grupoAnterior ? "Item" : claseCategoria ?? "General");
    setError(""); setMostrarFormulario(true); void cargarLineas();
  };
  // Si el movimiento editado apunta a una línea que llegó después, se ajusta el tipo mostrado.
  useEffect(() => {
    if (lineaElegida && lineaElegida.clase !== tipoLinea) setTipoLinea(lineaElegida.clase);
  }, [lineaElegida, tipoLinea, lineasPresupuesto, editandoId, clasesContrato]);
  const cambiarTipoLinea = (tipo: TipoLineaMovimiento) => {
    setTipoLinea(tipo);
    if (tipo === "General") {
      setLineaPresupuestoId(null);
      const valor = CLASIFICACIONES.includes(clasificacion) ? clasificacion : CLASIFICACIONES[0];
      setClasificacion(valor);
      setEsPrestamo(valor === "Préstamo");
      return;
    }
    if (tipo === "Indirecto" || tipo === "Otro") {
      setLineaPresupuestoId(null);
      setClasificacion(CATEGORIAS_POR_CLASE[tipo].includes(clasificacion) ? clasificacion : CATEGORIAS_POR_CLASE[tipo][0]);
      return;
    }
    setLineaPresupuestoId(null);
    setClasificacion("");
  };
  const elegirCategoria = (categoria: string) => {
    setClasificacion(categoria);
    if (lineaElegida && lineaElegida.categoria !== categoria) setLineaPresupuestoId(null);
  };
  const elegirPartida = (valor: string) => {
    if (tipoLinea === "General") { setLineaPresupuestoId(null); setClasificacion(valor); setEsPrestamo(valor === "Préstamo"); return; }
    if (categoriasDelTipo.length) { setLineaPresupuestoId(valor || null); return; } // la clasificación sigue siendo la categoría
    const linea = lineasPresupuesto.find((l) => l.id === valor);
    setLineaPresupuestoId(linea?.id ?? null);
    setClasificacion(linea ? etiquetaLinea(linea) : grupoApu ?? "");
  };
  const guardar = async (evento: FormEvent) => {
    evento.preventDefault();
    const numero = (valor: string) => Math.round(Number(valor) || 0);
    const ingreso = numero(ingresos), egreso = numero(egresos), deuda = numero(deudas);
    if (ingreso <= 0 && egreso <= 0 && deuda <= 0) { setError("Registra un ingreso, egreso o deuda mayor que cero."); return; }
    if (tipoLinea === "Item" && !lineaPresupuestoId && !grupoApu) { setError("Elige la partida del presupuesto o el componente (Material, Equipo, Mano de obra o Transporte)."); return; }
    setGuardando(true); setError("");
    const datos: NuevoMovimientoContabilidadObra = {
      fecha, clasificacion, tercero: tercero.trim(), actividad: actividad.trim(), descripcion: descripcion.trim(),
      ingresos: ingreso, egresos: egreso, deudas: deuda, facturaElectronica: tipoSoporte === "Factura electrónica", tipoSoporte, codigoFactura: codigoFactura.trim(),
      observaciones: observaciones.trim(), esPrestamo, cargo: cargo.trim(), periodo: periodo.trim(),
      descripcionLaboral: descripcionLaboral.trim(), fechaInicio: fechaInicio || null, fechaFin: fechaFin || null, pagoExtra: numero(pagoExtra),
      lineaPresupuestoId,
      grupoApu: tipoLinea === "Item" ? grupoApu : null,
      insumoApu: tipoLinea === "Item" && lineaPresupuestoId && grupoApu ? insumoApu : "",
    };
    const linea = lineasPresupuesto.find((l) => l.id === lineaPresupuestoId);
    const vinculo = { lineaPresupuestoId, lineaPresupuestoCodigo: linea?.codigo ?? null, lineaPresupuestoDescripcion: linea?.descripcion ?? null };
    try {
      let guardadoId: string;
      if (editandoId) {
        const { movimiento } = await api.actualizarMovimientoContabilidadObra(proyecto.id, editandoId, datos);
        setMovimientos((actuales) => actuales.map((m) => (m.id === editandoId ? { ...movimiento, ...vinculo } : m)));
        guardadoId = movimiento.id;
      } else {
        const { movimiento } = await api.crearMovimientoContabilidadObra(proyecto.id, datos);
        setMovimientos((actuales) => [...actuales, { ...movimiento, ...vinculo }]);
        guardadoId = movimiento.id;
      }
      if (archivoFactura && !(await subirFactura(guardadoId, archivoFactura))) return;
      const eraEdicion = Boolean(editandoId);
      if (lineaPresupuesto) onCerrarMovimientoVinculado();
      if (eraEdicion) {
        setMostrarFormulario(false); reiniciar();
        onShowToast("Movimiento actualizado.");
      } else {
        // Limpieza automática: el formulario queda vacío y abierto para registrar la siguiente factura
        // (se conservan la fecha y el tipo de línea, que suelen repetirse).
        const fechaAnterior = fecha, tipoAnterior = tipoLinea, clasificacionAnterior = clasificacion;
        reiniciar();
        setFecha(fechaAnterior); setTipoLinea(tipoAnterior);
        setClasificacion(tipoAnterior === "Item" ? "" : clasificacionAnterior);
        onShowToast("Movimiento guardado. El formulario quedó limpio para registrar otro.");
      }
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
    try {
      const [{ insumos }, { lineas }] = await Promise.all([api.insumosPresupuestoApu(proyecto.id), api.presupuestoContractual(proyecto.id)]);
      await descargarContabilidadObra(proyecto, ordenados, insumos, lineas);
      onShowToast(`Libro ADM-DOC-012 descargado con los movimientos y ${insumos.length} insumo(s) en la hoja Presupuesto APU.`);
    }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudo generar el libro de contabilidad."); }
    finally { setDescargando(false); }
  };
  const cerrarFormulario = () => {
    setMostrarFormulario(false);
    if (lineaPresupuesto) onCerrarMovimientoVinculado();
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
      <div className="flex items-start justify-between gap-3"><div><h4 className="text-sm font-bold text-slate-800">{editandoId ? "Editar movimiento" : "Registrar movimiento"}</h4><p className="mt-1 text-[11px] text-slate-500">Costos directos → Ítem APU (material, equipo, mano de obra, transporte). Costos indirectos → Indirecto (profesionales, impuestos, pólizas, PMT, SST, caja menor…). Aportes y préstamos → Movimiento de la sociedad. La partida del presupuesto es opcional y solo aparece cuando el presupuesto tiene líneas de ese tipo. Los demás campos se llenan a mano.</p></div><button type="button" onClick={cerrarFormulario} className="rounded-md border px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">Cerrar</button></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Campo etiqueta="Fecha"><input required type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={input}/></Campo>
        <Campo etiqueta="Tipo de línea"><select value={tipoLinea} onChange={(e) => cambiarTipoLinea(e.target.value as TipoLineaMovimiento)} className={input}>
          {[...tiposDisponibles, ...TIPOS_LINEA.filter((t) => t.valor === tipoLinea && !tiposDisponibles.includes(t))].map((t) => <option key={t.valor} value={t.valor}>{t.etiqueta}</option>)}
        </select></Campo>
        {categoriasDelTipo.length > 0 && (
          <Campo etiqueta="Categoría"><select value={clasificacion} onChange={(e) => elegirCategoria(e.target.value)} className={input}>
            {categoriasDelTipo.map((c) => <option key={c} value={c}>{c}</option>)}
          </select></Campo>
        )}
        {tipoLinea === "General" && (
          <Campo etiqueta="Movimiento" clase="sm:col-span-2"><select value={clasificacion} onChange={(e) => elegirPartida(e.target.value)} className={input}>
            <option value="Inversión">Inversión · aporte de socio</option>
            <option value="Préstamo">Préstamo</option>
            {!CLASIFICACIONES.includes(clasificacion) && clasificacion && <option value={clasificacion}>{clasificacion} (clasificación anterior)</option>}
          </select></Campo>
        )}
        {/* La partida sale del presupuesto contractual: solo aparece si hay líneas de ese tipo (y categoría). */}
        {categoriasDelTipo.length > 0 && lineasDeCategoria.length > 0 && (
          <Campo etiqueta="Partida del presupuesto (opcional)"><select value={lineaPresupuestoId ?? ""} onChange={(e) => elegirPartida(e.target.value)} className={input}>
            <option value="">Sin partida · solo la categoría</option>
            {lineasDeCategoria.map((l) => <option key={l.id} value={l.id}>{etiquetaLinea(l)} — {moneda(l.valorTotal)}</option>)}
          </select></Campo>
        )}
        {tipoLinea === "Item" && lineasDelTipo.length > 0 && (
          <Campo etiqueta="Ítem del presupuesto (opcional)" clase="sm:col-span-2"><select value={lineaPresupuestoId ?? ""} onChange={(e) => elegirPartida(e.target.value)} className={input}>
            <option value="">Sin ítem · solo el componente</option>
            {lineasDelTipo.map((l) => <option key={l.id} value={l.id}>{etiquetaLinea(l)} — {moneda(l.valorTotal)}</option>)}
          </select>
          {lineaElegida && <span className="mt-1 block text-[10px] text-slate-500">{lineaElegida.unidad ? `${lineaElegida.cantidad} ${lineaElegida.unidad} · ` : ""}presupuestado {moneda(lineaElegida.valorTotal)}</span>}
          </Campo>
        )}
        {tipoLinea === "Item" && (
          <div className="sm:col-span-2 lg:col-span-4">
            <span className="text-xs font-semibold text-slate-600">Componente del APU</span>
            <div className="mt-1.5 grid gap-2 sm:grid-cols-4">
              {GRUPOS_APU.map((grupo) => {
                const presupuestado = presupuestoGrupo(grupo);
                const activo = grupoApu === grupo;
                return (
                  <button key={grupo} type="button" aria-pressed={activo} onClick={() => { const nuevo = activo ? null : grupo; setGrupoApu(nuevo); setInsumoApu(""); if (!lineaElegida) setClasificacion(nuevo ?? ""); }}
                    className={`rounded-lg border px-3 py-2 text-left transition ${activo ? "border-orange-400 bg-orange-50 ring-2 ring-orange-200" : "border-slate-200 bg-white hover:bg-slate-50"}`}>
                    <span className="block text-xs font-bold text-slate-800">{grupo}</span>
                    <span className="block text-[10px] text-slate-500">{!lineaElegida ? "Costo directo" : presupuestado ? `APU: ${moneda(presupuestado)}` : insumosProyecto === null ? "Cargando…" : "Sin insumos en el APU"}</span>
                  </button>
                );
              })}
            </div>
            {grupoApu && lineaElegida && (
              <label className="mt-2 block text-xs font-semibold text-slate-600">Insumo de {grupoApu.toLowerCase()} (opcional)
                <select value={insumoApu} onChange={(e) => setInsumoApu(e.target.value)} className={input}>
                  <option value="">Todo el componente · {grupoApu}</option>
                  {insumosLinea.filter((i) => i.tipo === grupoApu).map((i, n) => <option key={`${i.descripcion}-${n}`} value={i.descripcion}>{i.descripcion}{i.unidad ? ` (${i.unidad})` : ""} — {moneda(Math.round(i.rendimiento * i.itemCantidad * i.valorUnitario))}</option>)}
                  {insumoApu && !insumosLinea.some((i) => i.tipo === grupoApu && i.descripcion === insumoApu) && <option value={insumoApu}>{insumoApu}</option>}
                </select>
              </label>
            )}
          </div>
        )}
        <Campo etiqueta="Involucrado / proveedor"><input value={tercero} onChange={(e) => setTercero(e.target.value)} maxLength={240} className={input}/></Campo>
        <Campo etiqueta="Actividad"><input value={actividad} onChange={(e) => setActividad(e.target.value)} maxLength={240} className={input}/></Campo>
        <Campo etiqueta="Descripción (opcional)" clase="sm:col-span-2"><input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={1000} className={input}/></Campo>
        <Campo etiqueta="Ingresos"><input type="number" min="0" step="1" value={ingresos} onChange={(e) => setIngresos(e.target.value)} className={input}/></Campo>
        <Campo etiqueta="Egresos"><input type="number" min="0" step="1" value={egresos} onChange={(e) => setEgresos(e.target.value)} className={input}/></Campo>
        <Campo etiqueta="Deudas"><input type="number" min="0" step="1" value={deudas} onChange={(e) => setDeudas(e.target.value)} className={input}/></Campo>
        <div className="sm:col-span-2 lg:col-span-4">
          <span className="text-xs font-semibold text-slate-600">Tipo de soporte</span>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {(["", "Factura electrónica", "Cuenta de cobro", "Recibo de caja menor"] as const).map((tipo) => (
              <button key={tipo || "ninguno"} type="button" aria-pressed={tipoSoporte === tipo} onClick={() => { setTipoSoporte(tipo); }}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${tipoSoporte === tipo ? "border-orange-400 bg-orange-50 text-orange-800 ring-2 ring-orange-200" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>
                {tipo || "Sin soporte"}
              </button>
            ))}
          </div>
        </div>
        <Campo etiqueta={tipoSoporte === "Cuenta de cobro" ? "N.º de la cuenta de cobro" : tipoSoporte === "Recibo de caja menor" ? "N.º del recibo" : "Código de factura (del proveedor)"}><input value={codigoFactura} onChange={(e) => setCodigoFactura(e.target.value)} maxLength={120} className={input}/>
          <span className="mt-1 block text-[10px] text-slate-500">N.º de soporte: <b>{movimientoEditado?.numeroSoporte ? numeroSoporte(movimientoEditado.numeroSoporte) : "se asigna automáticamente al guardar"}</b></span>
        </Campo>
        <Campo etiqueta={`${tipoSoporte || "Soporte"} (PDF)`}>
          <input key={claveArchivo} type="file" accept="application/pdf,.pdf" onChange={(e) => setArchivoFactura(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-xs text-slate-600 file:mr-2 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-slate-700 hover:file:bg-slate-200"/>
          <span className="mt-1 block text-[10px] text-slate-500">{archivoFactura ? `Se subirá: ${archivoFactura.name}` : movimientoEditado?.facturaNombre ? `Actual: ${movimientoEditado.facturaNombre} (elige otro para reemplazarlo)` : "Opcional · máximo 4 MB"}</span>
        </Campo>
        <Campo etiqueta="Observaciones" clase="sm:col-span-2"><input value={observaciones} onChange={(e) => setObservaciones(e.target.value)} maxLength={2000} className={input}/></Campo>
      </div>
      {(clasificacion === "Mano de obra" || grupoApu === "Mano de obra") && <details className="rounded-md border bg-white p-3"><summary className="cursor-pointer text-xs font-semibold text-slate-700">Detalle de mano de obra (opcional)</summary><div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><Campo etiqueta="Cargo"><input value={cargo} onChange={(e) => setCargo(e.target.value)} className={input}/></Campo><Campo etiqueta="Periodo"><input value={periodo} onChange={(e) => setPeriodo(e.target.value)} className={input}/></Campo><Campo etiqueta="Descripción laboral"><input value={descripcionLaboral} onChange={(e) => setDescripcionLaboral(e.target.value)} className={input}/></Campo><Campo etiqueta="Pago extra"><input type="number" min="0" value={pagoExtra} onChange={(e) => setPagoExtra(e.target.value)} className={input}/></Campo><Campo etiqueta="Inicio"><input type="date" value={fechaInicio} onChange={(e) => setFechaInicio(e.target.value)} className={input}/></Campo><Campo etiqueta="Fin"><input type="date" value={fechaFin} onChange={(e) => setFechaFin(e.target.value)} className={input}/></Campo></div></details>}
      <label className="flex items-center gap-2 text-xs font-medium text-slate-600"><input type="checkbox" checked={esPrestamo} onChange={(e) => setEsPrestamo(e.target.checked)}/>Incluir en la hoja «Préstamos»</label>
      <div className="flex justify-end"><button type="submit" disabled={guardando} className="rounded-md bg-slate-800 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{guardando ? "Guardando…" : editandoId ? "Guardar cambios" : "Guardar movimiento"}</button></div>
    </form></div>}
    <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3"><div className="flex flex-wrap gap-1">{(["Todos", "Material", "Equipo", "Mano de obra", "Transporte", "Préstamos", "Sociedad", ...(pestanaDesembolsos ? ["Desembolsos y actas"] as const : [])] as const).map((tab) => <button key={tab} type="button" onClick={() => setFiltro(tab)} className={`rounded-md px-3 py-1.5 text-[11px] font-semibold ${filtro === tab ? "bg-slate-800 text-white" : "text-slate-500 hover:bg-slate-100"}`}>{tab}</button>)}</div><span className="text-[10px] text-slate-400">{movimientos.length} movimiento(s) · saldo actualizado al ordenar por fecha</span></div>
    {filtro === "Desembolsos y actas" && pestanaDesembolsos ? pestanaDesembolsos : filtro === "Sociedad" && !cargando ? <SociedadObra proyectoId={proyecto.id} movimientos={movimientos} onEliminar={(m) => void eliminar(m)} onGuardado={(m, editado) => { setMovimientos((actuales) => editado ? actuales.map((x) => (x.id === m.id ? { ...m, lineaPresupuestoId: null } : x)) : [...actuales, { ...m, lineaPresupuestoId: null }]); onShowToast(editado ? "Aporte actualizado." : "Aporte de socio registrado."); }}/> : cargando ? <p className="px-4 py-10 text-center text-sm text-slate-400">Cargando contabilidad…</p> : <div className="max-h-[32rem] overflow-auto overscroll-contain"><table className="w-full min-w-[1120px] text-xs"><thead className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_#e2e8f0]"><tr className="text-left text-slate-500">{["No.","Fecha","Clasificación APU","Proveedor","Actividad","Descripción","Ingresos","Egresos","Deudas","Saldo","Factura","Observaciones",""].map((h) => <th key={h} className={`px-3 py-2.5 font-semibold ${["Ingresos","Egresos","Deudas","Saldo"].includes(h) ? "text-right" : ""}`}>{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{filas.map(({ movimiento: m, saldo: acumulado, indice }) => <tr key={m.id} className="hover:bg-slate-50/50"><td className="px-3 py-2 text-slate-400">{indice}</td><td className="px-3 py-2 whitespace-nowrap">{m.fecha}</td><td className="max-w-64 px-3 py-2" title={m.lineaPresupuestoDescripcion ?? m.clasificacion}>{m.lineaPresupuestoId ? <span className="font-medium text-sky-800">{m.clasificacion}</span> : m.clasificacion}{m.grupoApu && m.grupoApu !== m.clasificacion && <span className="block text-[10px] text-slate-500">{m.grupoApu}{m.insumoApu ? ` · ${m.insumoApu}` : ""}</span>}</td><td className="px-3 py-2">{m.tercero || "—"}</td><td className="px-3 py-2">{m.actividad || "—"}</td><td className="max-w-56 truncate px-3 py-2" title={m.descripcion}>{m.descripcion}</td><td className="px-3 py-2 text-right text-emerald-700">{m.ingresos ? moneda(m.ingresos) : "—"}</td><td className="px-3 py-2 text-right text-rose-700">{m.egresos ? moneda(m.egresos) : "—"}</td><td className="px-3 py-2 text-right text-amber-700">{m.deudas ? moneda(m.deudas) : "—"}</td><td className="px-3 py-2 text-right font-semibold">{moneda(acumulado)}</td>{m.id.startsWith(PREFIJO_DESEMBOLSO) ? <td className="px-3 py-2 text-[10px] text-slate-400">—</td> : <td className="whitespace-nowrap px-3 py-2"><span className="block font-mono text-[11px] font-semibold text-slate-700">{numeroSoporte(m.numeroSoporte) || "—"}</span><span className="block text-[10px] text-slate-500">{[m.tipoSoporte || (m.facturaElectronica ? "Factura electrónica" : ""), m.codigoFactura].filter(Boolean).join(" · ") || "Sin soporte"}</span>{m.facturaNombre ? <span className="mt-0.5 flex items-center gap-1"><a href={api.facturaMovimientoUrl(proyecto.id, m.id)} target="_blank" rel="noreferrer" title={m.facturaNombre} className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 hover:underline"><FileText className="h-3 w-3"/>Ver PDF</a><button type="button" onClick={() => void quitarFactura(m)} aria-label={`Quitar factura ${numeroSoporte(m.numeroSoporte)}`} className="text-[10px] text-slate-400 hover:text-red-600">quitar</button></span> : <label className="mt-0.5 inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-orange-600"><Paperclip className="h-3 w-3"/>{subiendoFactura === m.id ? "Subiendo…" : "Subir PDF"}<input type="file" accept="application/pdf,.pdf" className="hidden" disabled={subiendoFactura === m.id} onChange={(e) => { const f = e.target.files?.[0]; e.currentTarget.value = ""; if (f) void subirFactura(m.id, f).then((ok) => ok && onShowToast("Factura adjuntada.")); }}/></label>}</td>}<td className="max-w-48 truncate px-3 py-2" title={m.observaciones}>{m.observaciones || "—"}</td>{m.id.startsWith(PREFIJO_DESEMBOLSO) ? <td className="whitespace-nowrap px-3 py-2"><button type="button" onClick={() => setFiltro("Desembolsos y actas")} className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100" title="Se edita en la pestaña Desembolsos y actas">Desembolso</button></td> : <td className="whitespace-nowrap px-3 py-2"><button type="button" aria-label={`Editar movimiento ${m.descripcion}`} title="Editar movimiento" onClick={() => editar(m)} className="mr-1 rounded p-1 text-slate-400 hover:bg-orange-50 hover:text-orange-600"><Pencil className="h-3.5 w-3.5"/></button><button type="button" aria-label={`Eliminar movimiento ${m.descripcion}`} onClick={() => void eliminar(m)} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-3.5 w-3.5"/></button></td>}</tr>)}{!filas.length && <tr><td colSpan={13} className="px-3 py-10 text-center text-slate-400">{filtro === "Todos" ? "Aún no hay registros contables." : `No hay registros de ${filtro.toLowerCase()}.`}</td></tr>}</tbody><tfoot className="sticky bottom-0 z-10 bg-slate-50 shadow-[0_-1px_0_#e2e8f0]"><tr className="font-bold"><td colSpan={6} className="px-3 py-2.5">Totales visibles</td><td className="px-3 py-2.5 text-right text-emerald-700">{moneda(filas.reduce((s, f) => s + Number(f.movimiento.ingresos),0))}</td><td className="px-3 py-2.5 text-right text-rose-700">{moneda(filas.reduce((s, f) => s + Number(f.movimiento.egresos),0))}</td><td className="px-3 py-2.5 text-right text-amber-700">{moneda(filas.reduce((s, f) => s + Number(f.movimiento.deudas),0))}</td><td className="px-3 py-2.5 text-right">{filas.length ? moneda(filas[filas.length-1].saldo) : moneda(0)}</td><td colSpan={3}/></tr></tfoot></table></div>}
  </section>;
}

const input = "mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700 outline-none focus:border-orange-400";
function Campo({ etiqueta, clase, children }: { etiqueta: string; clase?: string; children: React.ReactNode }) {
  return <label className={`block text-[11px] font-semibold text-slate-600 ${clase ?? ""}`}>{etiqueta}{children}</label>;
}
function Tarjeta({ etiqueta, valor, color }: { etiqueta: string; valor: number; color: string }) {
  return <div className="rounded-md border border-slate-100 bg-slate-50/50 px-3 py-2"><span className="block text-[10px] font-medium text-slate-500">{etiqueta}</span><b className={`text-sm ${color}`}>{moneda(valor)}</b></div>;
}
