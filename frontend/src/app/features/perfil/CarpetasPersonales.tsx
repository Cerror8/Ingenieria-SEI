import { useCallback, useEffect, useState } from "react";
import { Download, FolderPlus, Trash2, Upload } from "lucide-react";
import { api, type ArbolPersonalApi } from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import { FechaArchivoPendiente } from "../../components/FechaArchivoPendiente";

export function CarpetasPersonales() {
  const { usuario } = useAuth();
  const [arbol, setArbol] = useState<ArbolPersonalApi | null>(null);
  const [raiz, setRaiz] = useState<"proyectos" | "documentacion">("proyectos");
  const [padre, setPadre] = useState("");
  const [nombre, setNombre] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, setPendiente] = useState<File | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const cargar = useCallback(async () => setArbol(await api.personal()), []);
  useEffect(() => { void cargar().catch((e: unknown) => setError(e instanceof Error ? e.message : "No se pudieron cargar tus carpetas.")); }, [cargar]);

  const seleccionada = arbol?.raices.find((item) => item.raiz === raiz);
  const carpetaActual = padre ? seleccionada?.carpetas.find((c) => c.ruta === padre) : null;
  const hijos = seleccionada?.carpetas.filter((c) => {
    const segmentoPadre = c.ruta.split("/").slice(0, -1).join("/");
    return segmentoPadre === padre;
  }) ?? [];
  const archivos = seleccionada?.documentos.filter((a) => a.carpetaId === carpetaActual?.id) ?? [];

  const nuevaCarpeta = async () => {
    if (!nombre.trim()) return;
    try {
      await api.crearCarpetaPersonal({ raiz, rutaPadre: padre, nombre: nombre.trim() });
      setNombre(""); setError(null); await cargar();
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo crear la carpeta."); }
  };
  const subir = async (archivo: File | undefined, fechaDocumento: string) => {
    if (!archivo || !carpetaActual || !usuario) return;
    setSubiendo(true);
    try { await api.subirArchivoPersonal(usuario.id, carpetaActual.id, archivo, fechaDocumento); setError(null); setPendiente(null); await cargar(); }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudo subir el archivo."); }
    finally { setSubiendo(false); }
  };

  return <section className="rounded-lg border border-slate-200/80 bg-white p-5 shadow-sm">
    <h2 className="text-sm font-bold text-slate-800">Carpetas personales</h2>
    <p className="mt-1 text-xs text-slate-500">Espacios privados para tus proyectos y documentos personales.</p>
    <div className="mt-4 flex flex-wrap gap-2">
      {([{ id: "proyectos", nombre: "Proyectos personales" }, { id: "documentacion", nombre: "Documentación personal" }] as const).map((opcion) => <button key={opcion.id} type="button" onClick={() => { setRaiz(opcion.id); setPadre(""); }} className={`rounded-lg border px-3 py-2 text-xs font-semibold ${raiz === opcion.id ? "border-orange-300 bg-orange-50 text-orange-800" : "border-slate-200 text-slate-600"}`}>{opcion.nombre}</button>)}
    </div>
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <select value={padre} onChange={(e) => setPadre(e.target.value)} className="min-w-48 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
        <option value="">Carpeta raíz</option>{seleccionada?.carpetas.map((c) => <option key={c.id} value={c.ruta}>{c.ruta}</option>)}
      </select>
      <input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={80} placeholder="Nueva carpeta" className="min-w-36 rounded-lg border border-slate-200 px-3 py-2 text-xs" />
      <button type="button" onClick={() => void nuevaCarpeta()} className="inline-flex items-center gap-1 rounded-lg bg-[#C2410C] px-3 py-2 text-xs font-semibold text-white"><FolderPlus className="h-3.5 w-3.5" />Crear carpeta</button>
      {carpetaActual && <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700"><Upload className="h-3.5 w-3.5" />Subir archivo<input type="file" className="hidden" onChange={(e) => { setPendiente(e.target.files?.[0] ?? null); e.currentTarget.value = ""; }} /></label>}
    </div>
    {pendiente && <FechaArchivoPendiente archivo={pendiente} subiendo={subiendo} onCancelar={() => setPendiente(null)} onSubir={(fecha) => void subir(pendiente, fecha)} />}
    {error && <p role="alert" className="mt-3 text-xs text-red-700">{error}</p>}
    <div className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-100">
      {hijos.map((c) => <div key={c.id} className="flex items-center justify-between px-3 py-2 text-xs"><button type="button" onClick={() => setPadre(c.ruta)} className="text-left font-semibold text-slate-700">📁 {c.nombre} <span className="font-normal text-slate-400">· {c.archivos} archivo(s)</span></button><button type="button" title="Eliminar carpeta vacía" onClick={async () => { if (window.confirm(`¿Eliminar la carpeta ${c.nombre}?`)) { try { await api.eliminarCarpetaPersonal(c.id); await cargar(); } catch (e) { setError(e instanceof Error ? e.message : "No se pudo eliminar la carpeta."); } } }} className="p-1 text-slate-300 hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button></div>)}
      {archivos.map((a) => <div key={a.id} className="flex items-center justify-between px-3 py-2 text-xs"><span className="truncate font-medium text-slate-700">{a.fechaDocumento ? <span className="mr-2 font-mono text-slate-400">{a.fechaDocumento}</span> : null}{a.nombre}</span><a href={api.archivoPersonalUrl(a.id)} className="ml-2 inline-flex items-center gap-1 text-orange-700"><Download className="h-3.5 w-3.5" />Descargar</a></div>)}
      {!hijos.length && !archivos.length && <p className="px-3 py-5 text-center text-xs text-slate-400">Esta carpeta está vacía.</p>}
    </div>
  </section>;
}
