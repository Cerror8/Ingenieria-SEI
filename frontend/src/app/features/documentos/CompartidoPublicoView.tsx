import { useCallback, useEffect, useState } from "react";
import { Download, FileText, FolderOpen, Upload } from "lucide-react";
import { useParams } from "react-router-dom";
import { api, type CompartidoPublicoApi } from "../../api/client";
import { FechaArchivoPendiente } from "../../components/FechaArchivoPendiente";

export function CompartidoPublicoView() {
  const { token = "" } = useParams();
  const [carpeta, setCarpeta] = useState<CompartidoPublicoApi | null>(null);
  const [cargando, setCargando] = useState(true);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, setPendiente] = useState<File | null>(null);
  const cargar = useCallback(async () => {
    setError(null);
    try { setCarpeta(await api.compartidoPublico(token)); }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudo abrir el enlace."); }
    finally { setCargando(false); }
  }, [token]);
  useEffect(() => { void cargar(); }, [cargar]);

  const subir = async (archivo: File | undefined, fechaDocumento: string) => {
    if (!archivo || !carpeta?.permiteSubida || subiendo) return;
    setSubiendo(true); setError(null);
    try { await api.subirArchivoCompartido(token, archivo, carpeta.subidaRuta, fechaDocumento); setPendiente(null); await cargar(); }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudo subir el archivo."); }
    finally { setSubiendo(false); }
  };

  if (cargando) return <main className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">Cargando carpeta compartida…</main>;
  if (error && !carpeta) return <main className="flex min-h-screen items-center justify-center bg-slate-50 p-5"><div className="max-w-md rounded-xl border border-red-200 bg-white p-6 text-center"><FolderOpen className="mx-auto h-8 w-8 text-red-500" /><h1 className="mt-3 text-lg font-bold text-slate-800">No se puede abrir esta carpeta</h1><p className="mt-2 text-sm text-red-700">{error}</p></div></main>;
  if (!carpeta) return null;

  return <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-800 sm:px-8">
    <div className="mx-auto max-w-4xl space-y-5">
      <header className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-orange-700">SE Ingeniería SAS · acceso externo</p>
        <h1 className="mt-2 flex items-center gap-2 text-xl font-bold"><FolderOpen className="h-5 w-5 text-orange-600" />{carpeta.carpetaNombre}</h1>
        <p className="mt-1 text-sm text-slate-600">{carpeta.proyecto.nombre} · {carpeta.proyecto.id}</p>
        {carpeta.etiqueta && <p className="mt-2 text-xs text-slate-500">Compartido para: {carpeta.etiqueta}</p>}
        <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">Puedes descargar los documentos. No es posible modificarlos ni eliminarlos.{carpeta.permiteSubida ? " También puedes cargar archivos nuevos; se guardarán como borrador para revisión." : ""}</p>
        {carpeta.permiteSubida && <label className={`mt-3 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#C2410C] px-4 py-2.5 text-xs font-bold text-white ${subiendo ? "opacity-60" : ""}`}><Upload className="h-4 w-4" />{subiendo ? "Subiendo…" : "Cargar documento"}<input type="file" className="hidden" disabled={subiendo} onChange={(e) => { setPendiente(e.target.files?.[0] ?? null); e.currentTarget.value = ""; }} /></label>}
        {pendiente && <FechaArchivoPendiente archivo={pendiente} subiendo={subiendo} onCancelar={() => setPendiente(null)} onSubir={(fecha) => void subir(pendiente, fecha)} />}
        {error && <p role="alert" className="mt-3 text-xs font-medium text-red-700">{error}</p>}
      </header>
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 px-5 py-3"><h2 className="text-sm font-bold">Documentos ({carpeta.documentos.length})</h2></div>
        <div className="divide-y divide-slate-100">
          {carpeta.documentos.map((documento) => <div key={documento.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <span className="flex min-w-0 items-center gap-2"><FileText className="h-4 w-4 shrink-0 text-slate-400" /><span className="min-w-0"><span className="block truncate text-sm font-semibold">{documento.nombre}</span><span className="text-xs text-slate-500">{documento.tipo} · {documento.version} · {documento.estado}{documento.archivoTamano ? ` · ${documento.archivoTamano.toLocaleString("es-CO")} bytes` : ""}</span></span></span>
            <a className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50" href={api.compartidoArchivoUrl(token, documento.id)}><Download className="h-3.5 w-3.5" />Descargar</a>
          </div>)}
          {!carpeta.documentos.length && <p className="px-5 py-10 text-center text-sm text-slate-400">Esta carpeta todavía no tiene documentos.</p>}
        </div>
      </section>
      {carpeta.expiraEn && <p className="text-center text-xs text-slate-400">Este acceso vence el {new Date(carpeta.expiraEn).toLocaleDateString("es-CO")}.</p>}
    </div>
  </main>;
}
