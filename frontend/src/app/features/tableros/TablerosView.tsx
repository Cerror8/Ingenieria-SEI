import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Circle,
  Clock,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  api,
  type EdtActividadApi,
  type ProyectoApi,
  type ProyectoAvanceTablero,
  type TableroApi,
} from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import type {
  ColumnaTablero,
  PrioridadTablero,
  TareaTablero,
  UsuarioAsignable,
} from "../../types";
import { CargandoModule, ErrorModule } from "../../components/DataState";
import { SectionHero } from "../../components/SectionHero";
import { calcularUrgencia, fechaCorta, type NivelUrgencia } from "../../lib/urgencia";
import { TableroProgreso } from "./TableroProgreso";
import { TareaDetalle } from "./TareaDetalle";
import { esAdministrativo } from "../../lib/permisos";
import type { Rol } from "../../types";

const COLUMNAS: {
  id: ColumnaTablero;
  titulo: string;
  dot: string;
  barra: string;
}[] = [
  { id: "por-hacer", titulo: "Por hacer", dot: "bg-slate-400", barra: "bg-slate-300" },
  { id: "en-curso", titulo: "En curso", dot: "bg-blue-500", barra: "bg-blue-500" },
  { id: "en-revision", titulo: "En revisión", dot: "bg-amber-500", barra: "bg-amber-500" },
  { id: "completado", titulo: "Completado", dot: "bg-green-500", barra: "bg-green-500" },
];

const PRIORIDAD_BADGE: Record<PrioridadTablero, string> = {
  Alta: "bg-red-50 text-red-700 border-red-200",
  Media: "bg-amber-50 text-amber-700 border-amber-200",
  Baja: "bg-sky-50 text-sky-700 border-sky-200",
};

const BORDE_URGENCIA: Record<NivelUrgencia, string> = {
  verde: "border-l-emerald-400",
  azul: "border-l-sky-400",
  amarillo: "border-l-amber-400",
  naranja: "border-l-orange-500",
  rojo: "border-l-rose-500",
  morado: "border-l-purple-600",
  "sin-fecha": "border-l-slate-200",
};

const LEYENDA_URGENCIA: { nivel: NivelUrgencia; titulo: string; punto: string }[] = [
  { nivel: "verde", titulo: "A tiempo", punto: "bg-emerald-500" },
  { nivel: "azul", titulo: "Programada", punto: "bg-sky-500" },
  { nivel: "amarillo", titulo: "Próxima", punto: "bg-amber-400" },
  { nivel: "naranja", titulo: "Esta semana", punto: "bg-orange-500" },
  { nivel: "rojo", titulo: "Urgente", punto: "bg-rose-500" },
  { nivel: "morado", titulo: "Vencida", punto: "bg-purple-600" },
];

type FiltroPlazo = "todos" | "cercanas" | "intermedias" | "largas" | "sin-fecha";

const PLAZOS: { id: FiltroPlazo; titulo: string }[] = [
  { id: "todos", titulo: "Todos los plazos" },
  { id: "cercanas", titulo: "Fechas cercanas (días)" },
  { id: "intermedias", titulo: "Fechas intermedias (semanas)" },
  { id: "largas", titulo: "Fechas largas (semanas)" },
  { id: "sin-fecha", titulo: "Sin fecha" },
];

const NIVELES_PLAZO: Record<Exclude<FiltroPlazo, "todos" | "sin-fecha">, NivelUrgencia[]> = {
  cercanas: ["morado", "rojo", "naranja", "amarillo"],
  intermedias: ["azul"],
  largas: ["verde"],
};

function iniciales(nombre: string) {
  return nombre
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((parte) => parte[0]?.toUpperCase() ?? "")
    .join("");
}

function AvatarResponsable({ nombre, fotoUrl }: { nombre: string; fotoUrl: string | null }) {
  const [rota, setRota] = useState(false);

  useEffect(() => setRota(false), [fotoUrl]);

  return (
    <div className="flex h-6 w-6 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#1F2937] text-[10px] font-bold text-white">
      {fotoUrl && !rota ? (
        <img
          src={fotoUrl}
          alt={nombre}
          referrerPolicy="no-referrer"
          onError={() => setRota(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        iniciales(nombre)
      )}
    </div>
  );
}

function esGestorDe(tarea: TareaTablero, usuarioId: string, rol: string) {
  return (
    esAdministrativo(rol as Rol) ||
    tarea.creadoPor === usuarioId ||
    tarea.proyectoLiderId === usuarioId ||
    tarea.tableroCreadoPor === usuarioId
  );
}

/** Valor del selector de proyecto para crear una tarea libre (sin proyecto). */
const TAREA_LIBRE = "__libre__";

const campoCls =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-[#F39200] focus:bg-white focus:ring-4 focus:ring-[#F39200]/15";

export function TablerosView({ onNavigate }: { onNavigate: (v: string) => void }) {
  const { usuario } = useAuth();
  const [tareas, setTareas] = useState<TareaTablero[]>([]);
  const [tableros, setTableros] = useState<TableroApi[]>([]);
  const [proyectosGeneral, setProyectosGeneral] = useState<ProyectoAvanceTablero[]>([]);
  const [usuariosAsignables, setUsuariosAsignables] = useState<UsuarioAsignable[]>([]);
  const [proyectos, setProyectos] = useState<ProyectoApi[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [plazo, setPlazo] = useState<FiltroPlazo>("todos");
  const [filtroProyecto, setFiltroProyecto] = useState("");
  const [filtroFase, setFiltroFase] = useState("");
  const [detalleAbierto, setDetalleAbierto] = useState<string | null>(null);
  const [mostrarFormulario, setMostrarFormulario] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [nueva, setNueva] = useState({
    titulo: "",
    descripcion: "",
    proyectoId: "",
    tableroId: "",
    responsableId: "",
    edtActividadId: "",
    prioridad: "Media" as PrioridadTablero,
    fechaLimite: "",
    etiqueta: "General",
  });
  const [edtActividades, setEdtActividades] = useState<EdtActividadApi[]>([]);
  const [cargandoEdt, setCargandoEdt] = useState(false);

  const cargarGeneral = useCallback(async () => {
    const datos = await api.tableroGeneral(filtroProyecto || undefined, filtroFase || undefined);
    setTareas(datos.tareas);
    setTableros(datos.tableros);
    setProyectosGeneral(datos.proyectos);
  }, [filtroProyecto, filtroFase]);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const [{ tableros: lista }, { usuarios }, { proyectos: listaProyectos }] =
        await Promise.all([api.tableros(), api.usuariosAsignables(), api.proyectos()]);
      setTableros(lista);
      setUsuariosAsignables(usuarios);
      setProyectos(listaProyectos);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al cargar el tablero.");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  useEffect(() => {
    let cancelado = false;
    void cargarGeneral().catch(() => {
      if (!cancelado) setAviso("No se pudo actualizar el tablero general.");
    });
    return () => {
      cancelado = true;
    };
  }, [cargarGeneral]);

  useEffect(() => {
    if (!filtroProyecto) {
      setFiltroFase("");
      return;
    }
    setFiltroFase((actual) => {
      if (!actual) return actual;
      const sigueExistiendo = tableros.some(
        (t) => t.faseId === actual && t.proyectoId === filtroProyecto,
      );
      return sigueExistiendo ? actual : "";
    });
  }, [filtroProyecto, tableros]);

  useEffect(() => {
    if (!mostrarFormulario || !nueva.proyectoId || nueva.proyectoId === TAREA_LIBRE) {
      setEdtActividades([]);
      return;
    }
    let cancelado = false;
    setCargandoEdt(true);
    void api
      .edt(nueva.proyectoId)
      .then(({ actividades }) => {
        if (!cancelado) setEdtActividades(actividades);
      })
      .catch(() => {
        if (!cancelado) setEdtActividades([]);
      })
      .finally(() => {
        if (!cancelado) setCargandoEdt(false);
      });
    return () => {
      cancelado = true;
    };
  }, [mostrarFormulario, nueva.proyectoId]);

  const fasesDisponibles = useMemo(() => {
    const mapa = new Map<string, string>();
    for (const item of tableros) {
      if (!item.faseId || !item.faseNombre) continue;
      if (filtroProyecto && item.proyectoId !== filtroProyecto) continue;
      mapa.set(item.faseId, item.faseNombre);
    }
    return [...mapa.entries()].map(([id, nombre]) => ({ id, nombre }));
  }, [tableros, filtroProyecto]);

  const tablerosDelProyecto = useMemo(
    () => tableros.filter((item) => item.proyectoId === nueva.proyectoId),
    [tableros, nueva.proyectoId],
  );

  const tableroElegido = useMemo(
    () => tableros.find((item) => item.id === nueva.tableroId) ?? null,
    [tableros, nueva.tableroId],
  );

  const filtradas = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();
    return tareas.filter((tarea) => {
      const coincideTexto =
        !texto ||
        [
          tarea.titulo,
          tarea.responsable,
          tarea.etiqueta,
          tarea.descripcion,
          tarea.proyectoNombre ?? "",
          tarea.proyectoId ?? "",
          tarea.faseNombre ?? "",
          tarea.edtActividadNombre ?? "",
        ]
          .join(" ")
          .toLowerCase()
          .includes(texto);
      const nivel = calcularUrgencia(tarea.fechaLimite).nivel;
      const coincidePlazo =
        plazo === "todos" ||
        (plazo === "sin-fecha" && nivel === "sin-fecha") ||
        (plazo !== "sin-fecha" && NIVELES_PLAZO[plazo].includes(nivel));
      return coincideTexto && coincidePlazo;
    });
  }, [tareas, busqueda, plazo]);

  const actualizarTarea = useCallback((actualizada: TareaTablero) => {
    setTareas((prev) => prev.map((tarea) => (tarea.id === actualizada.id ? actualizada : tarea)));
  }, []);

  async function eliminarTarea(id: string) {
    const tarea = tareas.find((item) => item.id === id);
    if (!tarea) return;
    const anteriores = tareas;
    setTareas((prev) => prev.filter((item) => item.id !== id));
    try {
      await api.eliminarTarea(tarea.tableroId, id);
    } catch (e) {
      setTareas(anteriores);
      setAviso(e instanceof Error ? e.message : "No se pudo eliminar la tarea.");
    }
  }

  const cerrarDetalle = useCallback(() => setDetalleAbierto(null), []);

  const actualizarContadores = useCallback(
    (tareaId: string, cambios: { comentarios?: number; adjuntos?: number }) => {
      setTareas((prev) =>
        prev.map((tarea) => (tarea.id === tareaId ? { ...tarea, ...cambios } : tarea)),
      );
    },
    [],
  );

  const tareaDetalle = detalleAbierto
    ? (tareas.find((tarea) => tarea.id === detalleAbierto) ?? null)
    : null;
  const puedeEliminar = esAdministrativo(usuario?.rol);

  function tableroDe(tarea: TareaTablero): TableroApi {
    return {
      id: tarea.tableroId,
      nombre: tarea.tableroNombre ?? "Tablero",
      descripcion: "",
      proyectoId: tarea.tableroProyectoId,
      proyectoNombre: tarea.proyectoNombre,
      faseId: tarea.tableroFaseId,
      faseNombre: tarea.faseNombre,
      tipo: tarea.tableroTipo ?? "Manual",
      creadoPor: tarea.tableroCreadoPor,
      creadoPorNombre: tarea.tableroCreadoPorNombre,
    };
  }

  function abrirNuevaTarea() {
    const delProyecto = tableros.filter((item) => item.proyectoId === filtroProyecto);
    const destino =
      delProyecto.find((item) => filtroFase && item.faseId === filtroFase) ??
      delProyecto.find((item) => item.tipo === "Fase") ??
      delProyecto[0] ??
      null;
    setNueva((prev) => ({
      ...prev,
      proyectoId:
        filtroProyecto === "libres" ? TAREA_LIBRE : destino?.proyectoId ?? filtroProyecto ?? "",
      tableroId: destino?.id ?? "",
      etiqueta: destino?.faseNombre ?? "General",
    }));
    setMostrarFormulario(true);
  }

  async function crearTarea(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const esLibre = nueva.proyectoId === TAREA_LIBRE;
    if (!nueva.titulo.trim() || !nueva.proyectoId || (!esLibre && !nueva.tableroId)) return;

    setGuardando(true);
    try {
      const comunes = {
        titulo: nueva.titulo.trim(),
        descripcion: nueva.descripcion.trim(),
        responsableId: nueva.responsableId || null,
        prioridad: nueva.prioridad,
        fechaLimite: nueva.fechaLimite || null,
        etiqueta: nueva.etiqueta.trim() || "General",
      };
      const { tarea } = esLibre
        ? await api.crearTareaLibre(comunes)
        : await api.crearTarea(nueva.tableroId, {
            ...comunes,
            proyectoId: nueva.proyectoId,
            edtActividadId: nueva.edtActividadId || null,
          });
      setTareas((prev) => [...prev, tarea]);
      setNueva({
        titulo: "",
        descripcion: "",
        proyectoId: "",
        tableroId: "",
        responsableId: "",
        edtActividadId: "",
        prioridad: "Media",
        fechaLimite: "",
        etiqueta: "General",
      });
      setMostrarFormulario(false);
      void cargarGeneral().catch(() => undefined);
    } catch (e) {
      setAviso(e instanceof Error ? e.message : "No se pudo crear la tarea.");
    } finally {
      setGuardando(false);
    }
  }

  if (cargando) return <CargandoModule mensaje="Cargando tablero de trabajo…" />;
  if (error) return <ErrorModule mensaje={error} onRetry={() => void cargar()} />;

  const contexto = filtroProyecto === "libres"
    ? "Tareas libres"
    : filtroProyecto
    ? proyectosGeneral.find((p) => p.id === filtroProyecto)?.nombre ?? filtroProyecto
    : "Todos los proyectos";

  return (
    <div className="space-y-5">
      <SectionHero
        eyebrow="Área proyectos"
        icon={CalendarDays}
        title="Tareas generales"
        subtitle={`${contexto} · Actividades y tareas de todas las fases y tableros`}
        actions={
          <button
            type="button"
            onClick={abrirNuevaTarea}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#F39200] px-4 py-2 text-sm font-semibold text-[#1B1B1B] shadow-sm transition-colors hover:bg-[#FFAA2B]"
          >
            <Plus className="h-4 w-4" />
            Nueva tarea
          </button>
        }
        kpis={[
          { label: "Tareas", value: tareas.length, icon: Circle },
          { label: "En curso", value: tareas.filter((t) => t.columna === "en-curso").length, icon: Clock },
          { label: "En revisión", value: tareas.filter((t) => t.columna === "en-revision").length, icon: Search },
          { label: "Completadas", value: tareas.filter((t) => t.columna === "completado").length, icon: CheckCircle2 },
        ]}
      />

      {aviso && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
          <p className="text-xs font-medium text-amber-800">{aviso}</p>
          <button type="button" onClick={() => setAviso(null)} aria-label="Cerrar aviso">
            <X className="h-4 w-4 text-amber-600" />
          </button>
        </div>
      )}

      <div className="rounded-lg border border-slate-200/80 bg-white px-4 py-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
            Tablero guía
          </span>
          <span className="text-xs font-medium text-gray-400">
            {filtradas.length} de {tareas.length} tareas
          </span>
        </div>

        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative min-w-0 flex-1 sm:min-w-[180px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar tarea, proyecto, fase o responsable…"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-gray-700 outline-none transition focus:border-[#F39200] focus:bg-white focus:ring-4 focus:ring-[#F39200]/15"
            />
          </div>
          <select
            value={filtroProyecto}
            onChange={(e) => setFiltroProyecto(e.target.value)}
            aria-label="Filtrar por proyecto"
            className="truncate rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-600 outline-none focus:border-[#F39200] sm:max-w-[280px]"
          >
            <option value="">Todos los proyectos</option>
            <option value="libres">Tareas libres (sin proyecto)</option>
            {proyectosGeneral.map((proyecto) => (
              <option key={proyecto.id} value={proyecto.id}>
                {proyecto.id} · {proyecto.nombre}
              </option>
            ))}
          </select>
          <select
            value={filtroFase}
            onChange={(e) => setFiltroFase(e.target.value)}
            aria-label="Filtrar por fase"
            disabled={fasesDisponibles.length === 0}
            className="truncate rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-600 outline-none focus:border-[#F39200] disabled:opacity-50 sm:max-w-[220px]"
          >
            <option value="">Todas las fases</option>
            {fasesDisponibles.map((fase) => (
              <option key={fase.id} value={fase.id}>
                {fase.nombre}
              </option>
            ))}
          </select>
          <select
            value={plazo}
            onChange={(e) => setPlazo(e.target.value as FiltroPlazo)}
            aria-label="Filtrar por plazo"
            className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-600 outline-none focus:border-[#F39200]"
          >
            {PLAZOS.map((opcion) => (
              <option key={opcion.id} value={opcion.id}>
                {opcion.titulo}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-slate-100 bg-white px-4 py-2.5 text-[11px] font-medium text-slate-500">
        <span className="font-bold uppercase tracking-wide text-slate-400">Urgencia por fecha</span>
        {LEYENDA_URGENCIA.map((nivel) => (
          <span key={nivel.nivel} className="inline-flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${nivel.punto}`} />
            {nivel.titulo}
          </span>
        ))}
        <span className="text-[10px] font-normal text-slate-400">
          El color se intensifica al acercarse la fecha límite.
        </span>
      </div>

      <TableroProgreso tareas={tareas} />

      <PendientesPorResponsable
        tareas={filtradas}
        activo={busqueda}
        onElegir={(nombre) => setBusqueda((actual) => (actual === nombre ? "" : nombre))}
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
        {COLUMNAS.map((columna) => {
          // En "Por hacer" con todos los proyectos: cada proyecto con su porcentaje y, debajo,
          // todas sus tareas por hacer. Luego las tareas libres y, al final, los proyectos sin pendientes.
          const resumenProyectos = columna.id === "por-hacer" && !filtroProyecto;
          const enCurso = columna.id === "en-curso";
          const ordenProyecto = new Map(proyectosGeneral.map((p, i) => [p.id, i]));
          const tareasColumna = filtradas
            .filter((tarea) => tarea.columna === columna.id)
            .sort((a, b) => {
              if (resumenProyectos) {
                const pa = a.proyectoId ? ordenProyecto.get(a.proyectoId) ?? 9_998 : 9_999;
                const pb = b.proyectoId ? ordenProyecto.get(b.proyectoId) ?? 9_998 : 9_999;
                if (pa !== pb) return pa - pb;
              }
              // En curso: primero lo más próximo a vencer, para que el jefe vea lo urgente.
              if (enCurso || resumenProyectos) return (a.fechaLimite || "9999").localeCompare(b.fechaLimite || "9999");
              return 0;
            });
          const textoBusqueda = busqueda.trim().toLowerCase();
          const conPendientes = new Set(tareasColumna.map((t) => t.proyectoId).filter(Boolean));
          const proyectosColumna = resumenProyectos
            ? proyectosGeneral.filter(
                (p) =>
                  !conPendientes.has(p.id) &&
                  (!textoBusqueda || `${p.id} ${p.nombre}`.toLowerCase().includes(textoBusqueda)),
              )
            : [];
          const proyectoPorId = new Map(proyectosGeneral.map((p) => [p.id, p]));
          const encabezadoProyecto = (proyecto: (typeof proyectosGeneral)[number], compacto = false) => {
            const avance = Math.max(0, Math.min(100, Math.round(proyecto.avance ?? 0)));
            const total = proyecto.total ?? 0;
            const pctTareas = total ? Math.round(((proyecto.completadas ?? 0) / total) * 100) : 0;
            return (
              <button
                key={`proyecto-${proyecto.id}`}
                type="button"
                onClick={() => setFiltroProyecto(proyecto.id)}
                title="Ver solo las tareas de este proyecto"
                className={`block w-full rounded-lg border border-l-4 border-slate-200 border-l-[#F39200] text-left shadow-sm transition hover:shadow-md ${
                  compacto ? "bg-white/70 p-2" : "bg-orange-50/60 p-3"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 text-sm font-semibold leading-snug text-slate-800">
                    <span className="block truncate text-[10px] font-bold uppercase tracking-wide text-slate-400">
                      {proyecto.id}
                    </span>
                    <span className={compacto ? "block truncate text-xs" : ""}>{proyecto.nombre}</span>
                  </p>
                  <span className={`shrink-0 font-bold text-[#C2410C] ${compacto ? "text-sm" : "text-lg"}`}>{avance}%</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-[#F39200]" style={{ width: `${avance}%` }} />
                </div>
                <p className="mt-1.5 text-[10px] font-semibold text-slate-500">
                  Avance del proyecto · Tareas {proyecto.completadas ?? 0}/{total} ({pctTareas}%)
                  {proyecto.porHacer ? ` · ${proyecto.porHacer} por hacer` : " · sin pendientes"}
                  {proyecto.enCurso ? ` · ${proyecto.enCurso} en curso` : ""}
                </p>
              </button>
            );
          };

          return (
            <section
              key={columna.id}
              className={`flex min-h-[360px] flex-col rounded-xl border sm:min-h-[420px] ${
                enCurso
                  ? "border-blue-300 bg-blue-50/60 shadow-md ring-1 ring-blue-200 md:col-span-2 xl:col-span-2"
                  : "border-slate-200 bg-slate-50/80"
              }`}
            >
              <header className={`flex items-center justify-between gap-2 border-b px-4 py-3 ${enCurso ? "border-blue-200 bg-blue-600 text-white rounded-t-xl" : "border-slate-200"}`}>
                <div className="flex items-center gap-2">
                  <span className={`h-2.5 w-2.5 rounded-full ${enCurso ? "bg-white" : columna.dot}`} />
                  <h2 className={`font-bold ${enCurso ? "text-base text-white" : "text-sm text-slate-700"}`}>
                    {columna.titulo}
                    {enCurso && <span className="ml-2 text-[11px] font-medium text-blue-100">lo que el equipo está haciendo ahora</span>}
                  </h2>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${enCurso ? "bg-blue-500/60 text-white" : "bg-white text-slate-500"}`}>
                    {tareasColumna.length + proyectosColumna.length}
                  </span>
                </div>
                <div className={`h-1 w-8 rounded-full ${columna.barra}`} />
              </header>

              <div className={`max-h-[640px] flex-1 overflow-y-auto p-3 ${enCurso ? "grid content-start gap-3 sm:grid-cols-2" : "space-y-3"}`}>
                {tareasColumna.map((tarea, indice) => {
                  const anterior = tareasColumna[indice - 1];
                  const nuevoGrupo = resumenProyectos && (indice === 0 || anterior.proyectoId !== tarea.proyectoId);
                  const proyectoGrupo = tarea.proyectoId ? proyectoPorId.get(tarea.proyectoId) : null;
                  const completada = tarea.columna === "completado";
                  const urgencia = calcularUrgencia(tarea.fechaLimite);
                  const esAsignado = Boolean(usuario && tarea.responsableId === usuario.id);
                  const esGestor = Boolean(
                    usuario && esGestorDe(tarea, usuario.id, usuario.rol),
                  );

                  return (
                    <Fragment key={tarea.id}>
                    {nuevoGrupo &&
                      (proyectoGrupo ? (
                        encabezadoProyecto(proyectoGrupo)
                      ) : (
                        <p className="rounded-lg border border-l-4 border-slate-200 border-l-sky-400 bg-sky-50/70 px-3 py-2 text-xs font-bold text-sky-800">
                          Tareas libres (sin proyecto)
                        </p>
                      ))}
                    <article
                      className={`group rounded-lg border border-l-4 bg-white p-3 shadow-sm transition hover:shadow-md ${
                        completada ? "border-l-emerald-400 opacity-90" : BORDE_URGENCIA[urgencia.nivel]
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap gap-1">
                          <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#9A3412]">
                            {tarea.etiqueta}
                          </span>
                          {tarea.faseNombre && (
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">
                              {tarea.faseNombre}
                            </span>
                          )}
                        </div>
                        {puedeEliminar && (
                          <button
                            type="button"
                            onClick={() => void eliminarTarea(tarea.id)}
                            aria-label={`Eliminar ${tarea.titulo}`}
                            className="rounded p-1 text-slate-300 transition hover:bg-red-50 hover:text-red-600 sm:opacity-0 sm:group-hover:opacity-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setDetalleAbierto(tarea.id)}
                        className="mt-2 block w-full rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/40"
                      >
                        <h3
                          className={`text-sm font-semibold leading-snug ${
                            completada ? "text-slate-500 line-through" : "text-slate-800"
                          }`}
                        >
                          {tarea.titulo}
                        </h3>
                        {tarea.descripcion && (
                          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500">
                            {tarea.descripcion}
                          </p>
                        )}
                        <p className="mt-2 truncate text-[10px] font-semibold text-slate-400">
                          {tarea.proyectoId
                            ? `${tarea.proyectoId} · ${tarea.proyectoNombre ?? "Proyecto"}`
                            : "Sin proyecto"}
                        </p>
                        {tarea.edtActividadNombre && (
                          <p
                            className="mt-1 truncate text-[10px] font-semibold text-orange-600"
                            title={`Actividad EDT: ${tarea.edtActividadNombre}`}
                          >
                            EDT · {tarea.edtActividadNombre}
                          </p>
                        )}
                      </button>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${PRIORIDAD_BADGE[tarea.prioridad]}`}
                        >
                          {tarea.prioridad}
                        </span>
                        <span
                          title={completada ? "Tarea completada" : `${urgencia.etiqueta} · ${urgencia.restante}`}
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            completada
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : urgencia.badge
                          }`}
                        >
                          <CalendarDays className="h-3 w-3 shrink-0" />
                          <span className="truncate">
                            {fechaCorta(tarea.fechaLimite)}
                            {!completada && tarea.fechaLimite ? ` · ${urgencia.restante}` : ""}
                          </span>
                        </span>
                      </div>

                      <div className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-2.5">
                        <AvatarResponsable
                          nombre={tarea.responsable}
                          fotoUrl={tarea.responsableFoto}
                        />
                        <span className="truncate text-[11px] font-medium text-slate-500">
                          {tarea.responsable}
                        </span>
                        <button
                          type="button"
                          onClick={() => setDetalleAbierto(tarea.id)}
                          title="Comentarios y adjuntos"
                          className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] font-semibold text-slate-400 transition hover:bg-white hover:text-[#C2410C]"
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          {tarea.comentarios}
                          <Paperclip className="ml-1 h-3.5 w-3.5" />
                          {tarea.adjuntos}
                        </button>
                        {completada ? (
                          <CheckCircle2 className="h-4 w-4 text-green-500" />
                        ) : tarea.columna === "en-curso" ? (
                          <Clock className="h-4 w-4 text-blue-500" />
                        ) : (
                          <Circle className="h-4 w-4 text-slate-300" />
                        )}
                      </div>

                      {tarea.columna === "por-hacer" && esAsignado && (
                        <button
                          type="button"
                          onClick={() => setDetalleAbierto(tarea.id)}
                          className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-blue-700"
                        >
                          Entendido, iniciar tarea
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      )}

                      {tarea.columna === "en-curso" && esAsignado && (
                        <button
                          type="button"
                          onClick={() => setDetalleAbierto(tarea.id)}
                          className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-[11px] font-semibold text-amber-800 transition hover:bg-amber-100"
                        >
                          Comentar avance y adjuntar evidencia
                        </button>
                      )}

                      {tarea.columna === "en-revision" && esGestor && (
                        <button
                          type="button"
                          onClick={() => setDetalleAbierto(tarea.id)}
                          className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#C2410C] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#9A3412]"
                        >
                          Revisar entrega
                        </button>
                      )}

                      {tarea.columna === "por-hacer" && !tarea.responsableId && esGestor && (
                        <button
                          type="button"
                          onClick={() => setDetalleAbierto(tarea.id)}
                          className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:border-[#EA580C] hover:text-[#C2410C]"
                        >
                          Asignar responsable
                        </button>
                      )}
                    </article>
                    </Fragment>
                  );
                })}

                {resumenProyectos && (
                  <button
                    type="button"
                    onClick={() => onNavigate("projects")}
                    className="w-full rounded-lg border border-dashed border-slate-300 px-3 py-2 text-[11px] font-semibold text-slate-500 transition hover:border-[#EA580C] hover:text-[#C2410C]"
                  >
                    Ir a Proyectos
                  </button>
                )}

                {proyectosColumna.length > 0 && (
                  <div className="space-y-2 border-t border-dashed border-slate-300 pt-3">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Proyectos sin tareas por hacer</p>
                    {proyectosColumna.map((proyecto) => encabezadoProyecto(proyecto, true))}
                  </div>
                )}

                {tareasColumna.length === 0 && proyectosColumna.length === 0 && (
                  <p className="rounded-lg border border-dashed border-slate-300 px-3 py-6 text-center text-xs text-slate-400">
                    No hay tareas en esta columna
                  </p>
                )}
              </div>
            </section>
          );
        })}
      </div>

      <p className="text-[11px] text-slate-400">
        El tablero general reúne todas las fases y tableros. La persona asignada confirma el
        inicio, entrega con comentario y evidencia, y quien creó la tarea o lidera el proyecto
        aprueba o devuelve. Los documentos y requisitos del EDT bloquean la aprobación hasta
        cumplirse.
      </p>

      {mostrarFormulario && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 sm:items-center">
          <div className="my-auto w-full max-w-lg rounded-xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-800">Nueva tarea</h2>
                <p className="text-xs text-slate-500">
                  {tableroElegido?.faseNombre
                    ? `Se agregará al tablero de la fase ${tableroElegido.faseNombre}.`
                    : nueva.proyectoId === TAREA_LIBRE
                      ? "Tarea libre, sin proyecto."
                      : "Selecciona el proyecto y la fase, o crea una tarea libre."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMostrarFormulario(false)}
                aria-label="Cerrar"
                className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={crearTarea} className="space-y-4 px-5 py-5">
              <div className="space-y-1.5">
                <label htmlFor="proyecto-tarea" className="text-xs font-semibold text-slate-700">
                  Proyecto <span className="text-red-500">*</span>
                </label>
                <select
                  id="proyecto-tarea"
                  required
                  value={nueva.proyectoId}
                  onChange={(e) =>
                    setNueva((prev) => ({
                      ...prev,
                      proyectoId: e.target.value,
                      tableroId: "",
                      edtActividadId: "",
                      etiqueta: "General",
                    }))
                  }
                  className={campoCls}
                >
                  <option value="">Selecciona un proyecto</option>
                  <option value={TAREA_LIBRE}>Tarea libre (sin proyecto)</option>
                  {proyectos.map((proyecto) => (
                    <option key={proyecto.id} value={proyecto.id}>
                      {proyecto.id} · {proyecto.nombre}
                    </option>
                  ))}
                </select>
              </div>

              {nueva.proyectoId === TAREA_LIBRE && (
                <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] leading-relaxed text-sky-800">
                  Tarea libre: no pertenece a ningún proyecto ni al EDT, pero tiene responsable,
                  fecha límite, comentarios, evidencias, revisión y aprobación como cualquier otra.
                </p>
              )}

              {nueva.proyectoId !== TAREA_LIBRE && (
              <>
              <div className="space-y-1.5">
                <label htmlFor="tablero-tarea" className="text-xs font-semibold text-slate-700">
                  Fase / tablero <span className="text-red-500">*</span>
                </label>
                <select
                  id="tablero-tarea"
                  required
                  value={nueva.tableroId}
                  disabled={!nueva.proyectoId || tablerosDelProyecto.length === 0}
                  onChange={(e) => {
                    const elegido = tableros.find((item) => item.id === e.target.value);
                    setNueva((prev) => ({
                      ...prev,
                      tableroId: e.target.value,
                      edtActividadId: "",
                      etiqueta: elegido?.faseNombre ?? "General",
                    }));
                  }}
                  className={`${campoCls} disabled:opacity-70`}
                >
                  <option value="">
                    {!nueva.proyectoId
                      ? "Selecciona primero un proyecto"
                      : tablerosDelProyecto.length === 0
                        ? "El proyecto aún no tiene tableros EDT"
                        : "Selecciona la fase"}
                  </option>
                  {tablerosDelProyecto.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.faseNombre ? `Fase · ${item.faseNombre}` : item.nombre}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="edt-tarea" className="text-xs font-semibold text-slate-700">
                  Actividad EDT
                </label>
                <select
                  id="edt-tarea"
                  value={nueva.edtActividadId}
                  onChange={(e) =>
                    setNueva((prev) => ({ ...prev, edtActividadId: e.target.value }))
                  }
                  disabled={!nueva.proyectoId || cargandoEdt}
                  className={campoCls}
                >
                  <option value="">
                    {!nueva.proyectoId
                      ? "Selecciona primero un proyecto"
                      : cargandoEdt
                        ? "Cargando actividades…"
                        : "Sin vincular al EDT"}
                  </option>
                  {[...edtActividades]
                    .filter((actividad) => !tableroElegido?.faseId || actividad.faseId === tableroElegido.faseId)
                    .sort((a, b) => a.etapa - b.etapa || a.orden - b.orden)
                    .map((actividad) => (
                      <option key={actividad.id} value={actividad.id}>
                        {actividad.padreId ? "↳ " : ""}E{actividad.etapa} ·{" "}
                        {actividad.nombre || "Sin nombre"}
                      </option>
                    ))}
                </select>
                <p className="text-[11px] text-slate-400">
                  Al aprobar la tarea, la actividad del EDT y el avance del proyecto se actualizan
                  solos.
                </p>
              </div>
              </>
              )}

              <div className="space-y-1.5">
                <label htmlFor="titulo" className="text-xs font-semibold text-slate-700">
                  Título
                </label>
                <input
                  id="titulo"
                  required
                  value={nueva.titulo}
                  onChange={(e) => setNueva((prev) => ({ ...prev, titulo: e.target.value }))}
                  placeholder="Ej. Revisar cantidades de obra del ítem 2.1"
                  className={campoCls}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="descripcion" className="text-xs font-semibold text-slate-700">
                  Descripción
                </label>
                <textarea
                  id="descripcion"
                  rows={2}
                  value={nueva.descripcion}
                  onChange={(e) => setNueva((prev) => ({ ...prev, descripcion: e.target.value }))}
                  placeholder="Detalle breve de la tarea"
                  className={campoCls}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="responsable" className="text-xs font-semibold text-slate-700">
                    Responsable
                  </label>
                  <select
                    id="responsable"
                    value={nueva.responsableId}
                    onChange={(e) =>
                      setNueva((prev) => ({ ...prev, responsableId: e.target.value }))
                    }
                    className={campoCls}
                  >
                    <option value="">Sin asignar</option>
                    {usuariosAsignables.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.nombre}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-400">
                    Solo tú o el líder del proyecto pueden cambiarlo después.
                  </p>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="etiqueta" className="text-xs font-semibold text-slate-700">
                    Etiqueta
                  </label>
                  <input
                    id="etiqueta"
                    value={nueva.etiqueta}
                    onChange={(e) => setNueva((prev) => ({ ...prev, etiqueta: e.target.value }))}
                    className={campoCls}
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="prioridad" className="text-xs font-semibold text-slate-700">
                    Prioridad
                  </label>
                  <select
                    id="prioridad"
                    value={nueva.prioridad}
                    onChange={(e) =>
                      setNueva((prev) => ({
                        ...prev,
                        prioridad: e.target.value as PrioridadTablero,
                      }))
                    }
                    className={campoCls}
                  >
                    <option value="Alta">Alta</option>
                    <option value="Media">Media</option>
                    <option value="Baja">Baja</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="fecha" className="text-xs font-semibold text-slate-700">
                    Fecha límite
                  </label>
                  <input
                    id="fecha"
                    type="date"
                    value={nueva.fechaLimite}
                    onChange={(e) =>
                      setNueva((prev) => ({ ...prev, fechaLimite: e.target.value }))
                    }
                    className={campoCls}
                  />
                </div>
              </div>

              <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-500">
                La tarea inicia en “Por hacer”. La persona asignada deberá confirmar con
                “Entendido” antes de pasar a “En curso”. El color de la tarjeta cambiará según la
                cercanía de la fecha límite.
              </p>

              <div className="flex flex-col-reverse justify-end gap-2 pt-1 sm:flex-row">
                <button
                  type="button"
                  onClick={() => setMostrarFormulario(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardando}
                  className="rounded-lg bg-[#C2410C] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#9A3412] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {guardando ? "Guardando…" : "Crear tarea"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {tareaDetalle && usuario && (
        <TareaDetalle
          tableroId={tareaDetalle.tableroId}
          tablero={tableroDe(tareaDetalle)}
          tarea={tareaDetalle}
          usuario={usuario}
          usuariosAsignables={usuariosAsignables}
          onCerrar={cerrarDetalle}
          onContadores={actualizarContadores}
          onTareaActualizada={actualizarTarea}
          onAviso={setAviso}
        />
      )}
    </div>
  );
}

/** Resumen para el jefe: quién tiene qué pendiente (en curso, por hacer, en revisión y vencidas). */
function PendientesPorResponsable({
  tareas,
  activo,
  onElegir,
}: {
  tareas: TareaTablero[];
  activo: string;
  onElegir: (nombre: string) => void;
}) {
  const filas = useMemo(() => {
    const mapa = new Map<string, { nombre: string; foto: string | null; enCurso: number; porHacer: number; enRevision: number; vencidas: number; proxima: string | null }>();
    for (const t of tareas) {
      if (t.columna === "completado") continue;
      const nombre = t.responsable || "Sin asignar";
      const fila = mapa.get(nombre) ?? { nombre, foto: t.responsableFoto ?? null, enCurso: 0, porHacer: 0, enRevision: 0, vencidas: 0, proxima: null };
      if (t.columna === "en-curso") fila.enCurso += 1;
      else if (t.columna === "por-hacer") fila.porHacer += 1;
      else if (t.columna === "en-revision") fila.enRevision += 1;
      if (calcularUrgencia(t.fechaLimite).nivel === "morado") fila.vencidas += 1;
      if (t.fechaLimite && (!fila.proxima || t.fechaLimite < fila.proxima)) fila.proxima = t.fechaLimite;
      mapa.set(nombre, fila);
    }
    return [...mapa.values()].sort((a, b) => b.vencidas - a.vencidas || b.enCurso - a.enCurso || b.porHacer - a.porHacer);
  }, [tareas]);

  if (!filas.length) return null;
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-bold text-slate-800">Pendientes por responsable</h2>
        <p className="text-[11px] text-slate-400">Clic en una persona para ver solo sus tareas; otro clic quita el filtro.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-left text-[10px] uppercase tracking-wide text-slate-400">
              <th className="py-2 pr-2">Responsable</th>
              <th className="py-2 pr-2 text-right text-blue-700">En curso</th>
              <th className="py-2 pr-2 text-right">Por hacer</th>
              <th className="py-2 pr-2 text-right">En revisión</th>
              <th className="py-2 pr-2 text-right text-purple-700">Vencidas</th>
              <th className="py-2 text-right">Próximo vencimiento</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr
                key={f.nombre}
                onClick={() => onElegir(f.nombre)}
                className={`cursor-pointer border-b border-slate-100 transition hover:bg-orange-50/60 ${activo === f.nombre ? "bg-orange-50" : ""}`}
              >
                <td className="py-2 pr-2">
                  <span className="flex items-center gap-2">
                    <AvatarResponsable nombre={f.nombre} fotoUrl={f.foto} />
                    <span className="font-semibold text-slate-700">{f.nombre}</span>
                  </span>
                </td>
                <td className="py-2 pr-2 text-right text-sm font-bold text-blue-700">{f.enCurso}</td>
                <td className="py-2 pr-2 text-right">{f.porHacer}</td>
                <td className="py-2 pr-2 text-right">{f.enRevision}</td>
                <td className={`py-2 pr-2 text-right font-bold ${f.vencidas ? "text-purple-700" : "text-slate-300"}`}>{f.vencidas}</td>
                <td className="py-2 text-right text-slate-500">{f.proxima ? fechaCorta(f.proxima) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
