import { Fragment, useCallback, useEffect, useState, type FormEvent } from "react";
import { CalendarCheck, ChevronDown, ChevronRight, ClipboardPlus, FileSpreadsheet, History, Plus, Trash2 } from "lucide-react";
import { api, type ApuCatalogoApi, type LineaPresupuestoApi, type NuevaLineaPresupuesto, type NuevoApuCatalogo, type RecursoApuApi } from "../../api/client";
import { fmt } from "../../lib/format";
import type { Project } from "../../types";
import { ApuPreviasModal } from "./ApuPreviasModal";
import { BuscarApuModal } from "./BuscarApuModal";
import { CATEGORIAS_INDIRECTOS, clasesPermitidas, NOMBRE_CLASE } from "./clasificacionApu";
import { EjecucionItemsModal } from "./EjecucionItemsModal";
import { FormatoApuNoReconocido, hojasParaIA, interpretarLibroApu } from "./interpretarLibroApu";
import { interpretarPresupuestoContractual } from "./interpretarPresupuestoContractual";

const REGIONES = ["Centro", "Centro Occidente", "Costa", "Norte", "Sur"];
const GRUPOS_APU: RecursoApuApi["tipo"][] = ["Equipo", "Mano de obra", "Material", "Transporte"];
const cantidadFmt = (valor: number) => valor.toLocaleString("es-CO", { maximumFractionDigits: 3 });
const campo = "mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none transition focus:border-[#F39200] focus:ring-4 focus:ring-[#F39200]/15";

export function PresupuestoContractual({ proyecto, onRefresh, onShowToast, onRegistrarMovimiento }: { proyecto: Project; onRefresh: () => void; onShowToast: (mensaje: string) => void; onRegistrarMovimiento: (linea: LineaPresupuestoApi) => void }) {
  const [lineas, setLineas] = useState<LineaPresupuestoApi[]>([]);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  // El tipo de contrato define las líneas: obra → ítems APU e indirectos; interventoría y consultoría → indirectos y otros.
  const permitidas = clasesPermitidas(proyecto.tipoContrato);
  const [clase, setClase] = useState<NuevaLineaPresupuesto["clase"]>(permitidas[0]);
  const [buscandoApu, setBuscandoApu] = useState(false);
  const guardarCatalogo = useCallback((reg: string, lista: ApuCatalogoApi[]) => setCatalogos((v) => ({ ...v, [reg]: lista })), []);
  const [categoria, setCategoria] = useState(CATEGORIAS_INDIRECTOS[0]);
  const [codigo, setCodigo] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [unidad, setUnidad] = useState("");
  const [cantidad, setCantidad] = useState("");
  const [precioManual, setPrecioManual] = useState("");
  const [region, setRegion] = useState("Centro Occidente");
  const [catalogos, setCatalogos] = useState<Record<string, ApuCatalogoApi[]>>({});
  const [apuId, setApuId] = useState("");
  const [recursosApu, setRecursosApu] = useState<RecursoApuApi[]>([]);
  const [gruposSeleccionados, setGruposSeleccionados] = useState<RecursoApuApi["tipo"][]>(GRUPOS_APU);
  const [cargandoApu, setCargandoApu] = useState(false);
  const [importando, setImportando] = useState(false);
  const [importandoPresupuesto, setImportandoPresupuesto] = useState(false);
  const [recursosPorLinea, setRecursosPorLinea] = useState<Record<string, RecursoApuApi[]>>({});
  const [lineaExpandida, setLineaExpandida] = useState<string | null>(null);
  const [lineaApuPrevias, setLineaApuPrevias] = useState<LineaPresupuestoApi | null>(null);
  const [ejecucionAbierta, setEjecucionAbierta] = useState(false);
  const [progresoIA, setProgresoIA] = useState("");

  const cargar = useCallback(async () => {
    setCargando(true); setError("");
    try { const datos = await api.presupuestoContractual(proyecto.id); setLineas(datos.lineas); }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudo cargar el presupuesto contractual."); }
    finally { setCargando(false); }
  }, [proyecto.id]);
  useEffect(() => { void cargar(); }, [cargar]);

  // Los APU guardados no se cargan de una: se piden con "Buscar APU guardado" (BuscarApuModal).
  const apus = catalogos[region] ?? [];
  const apu = apus.find((fila) => fila.id === apuId);
  const subtotalGrupo = (tipo: RecursoApuApi["tipo"]) => recursosApu.filter((recurso) => recurso.tipo === tipo).reduce((suma, recurso) => suma + Number(recurso.valorTotal), 0);
  const costoRecursosSeleccionados = gruposSeleccionados.reduce((suma, tipo) => suma + subtotalGrupo(tipo), 0);
  const todosLosGrupos = gruposSeleccionados.length === GRUPOS_APU.length;
  const precioApu = apu ? (todosLosGrupos && Number(apu.valorUnitario) > 0 ? Number(apu.valorUnitario) : costoRecursosSeleccionados) : 0;
  // Un ítem sin APU usa precio manual y luego se arma con insumos de "APU previas".
  const precioUnitario = clase === "Item" && apuId ? precioApu : Number(precioManual) || 0;

  const totales = lineas.reduce<Record<string, number>>((resumen, linea) => {
    resumen[linea.clase] = (resumen[linea.clase] ?? 0) + Number(linea.valorTotal);
    return resumen;
  }, {});
  const administracion = proyecto.tipoContrato === "Obra" ? Math.round(((totales.Item ?? 0) * 25) / 100) : 0;
  const total = proyecto.tipoContrato === "Obra"
    ? (totales.Item ?? 0) + administracion + (totales.Indirecto ?? 0) + (totales.Otro ?? 0)
    : (totales.Indirecto ?? 0) + (totales.Otro ?? 0);

  const seleccionarApu = async (id: string, elegido?: ApuCatalogoApi) => {
    setApuId(id); setRecursosApu([]); setGruposSeleccionados(GRUPOS_APU); setError("");
    if (!id) return;
    const seleccionado = elegido ?? apus.find((fila) => fila.id === id);
    if (seleccionado) { setCodigo(seleccionado.codigo); setDescripcion(seleccionado.descripcion.replace(/\s+/g, " ").trim()); setUnidad(seleccionado.unidad); }
    setCargandoApu(true);
    try { const detalle = await api.detalleCatalogoApu(id); setRecursosApu(detalle.recursos); }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudo cargar el desglose del APU."); }
    finally { setCargandoApu(false); }
  };

  const alternarGrupo = (tipo: RecursoApuApi["tipo"]) => {
    setGruposSeleccionados((actuales) => actuales.includes(tipo)
      ? actuales.length > 1 ? actuales.filter((actual) => actual !== tipo) : actuales
      : GRUPOS_APU.filter((actual) => actuales.includes(actual) || actual === tipo));
  };

  const limpiarFormulario = () => {
    setCodigo(""); setDescripcion(""); setUnidad(""); setCantidad(""); setPrecioManual("");
    setApuId(""); setRecursosApu([]); setGruposSeleccionados(GRUPOS_APU);
  };

  const guardar = async (evento: FormEvent) => {
    evento.preventDefault();
    const qty = Number(cantidad);
    if (!descripcion.trim() || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(precioUnitario) || precioUnitario <= 0) {
      setError("Completa la descripción, una cantidad mayor que cero y un valor unitario válido."); return;
    }
    if (clase === "Item" && apuId && (!gruposSeleccionados.length || cargandoApu)) { setError("Selecciona entre uno y cuatro grupos del desglose APU."); return; }
    const nueva: NuevaLineaPresupuesto = {
      actividadEdtId: null, codigo: codigo.trim(), codigoEdt: "", descripcion: descripcion.trim(), unidad: unidad.trim(),
      cantidad: qty, valorUnitario: Math.round(precioUnitario), clase, categoria: clase === "Item" ? (apuId ? "APU" : "APU propio") : categoria,
      codigoApu: apu?.codigo ?? "", regionApu: apu?.region ?? "", apuIds: clase === "Item" && apuId ? [apuId] : [],
      tiposRecursoApu: clase === "Item" && apuId ? gruposSeleccionados : [],
    };
    setGuardando(true); setError("");
    try {
      const { linea } = await api.crearLineaPresupuesto(proyecto.id, nueva);
      setLineas((actuales) => [...actuales, linea]); limpiarFormulario(); onRefresh();
      onShowToast("Línea agregada al presupuesto contractual.");
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo guardar la línea presupuestal."); }
    finally { setGuardando(false); }
  };

  /** Si el formato no se reconoce, la IA de NVIDIA lee las hojas una por una (el usuario lo confirma). */
  const leerConIA = async (archivo: File): Promise<NuevoApuCatalogo[]> => {
    const hojas = await hojasParaIA(archivo);
    if (!hojas.length) throw new Error("El archivo no tiene hojas con APU (precio, rendimiento o materiales) para analizar.");
    const encontrados: NuevoApuCatalogo[] = [];
    for (const [indice, { hoja, texto }] of hojas.entries()) {
      setProgresoIA(`IA leyendo hoja ${indice + 1} de ${hojas.length}: ${hoja}…`);
      const { apus: deHoja } = await api.iaExtraerApu(archivo.name, hoja, texto);
      encontrados.push(...deHoja.map((apu) => ({ ...apu, codigo: hojas.length > 1 ? `${indice + 1}-${apu.codigo}` : apu.codigo })));
    }
    if (!encontrados.length) throw new Error("La IA no encontró análisis de precio unitario en el archivo.");
    return encontrados;
  };

  const importar = async (archivo?: File) => {
    if (!archivo) return;
    setImportando(true); setError(""); setProgresoIA("");
    try {
      let apusLeidos: NuevoApuCatalogo[];
      let advertencia: string | null = null;
      let conIA = false;
      try {
        const resultado = await interpretarLibroApu(archivo);
        apusLeidos = resultado.apus; advertencia = resultado.advertencia;
      } catch (e) {
        if (!(e instanceof FormatoApuNoReconocido)) throw e;
        if (!window.confirm(`${e.message}\n\n¿Quieres que la IA intente leer los APU de “${archivo.name}”? Revisa los valores antes de usarlos.`)) return;
        apusLeidos = await leerConIA(archivo); conIA = true;
      }
      // Los APU subidos quedan en este proyecto; los demás proyectos los ven en "APU previas".
      const publicacion = `Proyecto ${proyecto.id}: ${archivo.name}`.slice(0, 200);
      for (let inicio = 0; inicio < apusLeidos.length; inicio += 50) {
        await api.importarCatalogoApu(region, publicacion, archivo.name, apusLeidos.slice(inicio, inicio + 50), proyecto.id);
      }
      const { apus: actualizados } = await api.listarCatalogoApu(region, "", proyecto.id);
      setCatalogos((actuales) => ({ ...actuales, [region]: actualizados }));
      onShowToast(`${apusLeidos.length} APU incorporados a este proyecto${conIA ? " (leídos con IA)" : ""}.`);
      if (advertencia || conIA) setError([advertencia, conIA ? "Los APU leídos con IA deben revisarse contra el Excel antes de presupuestar." : ""].filter(Boolean).join(" "));
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo interpretar el Excel APU."); }
    finally { setImportando(false); setProgresoIA(""); }
  };

  const importarPresupuesto = async (archivo?: File) => {
    if (!archivo) return;
    setImportandoPresupuesto(true); setError("");
    try {
      const { lineas: partidas, resumenObraCivil, omitidas } = await interpretarPresupuestoContractual(archivo);
      const sumaDetalleObra = partidas.filter((partida) => partida.clase === "Item")
        .reduce((suma, partida) => suma + partida.cantidad * partida.valorUnitario, 0);
      if (resumenObraCivil !== null && Math.abs(sumaDetalleObra - resumenObraCivil) > 1) {
        const diferencia = Math.abs(sumaDetalleObra - resumenObraCivil);
        const continuar = window.confirm(
          `El detalle de partidas de obra suma ${fmt(sumaDetalleObra)}, pero el resumen del Excel indica ${fmt(resumenObraCivil)}. La diferencia es ${fmt(diferencia)}. Revisa también el PDF firmado. ¿Importar las partidas con los valores del detalle?`,
        );
        if (!continuar) return;
      }
      const fuente = `Excel contractual: ${archivo.name}`;
      const resultado = await api.importarPresupuestoContractual(proyecto.id, fuente, partidas);
      setLineas(resultado.lineas); onRefresh();
      onShowToast(`${resultado.importadas} partidas importadas. Se conservaron sus códigos y capítulos para contabilidad.`);
      if (omitidas) setError(`${omitidas} partida(s) del Excel no se importaron porque su cantidad o valor unitario está en cero o con error de fórmula (#REF!). Revísalas en el archivo.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo importar el presupuesto contractual.");
    } finally { setImportandoPresupuesto(false); }
  };

  const eliminar = async (linea: LineaPresupuestoApi) => {
    if (!window.confirm(`¿Eliminar “${linea.descripcion}” del presupuesto contractual?`)) return;
    try { const datos = await api.eliminarLineaPresupuesto(proyecto.id, linea.id); setLineas(datos.lineas); onRefresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudo eliminar la línea."); }
  };
  const alternarDesglose = async (linea: LineaPresupuestoApi) => {
    if (lineaExpandida === linea.id) { setLineaExpandida(null); return; }
    setLineaExpandida(linea.id);
    if (recursosPorLinea[linea.id]) return;
    try { const datos = await api.recursosLineaPresupuesto(proyecto.id, linea.id); setRecursosPorLinea((actuales) => ({ ...actuales, [linea.id]: datos.recursos })); }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudo cargar el desglose APU guardado."); }
  };
  const eliminarInsumo = async (linea: LineaPresupuestoApi, recurso: RecursoApuApi) => {
    if (!window.confirm(`¿Quitar “${recurso.descripcion}” del ítem? Su valor unitario se recalcula con los insumos restantes.`)) return;
    try {
      const datos = await api.eliminarInsumoLinea(proyecto.id, linea.id, recurso.id);
      setRecursosPorLinea((actuales) => ({ ...actuales, [linea.id]: datos.recursos }));
      setLineas(datos.lineas); onRefresh();
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo quitar el insumo."); }
  };
  const colorClase: Record<NuevaLineaPresupuesto["clase"], string> = {
    Item: "bg-sky-50 text-sky-700", Indirecto: "bg-violet-50 text-violet-700", Otro: "bg-amber-50 text-amber-700",
  };

  return <section className="overflow-hidden rounded-lg border border-slate-200/80 bg-white">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/60 px-4 py-3">
      <div>
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-800"><FileSpreadsheet className="h-4 w-4 text-orange-600"/>Presupuesto contractual</h3>
        <p className="mt-1 text-[11px] text-slate-500">{proyecto.tipoContrato}: {proyecto.tipoContrato === "Obra" ? "ítems APU + administración del 25% + indirectos" : "indirectos + otros"}.</p>
      </div>
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => setEjecucionAbierta(true)} disabled={!lineas.some((l) => l.clase === "Item")} className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-white px-3 py-2 text-xs font-semibold text-sky-800 transition hover:bg-sky-50 disabled:opacity-50" title="Cantidades ejecutadas por ítem en el corte semanal (curva S)">
          <CalendarCheck className="h-3.5 w-3.5"/>Avance por ítems
        </button>
        {permitidas.includes("Item") && <label className="cursor-pointer rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-50">
          {importandoPresupuesto ? "Importando Excel…" : "Importar presupuesto Excel"}
          <input className="hidden" type="file" accept=".xlsx,.xls" disabled={importandoPresupuesto} onChange={(evento) => { void importarPresupuesto(evento.target.files?.[0]); evento.currentTarget.value = ""; }}/>
        </label>}
        <div className="rounded-lg bg-emerald-50 px-3 py-2 text-right"><span className="block text-[10px] font-semibold uppercase text-emerald-700">Total calculado</span><strong className="text-base text-emerald-800">{fmt(total)}</strong></div>
      </div>
    </header>

    {error && <p role="alert" className="mx-4 mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}

    <form onSubmit={(evento) => void guardar(evento)} className="space-y-4 border-b border-slate-100 p-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <label className="text-xs font-semibold text-slate-600">Tipo de línea
          <select value={clase} onChange={(evento) => { const valor = evento.target.value as NuevaLineaPresupuesto["clase"]; setClase(valor); setCategoria(valor === "Indirecto" ? CATEGORIAS_INDIRECTOS[0] : "Otros"); limpiarFormulario(); }} className={campo}>
            {permitidas.map((opcion) => <option key={opcion} value={opcion}>{NOMBRE_CLASE[opcion]}</option>)}
          </select>
        </label>
        {clase !== "Item" && <label className="text-xs font-semibold text-slate-600">Categoría
          <select value={categoria} onChange={(evento) => setCategoria(evento.target.value)} className={campo}>{(clase === "Indirecto" ? CATEGORIAS_INDIRECTOS : ["Otros"]).map((opcion) => <option key={opcion}>{opcion}</option>)}</select>
        </label>}
        <label className="text-xs font-semibold text-slate-600">Código<input value={codigo} onChange={(evento) => setCodigo(evento.target.value)} placeholder="1.1.1" className={campo}/></label>
        <label className="text-xs font-semibold text-slate-600 sm:col-span-2 lg:col-span-3">Descripción<input required value={descripcion} onChange={(evento) => setDescripcion(evento.target.value)} placeholder="Descripción del ítem, indirecto u otro" className={campo}/></label>
      </div>

      {clase === "Item" && <div className="space-y-4 rounded-lg border border-slate-200 bg-slate-50/40 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-44 text-xs font-semibold text-slate-600">Región del APU
            <select value={region} onChange={(evento) => { setRegion(evento.target.value); setApuId(""); setRecursosApu([]); setGruposSeleccionados(GRUPOS_APU); }} className={campo}>{REGIONES.map((opcion) => <option key={opcion}>{opcion}</option>)}</select>
          </label>
          <div className="min-w-64 flex-1 text-xs font-semibold text-slate-600">APU del ítem
            <div className="mt-1.5 flex items-center gap-2">
              <div className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-700">
                {apu ? <span className="block truncate" title={apu.descripcion}>{apu.proyectoId ? "★ " : ""}{apu.codigo} · {apu.descripcion.replace(/\s+/g, " ")} · {apu.disponible ? fmt(apu.valorUnitario) : "Pendiente de precio"}</span>
                  : <span className="text-slate-400">Sin APU · precio manual (luego pide insumos en APU previas)</span>}
              </div>
              <button type="button" onClick={() => setBuscandoApu(true)} className="whitespace-nowrap rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100">Buscar APU guardado</button>
              {apuId && <button type="button" onClick={() => void seleccionarApu("")} className="whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100">Quitar</button>}
            </div>
            <span className="mt-1 block text-[10px] font-normal text-slate-400">Los APU guardados se traen solo cuando los buscas · ★ = anexados a este proyecto</span>
          </div>
          <label className="cursor-pointer rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100">
            {importando ? (progresoIA || "Interpretando Excel…") : "Subir Excel APU al proyecto"}
            <input className="hidden" type="file" accept=".xlsx,.xls" disabled={importando} onChange={(evento) => { void importar(evento.target.files?.[0]); evento.currentTarget.value = ""; }}/>
          </label>
        </div>

        {apuId && <div className="border-t border-slate-200 pt-3">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <div><h4 className="text-xs font-bold text-slate-700">Recursos que incluye este ítem</h4><p className="mt-0.5 text-[10px] text-slate-500">Activa de uno a cuatro grupos del desglose del APU.</p></div>
            <span className="text-[11px] font-semibold text-slate-500">{gruposSeleccionados.length} de 4 seleccionados</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {GRUPOS_APU.map((tipo) => {
              const activo = gruposSeleccionados.includes(tipo);
              return <button key={tipo} type="button" aria-pressed={activo} onClick={() => alternarGrupo(tipo)} disabled={cargandoApu} className={`rounded-lg border px-3 py-2.5 text-left transition ${activo ? "border-sky-300 bg-sky-50 text-sky-800 ring-1 ring-sky-200" : "border-slate-200 bg-white text-slate-500 hover:border-slate-300"}`}>
                <span className="flex items-center justify-between gap-2"><span className="text-xs font-semibold">{tipo}</span><span className={`flex h-4 w-4 items-center justify-center rounded border text-[10px] ${activo ? "border-sky-600 bg-sky-600 text-white" : "border-slate-300 bg-white"}`}>{activo ? "✓" : ""}</span></span>
                <span className="mt-1 block text-[11px]">{cargandoApu ? "Cargando desglose…" : fmt(subtotalGrupo(tipo))}</span>
              </button>;
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md bg-white px-3 py-2">
            <span className="text-[11px] text-slate-500">{gruposSeleccionados.join(" + ") || "Sin grupos seleccionados"}</span>
            <span className="text-xs font-bold text-sky-800">Valor unitario APU seleccionado: {fmt(precioApu)}</span>
          </div>
        </div>}
      </div>}

      <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="text-xs font-semibold text-slate-600">Unidad<input value={unidad} onChange={(evento) => setUnidad(evento.target.value)} placeholder="m³, kg, und" className={campo}/></label>
        <label className="text-xs font-semibold text-slate-600">Cantidad<input type="number" min="0.0001" step="any" required value={cantidad} onChange={(evento) => setCantidad(evento.target.value)} className={campo}/></label>
        <label className="text-xs font-semibold text-slate-600">Valor unitario
          {clase === "Item" && apuId ? <output className={`${campo} block bg-slate-50`}>{fmt(precioApu)}</output> : <input type="number" min="0" step="1" required value={precioManual} onChange={(evento) => setPrecioManual(evento.target.value)} className={campo}/>}
        </label>
        <div className="rounded-lg border border-orange-100 bg-orange-50/60 px-3 py-2"><span className="block text-[10px] font-semibold text-orange-800">Total de línea</span><strong className="text-sm text-orange-900">{fmt(Math.round((Number(cantidad) || 0) * precioUnitario))}</strong></div>
        <button disabled={guardando || cargandoApu} type="submit" className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#C2410C] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#9A3412] disabled:cursor-wait disabled:opacity-60"><Plus className="h-3.5 w-3.5"/>{guardando ? "Guardando…" : "Agregar línea"}</button>
      </div>
    </form>

    {cargando ? <p className="px-4 py-8 text-center text-sm text-slate-400">Cargando presupuesto contractual…</p> : <div className="max-h-[34rem] overflow-auto overscroll-contain" data-scroll="presupuesto-contractual">
      <table className="w-full min-w-[800px] text-xs">
        <thead className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_#e2e8f0]"><tr className="text-left text-slate-500">{["Código", "Descripción / APU", "Clase", "Unidad", "Cantidad", "Valor unitario", "Total", ""].map((titulo) => <th key={titulo} className={`px-3 py-2.5 font-semibold ${["Cantidad", "Valor unitario", "Total"].includes(titulo) ? "text-right" : ""}`}>{titulo}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100">
          {lineas.map((linea) => <Fragment key={linea.id}>
            <tr className="hover:bg-slate-50/60">
              <td className="px-3 py-2 font-mono text-slate-500">{linea.codigo || "—"}</td>
              <td className="px-3 py-2"><span className="font-semibold text-slate-800">{linea.descripcion}</span>{linea.codigoEdt && <span className="mt-0.5 block text-[10px] text-slate-500">Sector / capítulo: {linea.codigoEdt}</span>}{linea.apus?.length ? <span className="ml-1 text-[10px] text-slate-400">APU {linea.apus.map((a) => `${a.codigo} · ${a.region}`).join(" + ")}</span> : null}{linea.clase !== "Item" && <span className="block text-[10px] text-slate-400">{linea.categoria}</span>}</td>
              <td className="px-3 py-2"><span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${colorClase[linea.clase]}`}>{linea.clase === "Item" ? "Ítem APU" : linea.clase}</span></td>
              <td className="px-3 py-2">{linea.unidad || "—"}</td><td className="px-3 py-2 text-right tabular-nums">{cantidadFmt(linea.cantidad)}</td><td className="px-3 py-2 text-right tabular-nums">{fmt(linea.valorUnitario)}</td><td className="px-3 py-2 text-right font-bold tabular-nums">{fmt(linea.valorTotal)}</td>
              <td className="px-3 py-2 text-right whitespace-nowrap"><button type="button" onClick={() => onRegistrarMovimiento(linea)} className="mr-1 rounded p-1 text-orange-700 hover:bg-orange-50" title="Registrar movimiento en esta partida" aria-label={`Registrar movimiento para ${linea.descripcion}`}><ClipboardPlus className="h-3.5 w-3.5"/></button>{linea.clase === "Item" && <button type="button" onClick={() => void alternarDesglose(linea)} className="mr-1 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Ver grupos y recursos">{lineaExpandida === linea.id ? <ChevronDown className="h-3.5 w-3.5"/> : <ChevronRight className="h-3.5 w-3.5"/>}</button>}<button type="button" aria-label={`Eliminar ${linea.descripcion}`} onClick={() => void eliminar(linea)} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-3.5 w-3.5"/></button></td>
            </tr>
            {lineaExpandida === linea.id && <tr className="bg-slate-50/50"><td colSpan={8} className="px-4 py-3"><RecursosApuTabla recursos={recursosPorLinea[linea.id] ?? []} onPedir={() => setLineaApuPrevias(linea)} onEliminar={(recurso) => void eliminarInsumo(linea, recurso)}/></td></tr>}
          </Fragment>)}
          {!lineas.length && <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">Aún no hay líneas. Agrega los ítems e indirectos del presupuesto contractual.</td></tr>}
        </tbody>
      </table>
      {!!lineas.length && <div className="sticky bottom-0 left-0 z-10 flex flex-wrap justify-end gap-x-5 gap-y-2 border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs">{(permitidas.includes("Item") || !!totales.Item) && <span>Ítems APU: <b>{fmt(totales.Item ?? 0)}</b></span>}{proyecto.tipoContrato === "Obra" && <span>Administración (25%): <b>{fmt(administracion)}</b></span>}<span>Indirectos: <b>{fmt(totales.Indirecto ?? 0)}</b></span>{(permitidas.includes("Otro") || !!totales.Otro) && <span>Otros: <b>{fmt(totales.Otro ?? 0)}</b></span>}<span className="text-sm font-black text-emerald-800">Contractual: {fmt(total)}</span></div>}
    </div>}
    {buscandoApu && <BuscarApuModal
      proyectoId={proyecto.id}
      regiones={REGIONES}
      regionInicial={region}
      catalogos={catalogos}
      onCatalogo={guardarCatalogo}
      onElegir={(elegido, regionElegida) => { setRegion(regionElegida); setBuscandoApu(false); void seleccionarApu(elegido.id, elegido); }}
      onCerrar={() => setBuscandoApu(false)}
    />}
    {lineaApuPrevias && <ApuPreviasModal proyectoId={proyecto.id} linea={lineaApuPrevias} onClose={() => setLineaApuPrevias(null)}
      onAgregados={({ recursos, lineas: nuevas }) => {
        setRecursosPorLinea((actuales) => ({ ...actuales, [lineaApuPrevias.id]: recursos }));
        setLineas(nuevas); setLineaExpandida(lineaApuPrevias.id); setLineaApuPrevias(null); setError(""); onRefresh();
        onShowToast("Insumos agregados; el valor unitario del ítem se recalculó.");
      }}/>}
    {ejecucionAbierta && <EjecucionItemsModal proyectoId={proyecto.id} lineas={lineas} onClose={() => setEjecucionAbierta(false)}
      onGuardado={() => { setEjecucionAbierta(false); onRefresh(); onShowToast("Corte de avance guardado. La curva S de Seguimiento ya lo incluye."); }}/>}
  </section>;
}

function RecursosApuTabla({ recursos, onPedir, onEliminar }: { recursos: RecursoApuApi[]; onPedir: () => void; onEliminar: (recurso: RecursoApuApi) => void }) {
  const pedir = <button type="button" onClick={onPedir} className="inline-flex items-center gap-1.5 rounded-lg border border-orange-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-orange-800 hover:bg-orange-50"><History className="h-3.5 w-3.5"/>Pedir insumos de APU previas</button>;
  if (!recursos.length) return <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-slate-400">Este ítem aún no tiene desglose de insumos.</p>{pedir}</div>;
  return <div className="space-y-3"><div className="flex justify-end">{pedir}</div><div className="grid gap-3 lg:grid-cols-2">{GRUPOS_APU.filter((tipo) => recursos.some((recurso) => recurso.tipo === tipo)).map((tipo) => {
    const filas = recursos.filter((recurso) => recurso.tipo === tipo);
    return <div key={tipo} className="overflow-hidden rounded-md border border-slate-200 bg-white">
      <div className="flex items-center justify-between bg-slate-100 px-3 py-2 text-[11px]"><span className="font-bold text-slate-700">{tipo} · {filas.length} recurso(s)</span><span className="font-bold text-slate-800">{fmt(filas.reduce((suma, fila) => suma + Number(fila.valorTotal), 0))}</span></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[600px] text-[11px]"><thead><tr className="text-left text-slate-500">{["Código", "Recurso", "Subcategoría", "Unidad", "Consumo / unidad", "Precio", "Aporte", ""].map((titulo) => <th key={titulo} className="px-3 py-2 font-semibold">{titulo}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{filas.map((fila) => <tr key={fila.id}><td className="px-3 py-2 font-mono">{fila.codigo || "—"}</td><td className="px-3 py-2 font-medium text-slate-700">{fila.descripcion}</td><td className="px-3 py-2">{fila.categoria || "—"}</td><td className="px-3 py-2">{fila.unidad || "—"}</td><td className="px-3 py-2 text-right tabular-nums">{cantidadFmt(fila.rendimiento)}</td><td className="px-3 py-2 text-right tabular-nums">{fmt(fila.valorUnitario)}</td><td className="px-3 py-2 text-right font-semibold tabular-nums">{fmt(fila.valorTotal)}</td><td className="px-2 py-2 text-right"><button type="button" onClick={() => onEliminar(fila)} aria-label={`Quitar ${fila.descripcion}`} title="Quitar insumo" className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-3 w-3"/></button></td></tr>)}</tbody></table></div>
    </div>;
  })}</div></div>;
}
