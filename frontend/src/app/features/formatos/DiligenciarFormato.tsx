import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent } from "react";
import {
  ArrowDownWideNarrow,
  Copy,
  Download,
  FileUp,
  ListPlus,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import {
  api,
  type EstadoIAApi,
  type FormatoApi,
  type ObservacionIAFormato,
  type ProyectoApi,
  type RegistroFormatoApi,
  type ValorTablaApi,
} from "../../api/client";
import {
  compararCodigos,
  esquemaDe,
  filasResueltas,
  formatoNumero,
  numero,
  valorCelda,
  type Valores,
} from "./esquemasFormato";
import { normalizarEtiqueta } from "./normalizarEtiqueta";

/**
 * Diligenciamiento de un formato en modo tabla, con la misma estructura de su Excel:
 * columnas del formato, capítulos o ítems con subtotal, columnas calculadas, pegado desde Excel,
 * llenado y revisión con IA, y descarga del Excel diligenciado.
 */

type Fila = {
  clave: string;
  id?: string;
  valores: Valores;
  /** Huella de lo guardado, para saber si la fila cambió. */
  guardado?: string;
  origen?: "ia" | "tabla";
};

let contador = 0;
const nuevaClave = () => `n${Date.now().toString(36)}${(contador++).toString(36)}`;
const vacia = (campos: string[], base: Valores = {}): Valores => Object.fromEntries(campos.map((c) => [c, base[c] ?? ""]));
const CAMPO_PROYECTO = "Proyecto";
const COLOR_NIVEL: Record<ObservacionIAFormato["nivel"], string> = {
  alta: "border-red-200 bg-red-50 text-red-800",
  media: "border-amber-200 bg-amber-50 text-amber-800",
  baja: "border-slate-200 bg-slate-50 text-slate-700",
};

export function DiligenciarFormato({
  formato,
  onCerrar,
  onGuardado,
}: {
  formato: FormatoApi;
  onCerrar: () => void;
  onGuardado: (mensaje: string) => void;
}) {
  const campos = formato.campos;
  const esquema = useMemo(() => esquemaDe(formato.id), [formato.id]);
  const tieneProyecto = campos.includes(CAMPO_PROYECTO);

  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [eliminados, setEliminados] = useState<string[]>([]);
  const [proyectos, setProyectos] = useState<ProyectoApi[]>([]);
  const [proyecto, setProyecto] = useState("");
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [descargando, setDescargando] = useState(false);
  const [estadoIA, setEstadoIA] = useState<EstadoIAApi | null>(null);
  const [panel, setPanel] = useState<"ia" | "revision" | "tabla" | null>(null);
  const [revision, setRevision] = useState<{ resumen: string; observaciones: ObservacionIAFormato[]; claves: string[] } | null>(null);
  const [resaltada, setResaltada] = useState<string | null>(null);
  const contenedor = useRef<HTMLDivElement>(null);

  const desdeRegistros = useCallback(
    (registros: RegistroFormatoApi[]): Fila[] =>
      registros.map((r) => {
        const valores = vacia(campos, r.valores);
        return { clave: r.id, id: r.id, valores, guardado: JSON.stringify(valores) };
      }),
    [campos],
  );

  useEffect(() => {
    api.registrosFormato(formato.id)
      .then(({ registros }) => setFilas(desdeRegistros(registros)))
      .catch((e: unknown) => { setFilas([]); setError(e instanceof Error ? e.message : "No se pudieron cargar los registros."); });
    api.iaEstado().then(setEstadoIA).catch(() => setEstadoIA(null));
    if (tieneProyecto) api.proyectos().then(({ proyectos: lista }) => setProyectos(lista)).catch(() => setProyectos([]));
  }, [formato.id, desdeRegistros, tieneProyecto]);

  const todas = useMemo(() => filas ?? [], [filas]);
  const visibles = useMemo(
    () => (tieneProyecto && proyecto ? todas.filter((f) => (f.valores[CAMPO_PROYECTO] ?? "").trim() === proyecto) : todas),
    [todas, tieneProyecto, proyecto],
  );
  const valoresVisibles = useMemo(() => visibles.map((f) => f.valores), [visibles]);
  const columnas = useMemo(() => (tieneProyecto && proyecto ? campos.filter((c) => c !== CAMPO_PROYECTO) : campos), [campos, tieneProyecto, proyecto]);

  const pendientes = useMemo(() => {
    const nuevas = todas.filter((f) => !f.id).length;
    const editadas = todas.filter((f) => f.id && JSON.stringify(f.valores) !== f.guardado).length;
    return nuevas + editadas + eliminados.length;
  }, [todas, eliminados]);

  const proyectoActual = proyectos.find((p) => p.nombre === proyecto) ?? null;
  const proyectosEnRegistros = useMemo(
    () => [...new Set(todas.map((f) => (f.valores[CAMPO_PROYECTO] ?? "").trim()).filter(Boolean))],
    [todas],
  );
  const opcionesProyecto = useMemo(
    () => [...new Set([...proyectos.map((p) => p.nombre), ...proyectosEnRegistros])].sort((a, b) => a.localeCompare(b, "es")),
    [proyectos, proyectosEnRegistros],
  );

  const actualizar = (clave: string, cambio: (v: Valores) => Valores) =>
    setFilas((actual) => (actual ?? []).map((f) => (f.clave === clave ? { ...f, valores: cambio(f.valores) } : f)));

  const filaNueva = (base: Valores = {}, origen?: Fila["origen"]): Fila => ({
    clave: nuevaClave(),
    valores: vacia(campos, { ...(tieneProyecto && proyecto ? { [CAMPO_PROYECTO]: proyecto } : {}), ...base }),
    origen,
  });

  /** Inserta filas después de la fila indicada (o al final), conservando el capítulo/ítem de la fila de referencia. */
  const insertar = (despuesDe: string | null, nuevas: Fila[]) =>
    setFilas((actual) => {
      const lista = [...(actual ?? [])];
      const indice = despuesDe ? lista.findIndex((f) => f.clave === despuesDe) : -1;
      lista.splice(indice >= 0 ? indice + 1 : lista.length, 0, ...nuevas);
      return lista;
    });

  const agregarDebajo = (ref: Fila) => {
    const grupo = esquema.agrupar?.campo;
    const heredar: Valores = {};
    if (grupo) heredar[grupo] = ref.valores[grupo] ?? "";
    if (formato.id === "formato-referencia-apu") {
      for (const c of ["Ítem", "Descripción del ítem", "Unidad del ítem"]) heredar[c] = ref.valores[c] ?? "";
    }
    insertar(ref.clave, [filaNueva(heredar)]);
  };

  const quitar = (fila: Fila) => {
    if (fila.id) setEliminados((e) => [...e, fila.id!]);
    setFilas((actual) => (actual ?? []).filter((f) => f.clave !== fila.clave));
  };

  const ordenar = () => {
    const grupo = esquema.agrupar?.campo;
    const codigo = formato.id === "formato-referencia-apu" ? null : campos.includes("Ítem") ? "Ítem" : null;
    setFilas((actual) => {
      const lista = [...(actual ?? [])];
      const ordenGrupo = new Map<string, number>();
      lista.forEach((f) => { const g = grupo ? f.valores[grupo] ?? "" : ""; if (!ordenGrupo.has(g)) ordenGrupo.set(g, ordenGrupo.size); });
      return lista
        .map((f, i) => ({ f, i }))
        .sort((a, b) => {
          if (grupo === "Ítem") return compararCodigos(a.f.valores["Ítem"] ?? "", b.f.valores["Ítem"] ?? "") || a.i - b.i;
          const g = grupo ? (ordenGrupo.get(a.f.valores[grupo] ?? "")! - ordenGrupo.get(b.f.valores[grupo] ?? "")!) : 0;
          return g || (codigo ? compararCodigos(a.f.valores[codigo] ?? "", b.f.valores[codigo] ?? "") : 0) || a.i - b.i;
        })
        .map(({ f }) => f);
    });
  };

  /** Pegar desde Excel: celdas separadas por tabulador y filas por salto de línea, desde la celda activa. */
  const pegar = (evento: ClipboardEvent<HTMLInputElement | HTMLSelectElement>, fila: Fila, campo: string) => {
    const texto = evento.clipboardData.getData("text/plain");
    if (!texto.includes("\t") && !texto.includes("\n")) return;
    evento.preventDefault();
    const renglones = texto.replace(/\r/g, "").replace(/\n$/, "").split("\n").map((r) => r.split("\t"));
    const editables = columnas.filter((c) => !esquema.calculados?.[c]);
    const inicioCol = editables.indexOf(campo);
    if (inicioCol < 0) return;
    setFilas((actual) => {
      const lista = [...(actual ?? [])];
      const visiblesClaves = visibles.map((f) => f.clave);
      const posVisible = visiblesClaves.indexOf(fila.clave);
      let ultimaClave = fila.clave;
      renglones.forEach((celdas, k) => {
        let clave = visiblesClaves[posVisible + k];
        if (!clave) {
          const nueva = filaNueva();
          const idx = lista.findIndex((f) => f.clave === ultimaClave);
          lista.splice(idx + 1, 0, nueva);
          clave = nueva.clave;
        }
        const idx = lista.findIndex((f) => f.clave === clave);
        const valores = { ...lista[idx].valores };
        celdas.forEach((v, j) => {
          const c = editables[inicioCol + j];
          if (c) valores[c] = v.trim();
        });
        lista[idx] = { ...lista[idx], valores };
        ultimaClave = clave;
      });
      return lista;
    });
    setAviso(`Se pegaron ${renglones.length} fila(s) desde el portapapeles.`);
  };

  const guardar = async () => {
    if (!filas) return;
    setGuardando(true);
    setError("");
    try {
      const resueltas = filasResueltas(esquema, campos, filas.map((f) => f.valores));
      const crear: Array<{ valores: Valores; orden: number }> = [];
      const actualizarLista: Array<{ id: string; valores: Valores; orden: number }> = [];
      filas.forEach((f, i) => {
        const valores = resueltas[i];
        if (!Object.values(valores).some((v) => v.trim())) return;
        if (!f.id) crear.push({ valores, orden: (i + 1) * 10 });
        else actualizarLista.push({ id: f.id, valores, orden: (i + 1) * 10 });
      });
      const r = await api.sincronizarRegistrosFormato(formato.id, { crear, actualizar: actualizarLista, eliminar: eliminados });
      setFilas(desdeRegistros(r.registros));
      setEliminados([]);
      setRevision(null);
      onGuardado(`“${formato.nombre}”: ${r.creados} fila(s) nueva(s), ${r.actualizados} actualizada(s), ${r.eliminados} eliminada(s).`);
      setAviso("Cambios guardados.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron guardar los cambios.");
    } finally {
      setGuardando(false);
    }
  };

  const descargar = async () => {
    setDescargando(true);
    setError("");
    try {
      const { archivo, nombre } = await api.exportarFormato(formato.id, {
        filas: filasResueltas(esquema, campos, valoresVisibles),
        proyecto: proyecto ? { nombre: proyecto, entidad: proyectoActual?.entidadContratante || undefined } : null,
      });
      const url = URL.createObjectURL(archivo);
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = nombre;
      document.body.appendChild(enlace);
      enlace.click();
      enlace.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo generar el Excel.");
    } finally {
      setDescargando(false);
    }
  };

  const cerrar = () => {
    if (pendientes && !window.confirm(`Tienes ${pendientes} cambio(s) sin guardar. ¿Cerrar de todas formas?`)) return;
    onCerrar();
  };

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape" && !panel) cerrar(); };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  });

  const irAFila = (clave: string) => {
    setResaltada(clave);
    contenedor.current?.querySelector(`[data-fila="${clave}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  const observacionesPorFila = useMemo(() => {
    const mapa = new Map<string, ObservacionIAFormato[]>();
    if (!revision) return mapa;
    for (const o of revision.observaciones) {
      const clave = o.fila > 0 ? revision.claves[o.fila - 1] : undefined;
      if (!clave) continue;
      mapa.set(clave, [...(mapa.get(clave) ?? []), o]);
    }
    return mapa;
  }, [revision]);

  const total = esquema.total ? valoresVisibles.reduce((s, f) => s + (numero(valorCelda(esquema, esquema.total!, f, todas.map((x) => x.valores))) ?? 0), 0) : null;
  const iaDisponible = Boolean(estadoIA?.configurada && estadoIA.permitida !== false);
  const anchoDe = (c: string) => esquema.anchos?.[c] ?? (esquema.numericos.includes(c) ? 120 : 170);
  const todasValores = todas.map((f) => f.valores);

  // Filas a mostrar con la cabecera de su grupo (capítulo o ítem del APU) y su subtotal.
  const bloques = useMemo(() => {
    const agrupar = esquema.agrupar;
    const salida: Array<{ tipo: "grupo"; clave: string; etiqueta: string; subtotal: number | null; filas: number } | { tipo: "fila"; fila: Fila; n: number }> = [];
    let anterior: string | null = null;
    visibles.forEach((fila, n) => {
      if (agrupar) {
        const g = (fila.valores[agrupar.campo] ?? "").trim();
        if (g !== anterior) {
          const miembros = visibles.filter((f) => (f.valores[agrupar.campo] ?? "").trim() === g);
          const subtotal = agrupar.subtotal
            ? miembros.reduce((s, f) => s + (numero(valorCelda(esquema, agrupar.subtotal!, f.valores, todasValores)) ?? 0), 0)
            : null;
          salida.push({ tipo: "grupo", clave: `g-${n}`, etiqueta: agrupar.etiqueta(fila.valores), subtotal, filas: miembros.length });
          anterior = g;
        }
      }
      salida.push({ tipo: "fila", fila, n: n + 1 });
    });
    return salida;
  }, [visibles, esquema, todasValores]);

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-2 sm:p-4">
      <div className="flex h-[95vh] w-full max-w-[98vw] flex-col overflow-hidden rounded-xl border bg-white shadow-2xl">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-800"><Table2 className="h-4 w-4 text-[#C2410C]" />{formato.nombre}</h2>
            <p className="mt-0.5 max-w-3xl text-[11px] text-slate-500">
              Llénalo como en Excel: escribe en las celdas, pega rangos copiados de Excel (Ctrl+V) o usa la IA. Las columnas grises se calculan solas.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {tieneProyecto && (
              <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-600">
                Proyecto
                <select value={proyecto} onChange={(e) => { setProyecto(e.target.value); setRevision(null); }} className="max-w-64 rounded-md border px-2 py-1.5 text-xs">
                  <option value="">Todos los proyectos</option>
                  {opcionesProyecto.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </label>
            )}
            <button type="button" onClick={() => setPanel("ia")} disabled={!iaDisponible} title={iaDisponible ? "Leer un archivo o texto y pasarlo al formato" : "La IA no está disponible para tu usuario"} className="inline-flex items-center gap-1.5 rounded-md bg-violet-600 px-3 py-2 text-xs font-bold text-white hover:bg-violet-700 disabled:opacity-40"><Sparkles className="h-3.5 w-3.5" />Llenar con IA</button>
            <button type="button" onClick={() => setPanel("revision")} disabled={!iaDisponible || !visibles.length} className="inline-flex items-center gap-1.5 rounded-md border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-bold text-violet-700 hover:bg-violet-100 disabled:opacity-40"><ShieldCheck className="h-3.5 w-3.5" />Revisar con IA</button>
            {formato.valorId && <button type="button" onClick={() => setPanel("tabla")} className="inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"><ListPlus className="h-3.5 w-3.5" />Desde tabla analizada</button>}
            <button type="button" onClick={() => void descargar()} disabled={descargando || !visibles.length} className="inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"><Download className="h-3.5 w-3.5" />{descargando ? "Generando…" : esquema.plantilla ? "Descargar Excel del formato" : "Descargar Excel"}</button>
            <button type="button" onClick={() => void guardar()} disabled={guardando || !pendientes} className="inline-flex items-center gap-1.5 rounded-md bg-[#C2410C] px-3 py-2 text-xs font-bold text-white hover:bg-[#9A3412] disabled:opacity-40"><Save className="h-3.5 w-3.5" />{guardando ? "Guardando…" : `Guardar cambios${pendientes ? ` (${pendientes})` : ""}`}</button>
            <button type="button" onClick={cerrar} aria-label="Cerrar" className="rounded-md p-2 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
          </div>
        </header>
        {(error || aviso) && (
          <div className="flex items-center justify-between gap-2 border-b px-4 py-2 text-xs">
            {error ? <span role="alert" className="text-red-700">{error}</span> : <span className="text-emerald-700">{aviso}</span>}
            <button type="button" onClick={() => { setError(""); setAviso(""); }} className="text-slate-400 hover:text-slate-600"><X className="h-3.5 w-3.5" /></button>
          </div>
        )}

        <div className="flex min-h-0 flex-1">
          <div ref={contenedor} className="min-w-0 flex-1 overflow-auto overscroll-contain" data-scroll="formato">
            {filas === null ? (
              <p className="p-10 text-center text-sm text-slate-400">Cargando registros…</p>
            ) : (
              <table className="border-separate border-spacing-0 text-xs">
                <thead className="sticky top-0 z-20">
                  <tr>
                    <th className="sticky left-0 z-30 w-12 border-b border-r bg-slate-100 px-2 py-2 text-[10px] font-semibold text-slate-500">#</th>
                    {columnas.map((c) => (
                      <th key={c} style={{ minWidth: anchoDe(c), maxWidth: anchoDe(c) + 80 }} className={`border-b border-r px-2 py-2 text-left text-[10px] font-bold uppercase tracking-wide ${esquema.calculados?.[c] ? "bg-slate-200 text-slate-600" : "bg-[#C2410C] text-white"}`}>
                        {c}{esquema.calculados?.[c] ? " ƒ" : ""}
                      </th>
                    ))}
                    <th className="border-b bg-slate-100 px-2 py-2 text-[10px] font-semibold text-slate-500">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {bloques.map((b) =>
                    b.tipo === "grupo" ? (
                      <tr key={b.clave} className="bg-orange-50">
                        <td className="sticky left-0 z-10 border-b border-r bg-orange-50" />
                        <td colSpan={columnas.length} className="border-b px-2 py-1.5 text-[11px] font-bold text-[#9A3412]">
                          {b.etiqueta}
                          <span className="ml-2 font-normal text-orange-700/70">· {b.filas} fila(s){b.subtotal !== null ? ` · subtotal $${formatoNumero(b.subtotal, 0)}` : ""}</span>
                        </td>
                        <td className="border-b bg-orange-50" />
                      </tr>
                    ) : (
                      <FilaTabla
                        key={b.fila.clave}
                        fila={b.fila}
                        n={b.n}
                        columnas={columnas}
                        esquema={esquema}
                        todas={todasValores}
                        anchoDe={anchoDe}
                        resaltada={resaltada === b.fila.clave}
                        observaciones={observacionesPorFila.get(b.fila.clave)}
                        onCambio={(campo, valor) => actualizar(b.fila.clave, (v) => ({ ...v, [campo]: valor }))}
                        onPegar={(e, campo) => pegar(e, b.fila, campo)}
                        onAgregar={() => agregarDebajo(b.fila)}
                        onDuplicar={() => insertar(b.fila.clave, [filaNueva(b.fila.valores)])}
                        onQuitar={() => quitar(b.fila)}
                      />
                    ),
                  )}
                  {!visibles.length && (
                    <tr><td colSpan={columnas.length + 2} className="px-4 py-10 text-center text-slate-400">
                      Aún no hay filas{proyecto ? ` para ${proyecto}` : ""}. Agrega una fila, pega desde Excel o usa “Llenar con IA”.
                    </td></tr>
                  )}
                </tbody>
              </table>
            )}
          </div>

          {panel === "ia" && (
            <PanelLlenarIA
              formato={formato}
              proyecto={proyecto}
              onCerrar={() => setPanel(null)}
              onFilas={(nuevas, notas) => {
                const lista = nuevas.map((v) => filaNueva(v, "ia"));
                insertar(null, lista);
                setAviso(`La IA propuso ${lista.length} fila(s) (marcadas en violeta). Revísalas y guarda los cambios.${notas ? ` Nota: ${notas}` : ""}`);
                setPanel(null);
                setTimeout(() => lista[0] && irAFila(lista[0].clave), 100);
              }}
            />
          )}
          {panel === "revision" && (
            <PanelRevision
              formato={formato}
              campos={campos}
              filas={visibles}
              resolver={(lista) => filasResueltas(esquema, campos, lista.map((f) => f.valores))}
              revision={revision}
              onRevision={setRevision}
              onIr={irAFila}
              onCerrar={() => setPanel(null)}
            />
          )}
          {panel === "tabla" && formato.valorId && (
            <PanelTablaAnalizada
              formato={formato}
              onAgregar={(v) => { const f = filaNueva(v, "tabla"); insertar(null, [f]); setTimeout(() => irAFila(f.clave), 50); }}
              onCerrar={() => setPanel(null)}
            />
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t bg-slate-50 px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => insertar(visibles[visibles.length - 1]?.clave ?? null, [filaNueva()])} className="inline-flex items-center gap-1.5 rounded-md border bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"><Plus className="h-3.5 w-3.5" />Agregar fila</button>
            {esquema.agrupar && <button type="button" onClick={ordenar} className="inline-flex items-center gap-1.5 rounded-md border bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"><ArrowDownWideNarrow className="h-3.5 w-3.5" />Ordenar por {esquema.agrupar.campo === "Ítem" ? "ítem" : "capítulo e ítem"}</button>}
            <span className="text-slate-500">{visibles.length} fila(s){pendientes ? ` · ${pendientes} cambio(s) sin guardar` : ""}</span>
          </div>
          {total !== null && <span className="font-bold text-slate-800">Total {esquema.total?.toLowerCase()}: ${formatoNumero(total, 0)}</span>}
        </footer>
      </div>
    </div>
  );
}

function FilaTabla({
  fila, n, columnas, esquema, todas, anchoDe, resaltada, observaciones, onCambio, onPegar, onAgregar, onDuplicar, onQuitar,
}: {
  fila: Fila;
  n: number;
  columnas: string[];
  esquema: ReturnType<typeof esquemaDe>;
  todas: Valores[];
  anchoDe: (c: string) => number;
  resaltada: boolean;
  observaciones?: ObservacionIAFormato[];
  onCambio: (campo: string, valor: string) => void;
  onPegar: (e: ClipboardEvent<HTMLInputElement | HTMLSelectElement>, campo: string) => void;
  onAgregar: () => void;
  onDuplicar: () => void;
  onQuitar: () => void;
}) {
  const cambiada = !fila.id || JSON.stringify(fila.valores) !== fila.guardado;
  const fondo = resaltada ? "bg-yellow-50" : fila.origen === "ia" && !fila.id ? "bg-violet-50/60" : cambiada ? "bg-amber-50/40" : "bg-white";
  const camposObservados = new Set((observaciones ?? []).map((o) => o.campo));
  return (
    <tr data-fila={fila.clave} className={`${fondo} hover:bg-slate-50`}>
      <td className={`sticky left-0 z-10 border-b border-r px-2 py-1 text-center text-[10px] text-slate-400 ${fondo}`} title={observaciones?.map((o) => o.mensaje).join("\n")}>
        {n}{observaciones?.length ? <span className="ml-0.5 font-bold text-red-600">!</span> : null}
      </td>
      {columnas.map((campo) => {
        const calculado = esquema.calculados?.[campo];
        const numerico = esquema.numericos.includes(campo);
        const marcado = camposObservados.has(campo) ? "ring-2 ring-inset ring-red-300" : "";
        if (calculado) {
          const v = numero(valorCelda(esquema, campo, fila.valores, todas));
          const pct = esquema.porcentajes?.includes(campo);
          return (
            <td key={campo} className={`border-b border-r bg-slate-100/80 px-2 py-1 text-right tabular-nums font-semibold text-slate-700 ${marcado}`}>
              {v === null ? "—" : pct ? `${formatoNumero(v, 1)} %` : formatoNumero(v, 2)}
            </td>
          );
        }
        const opciones = esquema.opciones?.[campo];
        const valor = fila.valores[campo] ?? "";
        return (
          <td key={campo} className={`border-b border-r p-0 ${marcado}`} style={{ minWidth: anchoDe(campo) }}>
            {opciones ? (
              <select value={opciones.includes(valor) || !valor ? valor : valor} onChange={(e) => onCambio(campo, e.target.value)} onPaste={(e) => onPegar(e, campo)} aria-label={`${campo} fila ${n}`} className="w-full bg-transparent px-2 py-1.5 text-xs outline-none focus:bg-orange-50">
                <option value="">—</option>
                {!opciones.includes(valor) && valor && <option value={valor}>{valor}</option>}
                {opciones.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            ) : (
              <input
                value={valor}
                onChange={(e) => onCambio(campo, e.target.value)}
                onPaste={(e) => onPegar(e, campo)}
                aria-label={`${campo} fila ${n}`}
                inputMode={numerico ? "decimal" : undefined}
                title={valor.length > 30 ? valor : undefined}
                className={`w-full bg-transparent px-2 py-1.5 text-xs outline-none focus:bg-orange-50 ${numerico ? "text-right tabular-nums" : ""}`}
              />
            )}
          </td>
        );
      })}
      <td className="whitespace-nowrap border-b px-1 py-1">
        <button type="button" onClick={onAgregar} title="Agregar fila debajo" aria-label={`Agregar fila debajo de la ${n}`} className="rounded p-1 text-slate-400 hover:bg-orange-50 hover:text-orange-600"><Plus className="h-3.5 w-3.5" /></button>
        <button type="button" onClick={onDuplicar} title="Duplicar fila" aria-label={`Duplicar fila ${n}`} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><Copy className="h-3.5 w-3.5" /></button>
        <button type="button" onClick={onQuitar} title="Eliminar fila" aria-label={`Eliminar fila ${n}`} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>
      </td>
    </tr>
  );
}

function Panel({ titulo, onCerrar, children }: { titulo: string; onCerrar: () => void; children: React.ReactNode }) {
  return (
    <aside className="flex w-[380px] max-w-[90vw] flex-shrink-0 flex-col border-l bg-white">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <h3 className="text-sm font-bold text-slate-800">{titulo}</h3>
        <button type="button" onClick={onCerrar} aria-label="Cerrar panel" className="rounded p-1 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">{children}</div>
    </aside>
  );
}

function PanelLlenarIA({
  formato, proyecto, onCerrar, onFilas,
}: {
  formato: FormatoApi;
  proyecto: string;
  onCerrar: () => void;
  onFilas: (filas: Valores[], notas: string) => void;
}) {
  const [archivo, setArchivo] = useState<File | null>(null);
  const [texto, setTexto] = useState("");
  const [instrucciones, setInstrucciones] = useState("");
  const [estado, setEstado] = useState("");
  const [error, setError] = useState("");
  const [trabajando, setTrabajando] = useState(false);

  const ejecutar = async () => {
    setTrabajando(true);
    setError("");
    try {
      let contenido = texto.trim();
      if (archivo) {
        setEstado(`Leyendo ${archivo.name}…`);
        const { textoDeArchivo } = await import("./lectorArchivos");
        contenido = `${contenido ? `${contenido}\n\n` : ""}Archivo ${archivo.name}:\n${await textoDeArchivo(archivo)}`;
      }
      if (contenido.length < 10) throw new Error("Pega un texto o elige un archivo para que la IA lo lea.");
      setEstado("La IA está pasando la información al formato… (puede tardar hasta un minuto)");
      const r = await api.iaLlenarFormato({
        nombre: formato.nombre,
        descripcion: formato.descripcion ?? "",
        campos: formato.campos,
        texto: contenido.slice(0, 60_000),
        instrucciones,
        valoresFijos: proyecto && formato.campos.includes(CAMPO_PROYECTO) ? { [CAMPO_PROYECTO]: proyecto } : {},
      });
      if (!r.filas.length) throw new Error("La IA no encontró filas para este formato en el contenido enviado.");
      onFilas(r.filas, r.notas);
    } catch (e) {
      setError(e instanceof Error ? e.message : "La IA no pudo leer el contenido.");
    } finally {
      setTrabajando(false);
      setEstado("");
    }
  };

  return (
    <Panel titulo="Llenar con IA" onCerrar={onCerrar}>
      <p className="text-[11px] text-slate-500">
        Sube un Excel, PDF o Word (presupuesto, APU, cotización, acta…) o pega el texto. La IA arma las filas con las columnas de este formato;
        quedan marcadas para que las revises antes de guardar.
      </p>
      <label className="flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-violet-300 bg-violet-50/50 px-3 py-3 text-xs font-semibold text-violet-800 hover:bg-violet-50">
        <FileUp className="h-4 w-4" />
        <span className="truncate">{archivo ? archivo.name : "Elegir archivo (.xlsx, .xls, .csv, .pdf, .docx, .txt)"}</span>
        <input type="file" accept=".xlsx,.xls,.csv,.pdf,.docx,.txt" className="hidden" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
      </label>
      <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={7} placeholder="…o pega aquí el texto o las filas copiadas" className="w-full rounded-md border px-2.5 py-2 text-xs" />
      <textarea value={instrucciones} onChange={(e) => setInstrucciones(e.target.value)} rows={3} maxLength={2000} placeholder="Indicaciones opcionales (ej.: solo el capítulo de redes, usa precios INVIAS Nariño 2026)" className="w-full rounded-md border px-2.5 py-2 text-xs" />
      {proyecto && formato.campos.includes(CAMPO_PROYECTO) && <p className="text-[11px] text-slate-500">Las filas quedarán en el proyecto <b>{proyecto}</b>.</p>}
      {estado && <p className="text-[11px] text-violet-700">{estado}</p>}
      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-2.5 py-2 text-[11px] text-red-700">{error}</p>}
      <button type="button" onClick={() => void ejecutar()} disabled={trabajando} className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-violet-600 px-3 py-2 text-xs font-bold text-white hover:bg-violet-700 disabled:opacity-50">
        <Sparkles className="h-3.5 w-3.5" />{trabajando ? "Procesando…" : "Leer y proponer filas"}
      </button>
    </Panel>
  );
}

function PanelRevision({
  formato, campos, filas, resolver, revision, onRevision, onIr, onCerrar,
}: {
  formato: FormatoApi;
  campos: string[];
  filas: Fila[];
  resolver: (filas: Fila[]) => Valores[];
  revision: { resumen: string; observaciones: ObservacionIAFormato[]; claves: string[] } | null;
  onRevision: (r: { resumen: string; observaciones: ObservacionIAFormato[]; claves: string[] } | null) => void;
  onIr: (clave: string) => void;
  onCerrar: () => void;
}) {
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState("");
  const revisar = async () => {
    setTrabajando(true);
    setError("");
    try {
      const lista = filas.slice(0, 600);
      const r = await api.iaRevisarFormato({ nombre: formato.nombre, descripcion: formato.descripcion ?? "", campos, filas: resolver(lista) });
      onRevision({ resumen: r.resumen, observaciones: r.observaciones, claves: lista.map((f) => f.clave) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "La IA no pudo revisar el formato.");
    } finally {
      setTrabajando(false);
    }
  };
  return (
    <Panel titulo="Revisión con IA" onCerrar={onCerrar}>
      <p className="text-[11px] text-slate-500">La IA revisa como interventor: campos vacíos, unidades, precios atípicos, cálculos y códigos. No cambia nada; tú decides qué corregir.</p>
      <button type="button" onClick={() => void revisar()} disabled={trabajando || !filas.length} className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-violet-600 px-3 py-2 text-xs font-bold text-white hover:bg-violet-700 disabled:opacity-50">
        <ShieldCheck className="h-3.5 w-3.5" />{trabajando ? "Revisando…" : revision ? "Revisar de nuevo" : `Revisar ${filas.length} fila(s)`}
      </button>
      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-2.5 py-2 text-[11px] text-red-700">{error}</p>}
      {revision && (
        <>
          {revision.resumen && <p className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-700">{revision.resumen}</p>}
          {!revision.observaciones.length && <p className="text-xs text-emerald-700">Sin observaciones.</p>}
          <ul className="space-y-2">
            {revision.observaciones.map((o, i) => {
              const clave = o.fila > 0 ? revision.claves[o.fila - 1] : undefined;
              return (
                <li key={i}>
                  <button type="button" disabled={!clave} onClick={() => clave && onIr(clave)} className={`w-full rounded-md border px-3 py-2 text-left text-[11px] ${COLOR_NIVEL[o.nivel]} ${clave ? "hover:brightness-95" : ""}`}>
                    <span className="font-bold uppercase">{o.nivel}</span>
                    {o.fila > 0 && <span> · fila {o.fila}</span>}
                    {o.campo && <span> · {o.campo}</span>}
                    <span className="mt-0.5 block">{o.mensaje}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Panel>
  );
}

function PanelTablaAnalizada({ formato, onAgregar, onCerrar }: { formato: FormatoApi; onAgregar: (v: Valores) => void; onCerrar: () => void }) {
  const [tablas, setTablas] = useState<ValorTablaApi[]>([]);
  const [tablaId, setTablaId] = useState("");
  const [filas, setFilas] = useState<string[][] | null>(null);
  const [busqueda, setBusqueda] = useState("");

  const cargar = useCallback(async (id: string) => {
    if (!formato.valorId) return;
    setTablaId(id);
    setFilas(null);
    try { setFilas((await api.valorTablaFilas(formato.valorId, id)).tabla.filas); } catch { setFilas([]); }
  }, [formato.valorId]);

  useEffect(() => {
    if (!formato.valorId) return;
    api.valorTablas(formato.valorId).then(({ tablas: lista }) => { setTablas(lista); if (lista[0]) void cargar(lista[0].id); }).catch(() => setTablas([]));
  }, [formato.valorId, cargar]);

  const tabla = tablas.find((t) => t.id === tablaId);
  const filtradas = useMemo(() => {
    const q = normalizarEtiqueta(busqueda);
    return (filas ?? []).filter((f) => !q || f.some((v) => normalizarEtiqueta(v).includes(q))).slice(0, 60);
  }, [filas, busqueda]);

  const aplicar = (fila: string[]) => {
    if (!tabla) return;
    const valores: Valores = {};
    for (const campo of formato.campos) {
      const i = tabla.columnas.findIndex((c) => normalizarEtiqueta(c.etiqueta) === normalizarEtiqueta(campo));
      if (i >= 0 && fila[i] !== undefined) valores[campo] = fila[i];
    }
    onAgregar(valores);
  };

  return (
    <Panel titulo={`Desde ${formato.valorNombre ?? "tabla analizada"}`} onCerrar={onCerrar}>
      {tablas.length > 1 && (
        <select value={tablaId} onChange={(e) => void cargar(e.target.value)} className="w-full rounded-md border px-2 py-1.5 text-xs">
          {tablas.map((t) => <option key={t.id} value={t.id}>{t.hoja} · {t.totalFilas} fila(s)</option>)}
        </select>
      )}
      <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar en la tabla…" className="w-full rounded-md border px-2.5 py-1.5 text-xs" />
      {filas === null ? <p className="text-xs text-slate-400">Cargando…</p> : !filtradas.length ? <p className="text-xs text-slate-400">Sin filas que coincidan.</p> : (
        <ul className="space-y-1">
          {filtradas.map((fila, i) => (
            <li key={i}><button type="button" onClick={() => aplicar(fila)} className="w-full rounded-md bg-slate-50 px-2 py-1.5 text-left text-[11px] text-slate-600 hover:bg-orange-50">{fila.filter(Boolean).slice(0, 3).join(" · ") || "(fila vacía)"}</button></li>
          ))}
        </ul>
      )}
      <p className="text-[10px] text-slate-400">Cada clic agrega una fila al final con las columnas que coinciden por nombre.</p>
    </Panel>
  );
}
