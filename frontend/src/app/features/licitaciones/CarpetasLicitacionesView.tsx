import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  Briefcase,
  ChevronRight,
  Download,
  Eye,
  FileText,
  Folder,
  FolderArchive,
  FolderPlus,
  Pencil,
  Trash2,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import {
  api,
  type ArchivoLicitacionApi,
  type CarpetaLicitacionApi,
  type CatalogosLicitacionApi,
  type NuevaCarpetaLicitacion,
  type SeccionLicitacion,
} from "../../api/client";
import { CargandoModule, ErrorModule } from "../../components/DataState";
import { SectionHero } from "../../components/SectionHero";
import { SegmentedTabs } from "../../components/SegmentedTabs";
import { fmt } from "../../lib/format";

const campoCls =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-[#F39200] focus:ring-2 focus:ring-[#F39200]/20";

const SECCIONES: { id: SeccionLicitacion; label: string }[] = [
  { id: "personales", label: "1. Documentos personales" },
  { id: "experiencia", label: "2. Experiencia de contratación" },
];

const hoy = () => new Date().toISOString().slice(0, 10);
const sinExtension = (nombre: string) => nombre.replace(/\.[^.]+$/, "");
const extension = (nombre: string) => nombre.match(/\.[^.]+$/)?.[0].toLowerCase() ?? "";
const smmlvFmt = (n: number | null) =>
  n == null ? "—" : `${n.toLocaleString("es-CO", { maximumFractionDigits: 2 })} SMMLV`;
const tamanoFmt = (bytes: number | null) =>
  !bytes ? "—" : bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** Nombre final que tendrá el archivo (mismo criterio que el servidor). */
function nombreFinal(nombre: string, original: string, fecha: string) {
  const ext = extension(original);
  let base = (nombre || sinExtension(original)).trim();
  if (ext && base.toLowerCase().endsWith(ext)) base = base.slice(0, -ext.length);
  base = base.replace(/^\d{4}-\d{2}-\d{2}\s*[-_]?\s*/, "").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  return `${fecha || "AAAA-MM-DD"} ${base || "Documento"}${ext}`;
}

function compararNumero(a: string, b: string) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] ?? -1) - (pb[i] ?? -1);
    if (d) return d;
  }
  return 0;
}

function Modal({ titulo, onCerrar, children }: { titulo: string; onCerrar: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 sm:items-center">
      <div role="dialog" aria-label={titulo} className="my-auto w-full max-w-lg rounded-xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="text-base font-bold text-slate-800">{titulo}</h2>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="px-5 py-5">{children}</div>
      </div>
    </div>
  );
}

function Campo({ etiqueta, obligatorio, children, ayuda }: { etiqueta: string; obligatorio?: boolean; children: ReactNode; ayuda?: string }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-semibold text-slate-700">
        {etiqueta} {obligatorio && <span className="text-red-500">*</span>}
      </span>
      {children}
      {ayuda && <span className="block text-[11px] text-slate-400">{ayuda}</span>}
    </label>
  );
}

type EstadoFormulario = { modo: "crear" | "editar"; padre: CarpetaLicitacionApi | null; carpeta: CarpetaLicitacionApi | null };

function FormularioCarpeta({
  seccion,
  estado,
  catalogos,
  onCerrar,
  onGuardado,
}: {
  seccion: SeccionLicitacion;
  estado: EstadoFormulario;
  catalogos: CatalogosLicitacionApi;
  onCerrar: () => void;
  onGuardado: (carpeta: CarpetaLicitacionApi) => void;
}) {
  const base = estado.carpeta;
  const esRaiz = estado.modo === "editar" ? !base?.padreId : !estado.padre;
  const [datos, setDatos] = useState({
    nombre: base?.nombre ?? "",
    numero: base?.numero ?? "",
    apellidos: base?.apellidos ?? "",
    nombres: base?.nombres ?? "",
    rol: base?.rol ?? "",
    modalidad: base?.modalidad ?? "Obra",
    tipoContratista: base?.tipoContratista ?? "Consorcio",
    contratista: base?.contratista ?? "",
    apodo: base?.apodo ?? "",
    lugar: base?.lugar ?? "",
    entidad: base?.entidad ?? "",
    numeroContrato: base?.numeroContrato ?? "",
    objeto: base?.objeto ?? "",
    valorContrato: base?.valorContrato != null ? String(base.valorContrato) : "",
    fechaTerminacion: base?.fechaTerminacion ?? "",
    smmlv: base?.smmlv != null ? String(base.smmlv) : "",
  });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cambiar = (campo: keyof typeof datos, valor: string) => setDatos((prev) => ({ ...prev, [campo]: valor }));

  const anio = datos.fechaTerminacion ? Number(datos.fechaTerminacion.slice(0, 4)) : null;
  const smmlvTabla = anio ? catalogos.smmlv[String(anio)] ?? null : null;
  const smmlvUsado = datos.smmlv ? Number(datos.smmlv) : smmlvTabla;
  const valor = datos.valorContrato ? Number(datos.valorContrato) : null;
  const cuantia = valor != null && smmlvUsado ? valor / smmlvUsado : null;

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setGuardando(true);
    setError(null);
    const cuerpo: NuevaCarpetaLicitacion = {
      seccion,
      nombre: datos.nombre,
      ...(esRaiz && seccion === "personales" ? { apellidos: datos.apellidos, nombres: datos.nombres, rol: datos.rol } : {}),
      ...(esRaiz && seccion === "experiencia"
        ? {
            modalidad: datos.modalidad,
            tipoContratista: datos.tipoContratista,
            contratista: datos.contratista,
            apodo: datos.apodo,
            lugar: datos.lugar,
            entidad: datos.entidad,
            numeroContrato: datos.numeroContrato,
            objeto: datos.objeto,
            valorContrato: valor,
            fechaTerminacion: datos.fechaTerminacion || null,
            smmlv: datos.smmlv ? Number(datos.smmlv) : null,
          }
        : {}),
    };
    try {
      const { carpeta } =
        estado.modo === "crear"
          ? await api.crearCarpetaLicitacion({ ...cuerpo, padreId: estado.padre?.id ?? null })
          : await api.actualizarCarpetaLicitacion(base!.id, { ...cuerpo, numero: datos.numero });
      onGuardado(carpeta);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar la carpeta.");
    } finally {
      setGuardando(false);
    }
  }

  const titulo =
    estado.modo === "editar"
      ? `Editar carpeta ${base?.numero ?? ""}`
      : !esRaiz
        ? `Nueva subcarpeta en ${estado.padre?.numero} ${estado.padre?.nombre}`
        : seccion === "personales"
          ? "Nueva persona"
          : "Nueva experiencia de contratación";

  return (
    <Modal titulo={titulo} onCerrar={onCerrar}>
      <form onSubmit={guardar} className="space-y-4">
        {estado.modo === "crear" && (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
            El número de la carpeta se asigna solo, siguiendo la secuencia (0.1, 0.2…; dentro de una carpeta 0.1.1, 0.1.2…).
          </p>
        )}
        {estado.modo === "editar" && (
          <Campo etiqueta="Número de carpeta" ayuda="Si lo cambias, las subcarpetas toman el nuevo prefijo.">
            <input value={datos.numero} onChange={(e) => cambiar("numero", e.target.value)} className={campoCls} />
          </Campo>
        )}

        {!esRaiz && (
          <Campo etiqueta="Nombre de la subcarpeta" obligatorio>
            <input required value={datos.nombre} onChange={(e) => cambiar("nombre", e.target.value)} placeholder="Ej. Certificados de estudio" className={campoCls} />
          </Campo>
        )}

        {esRaiz && seccion === "personales" && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo etiqueta="Apellidos" obligatorio>
                <input required value={datos.apellidos} onChange={(e) => cambiar("apellidos", e.target.value)} placeholder="Ej. Rosales Pérez" className={campoCls} />
              </Campo>
              <Campo etiqueta="Nombres" obligatorio>
                <input required value={datos.nombres} onChange={(e) => cambiar("nombres", e.target.value)} placeholder="Ej. Aarón" className={campoCls} />
              </Campo>
            </div>
            <Campo etiqueta="Rol" ayuda="Escoge de la lista o escribe otro rol.">
              <input list="roles-licitacion" value={datos.rol} onChange={(e) => cambiar("rol", e.target.value)} placeholder="Ej. Contador, Ingeniero, SST…" className={campoCls} />
              <datalist id="roles-licitacion">
                {catalogos.roles.map((rol) => (
                  <option key={rol} value={rol} />
                ))}
              </datalist>
            </Campo>
            <p className="text-[11px] text-slate-500">
              La carpeta se llamará: <strong>{[datos.apellidos, datos.nombres].filter(Boolean).join(" ") || "Apellidos Nombres"}</strong>
            </p>
          </>
        )}

        {esRaiz && seccion === "experiencia" && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo etiqueta="Tipo de contrato" obligatorio>
                <select value={datos.modalidad} onChange={(e) => cambiar("modalidad", e.target.value)} className={campoCls}>
                  {catalogos.modalidades.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </Campo>
              <Campo etiqueta="Contratista">
                <select value={datos.tipoContratista} onChange={(e) => cambiar("tipoContratista", e.target.value)} className={campoCls}>
                  {catalogos.tiposContratista.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </Campo>
            </div>
            <Campo etiqueta={datos.tipoContratista === "Persona natural" ? "Nombre de la persona" : "Nombre del consorcio / empresa"}>
              <input value={datos.contratista} onChange={(e) => cambiar("contratista", e.target.value)} placeholder="Ej. Consorcio Vías Nariño 2024" className={campoCls} />
            </Campo>
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo etiqueta="Apodo de la experiencia" obligatorio ayuda="Nombre corto para reconocerla.">
                <input required value={datos.apodo} onChange={(e) => cambiar("apodo", e.target.value)} placeholder="Ej. Puente Ospina" className={campoCls} />
              </Campo>
              <Campo etiqueta="Lugar">
                <input value={datos.lugar} onChange={(e) => cambiar("lugar", e.target.value)} placeholder="Ej. Ospina, Nariño" className={campoCls} />
              </Campo>
              <Campo etiqueta="Entidad contratante">
                <input value={datos.entidad} onChange={(e) => cambiar("entidad", e.target.value)} className={campoCls} />
              </Campo>
              <Campo etiqueta="N.º de contrato">
                <input value={datos.numeroContrato} onChange={(e) => cambiar("numeroContrato", e.target.value)} className={campoCls} />
              </Campo>
            </div>
            <Campo etiqueta="Objeto">
              <textarea rows={2} value={datos.objeto} onChange={(e) => cambiar("objeto", e.target.value)} className={campoCls} />
            </Campo>
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo etiqueta="Valor del contrato ($)">
                <input type="number" min={0} step="any" value={datos.valorContrato} onChange={(e) => cambiar("valorContrato", e.target.value)} className={campoCls} />
              </Campo>
              <Campo etiqueta="Fecha de terminación">
                <input type="date" value={datos.fechaTerminacion} onChange={(e) => cambiar("fechaTerminacion", e.target.value)} className={campoCls} />
              </Campo>
            </div>
            <Campo
              etiqueta={`SMMLV del año de terminación${anio ? ` (${anio})` : ""}`}
              ayuda={smmlvTabla ? `Valor de la tabla: ${fmt(smmlvTabla)}. Déjalo vacío para usarlo.` : "Escribe el SMMLV si el año no está en la tabla."}
            >
              <input type="number" min={0} step="any" value={datos.smmlv} onChange={(e) => cambiar("smmlv", e.target.value)} placeholder={smmlvTabla ? String(smmlvTabla) : ""} className={campoCls} />
            </Campo>
            <div className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-900">
              Cuantía: <strong>{smmlvFmt(cuantia != null ? Math.round(cuantia * 100) / 100 : null)}</strong>
              <span className="text-orange-700"> = valor del contrato ÷ SMMLV del año de terminación</span>
            </div>
          </>
        )}

        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCerrar} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50">
            Cancelar
          </button>
          <button type="submit" disabled={guardando} className="rounded-lg bg-[#C2410C] px-4 py-2 text-sm font-semibold text-white hover:bg-[#9A3412] disabled:opacity-60">
            {guardando ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Al subir (o renombrar) un documento: nombre editable y fecha del documento obligatoria. */
function FormularioArchivo({
  archivo,
  existente,
  onCerrar,
  onGuardar,
}: {
  archivo: File | null;
  existente: ArchivoLicitacionApi | null;
  onCerrar: () => void;
  onGuardar: (datos: { nombre: string; fechaDocumento: string }) => Promise<void>;
}) {
  const original = archivo?.name ?? existente?.nombreOriginal ?? existente?.nombre ?? "";
  const [nombre, setNombre] = useState(
    existente ? sinExtension(existente.nombre).replace(/^\d{4}-\d{2}-\d{2}\s*/, "") : sinExtension(archivo?.name ?? ""),
  );
  const [fecha, setFecha] = useState(existente?.fechaDocumento ?? "");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!fecha) {
      setError("La fecha del documento es obligatoria.");
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      await onGuardar({ nombre: nombre.trim(), fechaDocumento: fecha });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar el documento.");
      setGuardando(false);
    }
  }

  return (
    <Modal titulo={existente ? "Renombrar documento" : "Subir documento"} onCerrar={onCerrar}>
      <form onSubmit={enviar} className="space-y-4">
        {archivo && (
          <p className="truncate rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
            Archivo: <strong>{archivo.name}</strong> · {tamanoFmt(archivo.size)}
          </p>
        )}
        <Campo etiqueta="Nombre del documento" ayuda="Puedes renombrarlo; la extensión se conserva.">
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej. Cédula de ciudadanía" className={campoCls} />
        </Campo>
        <Campo etiqueta="Fecha del documento" obligatorio ayuda="Se usa al inicio del nombre del archivo.">
          <input type="date" required value={fecha} max="2100-12-31" onChange={(e) => setFecha(e.target.value)} className={campoCls} />
        </Campo>
        <div className="flex flex-wrap gap-2 text-[11px]">
          <button type="button" onClick={() => setFecha(hoy())} className="rounded-full border border-slate-200 px-2.5 py-1 font-semibold text-slate-600 hover:border-[#F39200]">
            Hoy
          </button>
        </div>
        <p className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-900">
          Quedará como: <strong className="break-all">{nombreFinal(nombre, original, fecha)}</strong>
        </p>
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCerrar} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50">
            Cancelar
          </button>
          <button type="submit" disabled={guardando} className="rounded-lg bg-[#C2410C] px-4 py-2 text-sm font-semibold text-white hover:bg-[#9A3412] disabled:opacity-60">
            {guardando ? "Guardando…" : existente ? "Guardar nombre" : "Subir"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function CarpetasLicitacionesView({ onShowToast }: { onShowToast: (mensaje: string) => void }) {
  const [seccion, setSeccion] = useState<SeccionLicitacion>("personales");
  const [catalogos, setCatalogos] = useState<CatalogosLicitacionApi | null>(null);
  const [carpetas, setCarpetas] = useState<CarpetaLicitacionApi[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [seleccion, setSeleccion] = useState<string | null>(null);
  const [archivos, setArchivos] = useState<ArchivoLicitacionApi[]>([]);
  const [cargandoArchivos, setCargandoArchivos] = useState(false);
  const [formCarpeta, setFormCarpeta] = useState<EstadoFormulario | null>(null);
  const [archivoNuevo, setArchivoNuevo] = useState<File | null>(null);
  const [renombrando, setRenombrando] = useState<ArchivoLicitacionApi | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const entradaArchivo = useRef<HTMLInputElement>(null);

  const cargar = useCallback(async () => {
    setError(null);
    try {
      const [cat, { carpetas: lista }] = await Promise.all([
        catalogos ? Promise.resolve(catalogos) : api.catalogosLicitacion(),
        api.carpetasLicitacion(seccion),
      ]);
      setCatalogos(cat);
      setCarpetas(lista);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar las carpetas.");
    } finally {
      setCargando(false);
    }
  }, [seccion, catalogos]);

  useEffect(() => {
    setCargando(true);
    setSeleccion(null);
    void cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seccion]);

  const cargarArchivos = useCallback(async (carpetaId: string) => {
    setCargandoArchivos(true);
    try {
      const { archivos: lista } = await api.archivosLicitacion(carpetaId);
      setArchivos(lista);
    } catch (e) {
      onShowToast(e instanceof Error ? e.message : "No se pudieron cargar los documentos.");
    } finally {
      setCargandoArchivos(false);
    }
  }, [onShowToast]);

  useEffect(() => {
    if (seleccion) void cargarArchivos(seleccion);
    else setArchivos([]);
  }, [seleccion, cargarArchivos]);

  const porId = useMemo(() => new Map(carpetas.map((c) => [c.id, c])), [carpetas]);
  const hijosDe = useCallback(
    (padreId: string | null) => carpetas.filter((c) => c.padreId === padreId).sort((a, b) => compararNumero(a.numero, b.numero)),
    [carpetas],
  );
  const actual = seleccion ? porId.get(seleccion) ?? null : null;
  const ruta = useMemo(() => {
    const lista: CarpetaLicitacionApi[] = [];
    let cursor = actual;
    while (cursor) {
      lista.unshift(cursor);
      cursor = cursor.padreId ? porId.get(cursor.padreId) ?? null : null;
    }
    return lista;
  }, [actual, porId]);

  const raices = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();
    return hijosDe(null).filter(
      (c) => !texto || [c.numero, c.nombre, c.rol, c.contratista, c.lugar, c.entidad].join(" ").toLowerCase().includes(texto),
    );
  }, [hijosDe, busqueda]);

  const totalSmmlv = useMemo(
    () => raices.reduce((suma, c) => suma + (c.cuantiaSmmlv ?? 0), 0),
    [raices],
  );

  async function eliminarCarpeta(carpeta: CarpetaLicitacionApi) {
    const sub = carpetas.filter((c) => c.numero.startsWith(`${carpeta.numero}.`)).length;
    if (!window.confirm(`¿Eliminar la carpeta ${carpeta.numero} ${carpeta.nombre}${sub ? ` con ${sub} subcarpeta(s)` : ""} y todos sus documentos? No se puede deshacer.`)) return;
    try {
      await api.eliminarCarpetaLicitacion(carpeta.id);
      setSeleccion(carpeta.padreId);
      await cargar();
      onShowToast("Carpeta eliminada.");
    } catch (e) {
      onShowToast(e instanceof Error ? e.message : "No se pudo eliminar la carpeta.");
    }
  }

  async function eliminarArchivo(archivo: ArchivoLicitacionApi) {
    if (!window.confirm(`¿Eliminar "${archivo.nombre}"? No se puede deshacer.`)) return;
    try {
      await api.eliminarArchivoLicitacion(archivo.id);
      setArchivos((prev) => prev.filter((a) => a.id !== archivo.id));
      setCarpetas((prev) => prev.map((c) => (c.id === archivo.carpetaId ? { ...c, archivos: Math.max(0, c.archivos - 1) } : c)));
    } catch (e) {
      onShowToast(e instanceof Error ? e.message : "No se pudo eliminar el documento.");
    }
  }

  if (cargando) return <CargandoModule mensaje="Cargando carpetas…" />;
  if (error || !catalogos) return <ErrorModule mensaje={error ?? "Sin datos"} onRetry={() => void cargar()} />;

  const iconoRaiz = seccion === "personales" ? UserRound : Briefcase;

  function FilaArbol({ carpeta, nivel }: { carpeta: CarpetaLicitacionApi; nivel: number }) {
    const hijos = hijosDe(carpeta.id);
    const abierta = ruta.some((c) => c.id === carpeta.id);
    const Icono = nivel === 0 ? iconoRaiz : Folder;
    return (
      <li>
        <button
          type="button"
          onClick={() => setSeleccion(carpeta.id)}
          className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition ${
            seleccion === carpeta.id ? "bg-orange-50 font-semibold text-[#9A3412]" : "text-slate-700 hover:bg-slate-50"
          }`}
          style={{ paddingLeft: 8 + nivel * 14 }}
        >
          <Icono className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span className="shrink-0 font-mono text-[11px] text-slate-500">{carpeta.numero}</span>
          <span className="min-w-0 flex-1 truncate">{carpeta.nombre}</span>
          {nivel === 0 && carpeta.rol && (
            <span className="hidden shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500 sm:inline">{carpeta.rol}</span>
          )}
          {carpeta.archivos > 0 && <span className="shrink-0 text-[10px] text-slate-400">{carpeta.archivos}</span>}
        </button>
        {abierta && hijos.length > 0 && (
          <ul>
            {hijos.map((h) => (
              <FilaArbol key={h.id} carpeta={h} nivel={nivel + 1} />
            ))}
          </ul>
        )}
      </li>
    );
  }

  const listaRaices =
    seccion === "experiencia"
      ? catalogos.modalidades.map((modalidad) => ({ titulo: modalidad, items: raices.filter((c) => c.modalidad === modalidad) }))
      : [{ titulo: "", items: raices }];

  return (
    <div className="space-y-5">
      <SectionHero
        eyebrow="Propuestas"
        icon={FolderArchive}
        title="Carpetas y licitaciones"
        subtitle="Todo lo necesario para armar propuestas: documentos del personal y experiencia de contratación."
        actions={
          <button
            type="button"
            onClick={() => setFormCarpeta({ modo: "crear", padre: null, carpeta: null })}
            className="inline-flex items-center gap-2 rounded-lg bg-[#F39200] px-4 py-2 text-sm font-semibold text-[#1B1B1B] hover:bg-[#FFAA2B]"
          >
            <FolderPlus className="h-4 w-4" />
            {seccion === "personales" ? "Nueva persona" : "Nueva experiencia"}
          </button>
        }
        kpis={
          seccion === "personales"
            ? [
                { label: "Personas", value: hijosDe(null).length, icon: UserRound },
                { label: "Documentos", value: carpetas.reduce((s, c) => s + c.archivos, 0), icon: FileText },
              ]
            : [
                { label: "Experiencias", value: hijosDe(null).length, icon: Briefcase },
                { label: "Total SMMLV", value: totalSmmlv.toLocaleString("es-CO", { maximumFractionDigits: 2 }), icon: FolderArchive },
                { label: "Documentos", value: carpetas.reduce((s, c) => s + c.archivos, 0), icon: FileText },
              ]
        }
      />

      <SegmentedTabs
        tabs={SECCIONES}
        value={seccion}
        onChange={(id) => setSeccion(id as SeccionLicitacion)}
        ariaLabel="Secciones de carpetas y licitaciones"
      />

      <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder={seccion === "personales" ? "Buscar persona o rol…" : "Buscar experiencia, lugar, entidad…"}
            className={`${campoCls} mb-3 text-xs`}
          />
          {listaRaices.map((grupo) => (
            <div key={grupo.titulo || "todas"} className="mb-3">
              {grupo.titulo && (
                <p className="mb-1 flex items-center justify-between px-2 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                  <span>{grupo.titulo}</span>
                  <span>{grupo.items.length}</span>
                </p>
              )}
              <ul className="space-y-0.5">
                {grupo.items.map((c) => (
                  <FilaArbol key={c.id} carpeta={c} nivel={0} />
                ))}
              </ul>
              {grupo.items.length === 0 && (
                <p className="px-2 py-1 text-[11px] text-slate-400">
                  {seccion === "personales" ? "Aún no hay personas." : `Sin experiencias de ${grupo.titulo.toLowerCase()}.`}
                </p>
              )}
            </div>
          ))}
        </aside>

        <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          {!actual && seccion === "experiencia" && (
            <div className="space-y-3">
              <h2 className="text-sm font-bold text-slate-800">Resumen de experiencia</h2>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-[10px] uppercase tracking-wide text-slate-400">
                      <th className="py-2 pr-2">N.º</th>
                      <th className="py-2 pr-2">Tipo</th>
                      <th className="py-2 pr-2">Apodo</th>
                      <th className="py-2 pr-2">Contratista</th>
                      <th className="py-2 pr-2">Lugar</th>
                      <th className="py-2 pr-2 text-right">Valor</th>
                      <th className="py-2 pr-2 text-right">Año term.</th>
                      <th className="py-2 pr-2 text-right">SMMLV año</th>
                      <th className="py-2 text-right">Cuantía</th>
                    </tr>
                  </thead>
                  <tbody>
                    {listaRaices.flatMap((g) => g.items).map((c) => (
                      <tr key={c.id} onClick={() => setSeleccion(c.id)} className="cursor-pointer border-b border-slate-100 hover:bg-orange-50/50">
                        <td className="py-2 pr-2 font-mono">{c.numero}</td>
                        <td className="py-2 pr-2">{c.modalidad}</td>
                        <td className="py-2 pr-2 font-semibold text-slate-700">{c.apodo}</td>
                        <td className="py-2 pr-2">{[c.tipoContratista, c.contratista].filter(Boolean).join(" · ")}</td>
                        <td className="py-2 pr-2">{c.lugar}</td>
                        <td className="py-2 pr-2 text-right">{fmt(c.valorContrato)}</td>
                        <td className="py-2 pr-2 text-right">{c.anioTerminacion ?? "—"}</td>
                        <td className="py-2 pr-2 text-right">{fmt(c.smmlvAplicado)}</td>
                        <td className="py-2 text-right font-bold text-[#9A3412]">{smmlvFmt(c.cuantiaSmmlv)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-slate-400">Cuantía = valor del contrato ÷ SMMLV del año de terminación. Elige una experiencia para ver sus carpetas y documentos.</p>
            </div>
          )}

          {!actual && seccion === "personales" && (
            <div className="flex min-h-[220px] flex-col items-center justify-center gap-2 text-center text-sm text-slate-400">
              <UserRound className="h-8 w-8" />
              Elige una persona a la izquierda o crea una nueva para guardar sus documentos.
            </div>
          )}

          {actual && (
            <div className="space-y-4">
              <nav className="flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
                <button type="button" onClick={() => setSeleccion(null)} className="hover:text-[#C2410C]">
                  {seccion === "personales" ? "Documentos personales" : "Experiencia de contratación"}
                </button>
                {ruta.map((c) => (
                  <span key={c.id} className="inline-flex items-center gap-1">
                    <ChevronRight className="h-3 w-3" />
                    <button type="button" onClick={() => setSeleccion(c.id)} className="hover:text-[#C2410C]">
                      {c.numero} {c.nombre}
                    </button>
                  </span>
                ))}
              </nav>

              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-lg font-bold text-slate-800">
                    <span className="mr-2 font-mono text-slate-400">{actual.numero}</span>
                    {actual.nombre}
                  </h2>
                  {!actual.padreId && seccion === "personales" && (
                    <p className="text-xs text-slate-500">Rol: <strong>{actual.rol || "Sin rol"}</strong></p>
                  )}
                  {!actual.padreId && seccion === "experiencia" && (
                    <div className="mt-1 grid gap-x-6 gap-y-0.5 text-xs text-slate-500 sm:grid-cols-2">
                      <span>{actual.modalidad} · {[actual.tipoContratista, actual.contratista].filter(Boolean).join(": ")}</span>
                      <span>Lugar: {actual.lugar || "—"}</span>
                      <span>Entidad: {actual.entidad || "—"}{actual.numeroContrato ? ` · Contrato ${actual.numeroContrato}` : ""}</span>
                      <span>Valor: {fmt(actual.valorContrato)} · Terminación: {actual.fechaTerminacion ?? "—"}</span>
                      <span className="font-semibold text-[#9A3412]">
                        Cuantía: {smmlvFmt(actual.cuantiaSmmlv)}
                        {actual.smmlvAplicado ? ` (SMMLV ${actual.anioTerminacion ?? ""}: ${fmt(actual.smmlvAplicado)})` : ""}
                      </span>
                      {actual.objeto && <span className="sm:col-span-2">Objeto: {actual.objeto}</span>}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setFormCarpeta({ modo: "crear", padre: actual, carpeta: null })} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:border-[#F39200]">
                    <FolderPlus className="h-3.5 w-3.5" /> Subcarpeta
                  </button>
                  <button type="button" onClick={() => entradaArchivo.current?.click()} className="inline-flex items-center gap-1.5 rounded-lg bg-[#C2410C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#9A3412]">
                    <Upload className="h-3.5 w-3.5" /> Subir documento
                  </button>
                  <button type="button" onClick={() => setFormCarpeta({ modo: "editar", padre: null, carpeta: actual })} aria-label="Editar carpeta" className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:border-[#F39200]">
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={() => void eliminarCarpeta(actual)} aria-label="Eliminar carpeta" className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:border-red-300 hover:text-red-600">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                  <input
                    ref={entradaArchivo}
                    type="file"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] ?? null;
                      e.target.value = "";
                      if (f) setArchivoNuevo(f);
                    }}
                  />
                </div>
              </div>

              {hijosDe(actual.id).length > 0 && (
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {hijosDe(actual.id).map((h) => (
                    <button key={h.id} type="button" onClick={() => setSeleccion(h.id)} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-left text-xs hover:border-[#F39200]">
                      <Folder className="h-4 w-4 text-[#F39200]" />
                      <span className="font-mono text-slate-400">{h.numero}</span>
                      <span className="min-w-0 flex-1 truncate font-semibold text-slate-700">{h.nombre}</span>
                      <span className="text-[10px] text-slate-400">{h.archivos}</span>
                    </button>
                  ))}
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-[10px] uppercase tracking-wide text-slate-400">
                      <th className="py-2 pr-2">Fecha</th>
                      <th className="py-2 pr-2">Documento</th>
                      <th className="py-2 pr-2">Tamaño</th>
                      <th className="py-2 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {archivos.map((a) => (
                      <tr key={a.id} className="border-b border-slate-100">
                        <td className="py-2 pr-2 font-mono text-slate-500">{a.fechaDocumento}</td>
                        <td className="py-2 pr-2">
                          <span className="font-semibold text-slate-700">{a.nombre}</span>
                          {a.subidoPor && <span className="block text-[10px] text-slate-400">Subido por {a.subidoPor}</span>}
                        </td>
                        <td className="py-2 pr-2 text-slate-500">{tamanoFmt(a.tamano)}</td>
                        <td className="py-2 text-right">
                          <div className="inline-flex gap-1">
                            <a href={api.archivoLicitacionUrl(a.id)} target="_blank" rel="noreferrer" aria-label={`Ver ${a.nombre}`} className="rounded p-1.5 text-slate-500 hover:bg-slate-100">
                              <Eye className="h-3.5 w-3.5" />
                            </a>
                            <a href={api.archivoLicitacionUrl(a.id, true)} aria-label={`Descargar ${a.nombre}`} className="rounded p-1.5 text-slate-500 hover:bg-slate-100">
                              <Download className="h-3.5 w-3.5" />
                            </a>
                            <button type="button" onClick={() => setRenombrando(a)} aria-label={`Renombrar ${a.nombre}`} className="rounded p-1.5 text-slate-500 hover:bg-slate-100">
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button type="button" onClick={() => void eliminarArchivo(a)} aria-label={`Eliminar ${a.nombre}`} className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!cargandoArchivos && archivos.length === 0 && (
                  <p className="rounded-lg border border-dashed border-slate-300 px-3 py-6 text-center text-xs text-slate-400">
                    Esta carpeta no tiene documentos. Usa “Subir documento”.
                  </p>
                )}
                {cargandoArchivos && <p className="py-4 text-center text-xs text-slate-400">Cargando documentos…</p>}
              </div>
            </div>
          )}
        </section>
      </div>

      {formCarpeta && (
        <FormularioCarpeta
          seccion={seccion}
          estado={formCarpeta}
          catalogos={catalogos}
          onCerrar={() => setFormCarpeta(null)}
          onGuardado={(carpeta) => {
            setFormCarpeta(null);
            setSeleccion(carpeta.id);
            void cargar();
            onShowToast(`Carpeta ${carpeta.numero} ${carpeta.nombre} guardada.`);
          }}
        />
      )}

      {archivoNuevo && actual && (
        <FormularioArchivo
          archivo={archivoNuevo}
          existente={null}
          onCerrar={() => setArchivoNuevo(null)}
          onGuardar={async (datos) => {
            const { archivo } = await api.subirArchivoLicitacion(actual.id, archivoNuevo, datos);
            setArchivoNuevo(null);
            setArchivos((prev) => [archivo, ...prev]);
            setCarpetas((prev) => prev.map((c) => (c.id === actual.id ? { ...c, archivos: c.archivos + 1 } : c)));
            onShowToast(`Documento guardado como ${archivo.nombre}.`);
          }}
        />
      )}

      {renombrando && (
        <FormularioArchivo
          archivo={null}
          existente={renombrando}
          onCerrar={() => setRenombrando(null)}
          onGuardar={async (datos) => {
            const { archivo } = await api.renombrarArchivoLicitacion(renombrando.id, datos);
            setRenombrando(null);
            setArchivos((prev) => prev.map((a) => (a.id === archivo.id ? archivo : a)));
          }}
        />
      )}
    </div>
  );
}
