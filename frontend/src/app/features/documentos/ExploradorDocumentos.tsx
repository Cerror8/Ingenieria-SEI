import { useEffect, useMemo, useState, type ReactElement } from "react";
import {
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  File,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../../api/client";
import type { Document } from "../../types";

/**
 * Explorador del repositorio documental de un proyecto: a la izquierda el árbol de carpetas
 * (estructura de la plantilla + carpetas con archivos) y, al elegir un documento, la
 * previsualización a media página con la ruta de la carpeta donde está.
 */

type Nodo = {
  ruta: string;
  nombre: string;
  hijos: Nodo[];
  documentos: Document[];
  total: number;
};

const SIN_CARPETA = "__sin-carpeta";

function construirArbol(carpetas: string[], documentos: Document[]) {
  const raiz: Nodo = { ruta: "", nombre: "", hijos: [], documentos: [], total: 0 };
  const indice = new Map<string, Nodo>([["", raiz]]);
  const asegurar = (ruta: string): Nodo => {
    const existente = indice.get(ruta);
    if (existente) return existente;
    const partes = ruta.split("/").filter(Boolean);
    const padre = asegurar(partes.slice(0, -1).join("/"));
    const nodo: Nodo = { ruta, nombre: partes[partes.length - 1] ?? ruta, hijos: [], documentos: [], total: 0 };
    padre.hijos.push(nodo);
    indice.set(ruta, nodo);
    return nodo;
  };
  for (const ruta of carpetas) if (ruta) asegurar(ruta.replace(/\/+$/, ""));
  const sinCarpeta: Document[] = [];
  for (const doc of documentos) {
    if (!doc.folder) sinCarpeta.push(doc);
    else asegurar(doc.folder.replace(/\/+$/, "")).documentos.push(doc);
  }
  const contar = (n: Nodo): number => {
    n.total = n.documentos.length + n.hijos.reduce((s, h) => s + contar(h), 0);
    n.documentos.sort((a, b) => a.name.localeCompare(b.name, "es"));
    return n.total;
  };
  contar(raiz);
  return { raiz, sinCarpeta };
}

type Tipo = "pdf" | "imagen" | "texto" | "excel" | "word" | "otro";

function tipoDe(nombre: string | null): Tipo {
  const ext = nombre?.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return "pdf";
  if (["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"].includes(ext)) return "imagen";
  if (["txt", "csv", "md", "json", "xml"].includes(ext)) return "texto";
  if (["xls", "xlsx", "xlsm"].includes(ext)) return "excel";
  if (["doc", "docx"].includes(ext)) return "word";
  return "otro";
}

function IconoDoc({ tipo, className }: { tipo: Tipo; className?: string }) {
  if (tipo === "excel") return <FileSpreadsheet className={className} />;
  if (tipo === "imagen") return <FileImage className={className} />;
  if (tipo === "otro") return <File className={className} />;
  return <FileText className={className} />;
}

const COLOR_ESTADO: Record<Document["status"], string> = {
  Aprobado: "border-emerald-200 bg-emerald-50 text-emerald-700",
  "En revisión": "border-amber-200 bg-amber-50 text-amber-700",
  Borrador: "border-slate-200 bg-slate-100 text-slate-600",
  Rechazado: "border-red-200 bg-red-50 text-red-700",
};

function tamano(bytes: number | null) {
  if (!bytes) return null;
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`;
}

export function ExploradorDocumentos({
  carpetas,
  documentos,
  mensajeVacio,
  puedeEditar,
  puedeEliminar,
  onEditar,
  onEliminar,
  onIrEdt,
}: {
  carpetas: string[];
  documentos: Document[];
  mensajeVacio: string;
  puedeEditar: boolean;
  puedeEliminar: (doc: Document) => boolean;
  onEditar: (doc: Document) => void;
  onEliminar: (doc: Document) => Promise<void>;
  onIrEdt?: () => void;
}) {
  const [busqueda, setBusqueda] = useState("");
  const [abiertas, setAbiertas] = useState<Set<string>>(() => new Set());
  const [seleccionId, setSeleccionId] = useState<string | null>(null);

  const termino = busqueda.trim().toLocaleLowerCase("es");
  const visibles = useMemo(
    () =>
      termino
        ? documentos.filter((d) =>
            [d.name, d.fileName, d.documentNumber, d.folder, d.user].some((v) =>
              (v ?? "").toLocaleLowerCase("es").includes(termino),
            ),
          )
        : documentos,
    [documentos, termino],
  );
  const { raiz, sinCarpeta } = useMemo(
    () => construirArbol(termino ? [] : carpetas, visibles),
    [carpetas, visibles, termino],
  );

  // Al abrir: se despliegan las carpetas de primer nivel; al buscar, todo lo que tenga coincidencias.
  useEffect(() => {
    setAbiertas(new Set([SIN_CARPETA, ...raiz.hijos.map((h) => h.ruta)]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carpetas]);

  const seleccionado = documentos.find((d) => d.id === seleccionId) ?? null;
  useEffect(() => {
    if (seleccionId && !seleccionado) setSeleccionId(null);
  }, [seleccionId, seleccionado]);

  const alternar = (ruta: string) =>
    setAbiertas((prev) => {
      const n = new Set(prev);
      if (n.has(ruta)) n.delete(ruta);
      else n.add(ruta);
      return n;
    });

  const desplegarTodo = (abrir: boolean) => {
    if (!abrir) return setAbiertas(new Set());
    const todas = new Set<string>([SIN_CARPETA]);
    const recorrer = (n: Nodo) => n.hijos.forEach((h) => { todas.add(h.ruta); recorrer(h); });
    recorrer(raiz);
    setAbiertas(todas);
  };

  const estaAbierta = (ruta: string) => Boolean(termino) || abiertas.has(ruta);

  const filaDocumento = (doc: Document, nivel: number) => {
    const tipo = tipoDe(doc.fileName);
    const activo = doc.id === seleccionId;
    return (
      <li key={doc.id}>
        <button
          type="button"
          onClick={() => setSeleccionId(activo ? null : doc.id)}
          style={{ paddingLeft: `${12 + nivel * 16}px` }}
          title={doc.fileName ?? doc.name}
          className={`flex w-full items-center gap-2 py-1.5 pr-3 text-left text-xs transition-colors ${
            activo ? "bg-orange-100 font-semibold text-[#9A3412]" : "text-slate-600 hover:bg-slate-50"
          }`}
        >
          <IconoDoc tipo={tipo} className={`h-3.5 w-3.5 shrink-0 ${activo ? "text-[#C2410C]" : "text-slate-400"}`} />
          <span className="min-w-0 flex-1 truncate">{doc.name}</span>
          <span className="shrink-0 font-mono text-[10px] text-slate-400">{doc.documentDate}</span>
        </button>
      </li>
    );
  };

  const filaCarpeta = (nodo: Nodo, nivel: number): ReactElement => {
    const abierta = estaAbierta(nodo.ruta);
    const contieneSeleccion = Boolean(seleccionado?.folder && (seleccionado.folder === nodo.ruta || seleccionado.folder.startsWith(`${nodo.ruta}/`)));
    return (
      <li key={nodo.ruta}>
        <button
          type="button"
          onClick={() => alternar(nodo.ruta)}
          aria-expanded={abierta}
          title={nodo.ruta}
          style={{ paddingLeft: `${8 + nivel * 16}px` }}
          className={`flex w-full items-center gap-1.5 py-1.5 pr-3 text-left text-xs transition-colors hover:bg-slate-50 ${
            nodo.total > 0 ? "font-semibold text-slate-800" : "text-slate-400"
          } ${contieneSeleccion ? "text-[#9A3412]" : ""}`}
        >
          <ChevronRight className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${abierta ? "rotate-90" : ""}`} />
          {abierta ? (
            <FolderOpen className={`h-4 w-4 shrink-0 ${nodo.total > 0 ? "text-orange-500" : "text-slate-300"}`} />
          ) : (
            <Folder className={`h-4 w-4 shrink-0 ${nodo.total > 0 ? "text-orange-500" : "text-slate-300"}`} />
          )}
          <span className="min-w-0 flex-1 truncate">{nodo.nombre}</span>
          <span className={`shrink-0 rounded-full px-1.5 font-mono text-[10px] ${nodo.total > 0 ? "bg-orange-50 text-[#C2410C]" : "text-slate-300"}`}>
            {nodo.total}
          </span>
        </button>
        {abierta && (nodo.hijos.length > 0 || nodo.documentos.length > 0) && (
          <ul>
            {nodo.hijos.map((h) => filaCarpeta(h, nivel + 1))}
            {nodo.documentos.map((d) => filaDocumento(d, nivel + 1))}
          </ul>
        )}
      </li>
    );
  };

  const vacio = raiz.hijos.length === 0 && sinCarpeta.length === 0;

  return (
    <div className={`grid gap-4 ${seleccionado ? "lg:grid-cols-2" : ""}`}>
      <section className="flex min-h-[320px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
        <header className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-2.5">
          <div className="relative min-w-[180px] flex-1">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar documento o carpeta…"
              className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-2 text-xs text-slate-700 focus:border-[#F39200] focus:outline-none"
            />
          </div>
          <button type="button" onClick={() => desplegarTodo(true)} className="rounded-md px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-50">
            Desplegar todo
          </button>
          <button type="button" onClick={() => desplegarTodo(false)} className="rounded-md px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-50">
            Contraer
          </button>
        </header>
        {vacio ? (
          <p className="px-4 py-10 text-center text-xs text-slate-400">{termino ? "Ningún documento coincide con la búsqueda." : mensajeVacio}</p>
        ) : (
          <ul className={`flex-1 overflow-y-auto py-1 ${seleccionado ? "lg:max-h-[72vh]" : "max-h-[72vh]"}`}>
            {raiz.hijos.map((h) => filaCarpeta(h, 0))}
            {raiz.documentos.map((d) => filaDocumento(d, 0))}
            {sinCarpeta.length > 0 && (
              <li>
                <button
                  type="button"
                  onClick={() => alternar(SIN_CARPETA)}
                  className="flex w-full items-center gap-1.5 py-1.5 pl-2 pr-3 text-left text-xs font-semibold text-amber-700 hover:bg-slate-50"
                >
                  <ChevronRight className={`h-3.5 w-3.5 shrink-0 transition-transform ${estaAbierta(SIN_CARPETA) ? "rotate-90" : ""}`} />
                  <Folder className="h-4 w-4 shrink-0" />
                  <span className="flex-1">Sin carpeta</span>
                  <span className="font-mono text-[10px]">{sinCarpeta.length}</span>
                </button>
                {estaAbierta(SIN_CARPETA) && <ul>{sinCarpeta.map((d) => filaDocumento(d, 1))}</ul>}
              </li>
            )}
          </ul>
        )}
        {!seleccionado && !vacio && (
          <p className="border-t border-slate-100 px-4 py-2 text-[11px] text-slate-400">
            Selecciona un documento para verlo aquí al lado sin salir de la página.
          </p>
        )}
      </section>

      {seleccionado && (
        <PanelPrevisualizacion
          doc={seleccionado}
          puedeEditar={puedeEditar}
          puedeEliminar={puedeEliminar(seleccionado)}
          onCerrar={() => setSeleccionId(null)}
          onEditar={() => onEditar(seleccionado)}
          onEliminar={async () => {
            await onEliminar(seleccionado);
          }}
          onIrEdt={onIrEdt}
        />
      )}
    </div>
  );
}

function PanelPrevisualizacion({
  doc,
  puedeEditar,
  puedeEliminar,
  onCerrar,
  onEditar,
  onEliminar,
  onIrEdt,
}: {
  doc: Document;
  puedeEditar: boolean;
  puedeEliminar: boolean;
  onCerrar: () => void;
  onEditar: () => void;
  onEliminar: () => Promise<void>;
  onIrEdt?: () => void;
}) {
  const tipo = tipoDe(doc.fileName);
  const [url, setUrl] = useState<string | null>(null);
  const [texto, setTexto] = useState<string | null>(null);
  const [tabla, setTabla] = useState<{ hoja: string; filas: string[][] } | null>(null);
  const [estado, setEstado] = useState<"cargando" | "listo" | "error" | "sin-vista">("cargando");

  useEffect(() => {
    let cancelado = false;
    let creada: string | null = null;
    setUrl(null);
    setTexto(null);
    setTabla(null);
    if (!doc.fileName) {
      setEstado("sin-vista");
      return;
    }
    if (tipo === "word" || tipo === "otro") {
      setEstado("sin-vista");
      return;
    }
    setEstado("cargando");
    (async () => {
      try {
        // Se descarga con la sesión y se muestra desde memoria: así la vista previa funciona
        // aunque el servidor no permita incrustar archivos en marcos.
        const r = await fetch(api.documentoArchivoUrl(doc.id), { credentials: "include" });
        if (!r.ok) throw new Error(String(r.status));
        const blob = await r.blob();
        if (cancelado) return;
        if (tipo === "texto") {
          setTexto((await blob.text()).slice(0, 200_000));
        } else if (tipo === "excel") {
          const XLSX = (await import("xlsx-js-style")) as typeof import("xlsx-js-style") & { default?: typeof import("xlsx-js-style") };
          const lib = XLSX.default ?? XLSX;
          const libro = lib.read(await blob.arrayBuffer(), { type: "array" });
          const hoja = libro.SheetNames[0];
          const filas = lib.utils.sheet_to_json<string[]>(libro.Sheets[hoja], { header: 1, raw: false, defval: "" }).slice(0, 200);
          if (!cancelado) setTabla({ hoja, filas });
        } else {
          const tipoMime = tipo === "pdf" ? "application/pdf" : blob.type;
          creada = URL.createObjectURL(tipoMime && tipoMime !== blob.type ? new Blob([blob], { type: tipoMime }) : blob);
          setUrl(creada);
        }
        if (!cancelado) setEstado("listo");
      } catch {
        if (!cancelado) setEstado("error");
      }
    })();
    return () => {
      cancelado = true;
      if (creada) URL.revokeObjectURL(creada);
    };
  }, [doc.id, doc.fileName, tipo]);

  const partes = (doc.folder ?? "").split("/").filter(Boolean);
  const peso = tamano(doc.fileSize);

  return (
    <section className="flex flex-col overflow-hidden rounded-xl border border-orange-200 bg-white shadow-sm lg:sticky lg:top-4 lg:h-[80vh]">
      <header className="border-b border-slate-100 px-4 py-3">
        <div className="flex items-start gap-2">
          <IconoDoc tipo={tipo} className="mt-0.5 h-4 w-4 shrink-0 text-[#C2410C]" />
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold leading-snug text-slate-800">{doc.name}</h3>
            <p className="truncate font-mono text-[10px] text-slate-400" title={doc.fileName ?? undefined}>{doc.fileName ?? "Sin archivo adjunto"}</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar previsualización" className="rounded-md p-1 text-slate-400 hover:bg-slate-50 hover:text-slate-600">
            <X className="h-4 w-4" />
          </button>
        </div>
        <nav aria-label="Carpeta del documento" className="mt-2 flex flex-wrap items-center gap-1 rounded-lg bg-orange-50/60 px-2.5 py-1.5 text-[11px]">
          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-orange-500" />
          {partes.length === 0 ? (
            <span className="font-semibold text-amber-700">Sin carpeta</span>
          ) : (
            partes.map((p, i) => (
              <span key={`${p}-${i}`} className="inline-flex items-center gap-1">
                {i > 0 && <ChevronRight className="h-3 w-3 text-slate-400" />}
                <span className={i === partes.length - 1 ? "font-bold text-[#9A3412]" : "text-slate-500"}>{p}</span>
              </span>
            ))
          )}
        </nav>
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
          <span className={`rounded-full border px-2 py-0.5 ${COLOR_ESTADO[doc.status]}`}>{doc.status}</span>
          <span className="rounded border border-slate-200 px-1.5 py-0.5 text-slate-500">{doc.type}</span>
          <span className="font-mono text-slate-400">{doc.version}</span>
          {doc.documentNumber && <span className="font-mono text-slate-500">N.º {doc.documentNumber}</span>}
          <span className="text-slate-500">Fecha: {doc.documentDate}</span>
          <span className="text-slate-400">Subido {doc.date} por {doc.user}</span>
          {peso && <span className="text-slate-400">{peso}</span>}
          {doc.edtActividadId && onIrEdt && (
            <button type="button" onClick={onIrEdt} className="rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-sky-700 hover:bg-sky-100">
              Vinculado al EDT
            </button>
          )}
        </div>
      </header>

      <div className="relative min-h-[360px] flex-1 overflow-auto bg-slate-50">
        {estado === "cargando" && <p className="p-10 text-center text-xs text-slate-400">Cargando vista previa…</p>}
        {estado === "error" && <p className="p-10 text-center text-xs text-red-600">No se pudo cargar el archivo. Prueba con «Abrir» o «Descargar».</p>}
        {estado === "sin-vista" && (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-10 text-center">
            <IconoDoc tipo={tipo} className="h-10 w-10 text-slate-300" />
            <p className="text-xs text-slate-500">
              {doc.fileName ? "Este tipo de archivo no tiene vista previa en el navegador. Descárgalo para abrirlo." : "Este registro no tiene archivo adjunto."}
            </p>
          </div>
        )}
        {estado === "listo" && url && tipo === "pdf" && <iframe src={url} title={doc.name} className="h-full min-h-[480px] w-full border-0 bg-white" />}
        {estado === "listo" && url && tipo === "imagen" && (
          <div className="flex h-full items-center justify-center p-4">
            <img src={url} alt={doc.name} className="max-h-full max-w-full rounded border border-slate-200 bg-white object-contain" />
          </div>
        )}
        {estado === "listo" && texto !== null && (
          <pre className="whitespace-pre-wrap break-words p-4 font-mono text-[11px] text-slate-700">{texto}</pre>
        )}
        {estado === "listo" && tabla && (
          <div className="p-2">
            <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Hoja: {tabla.hoja} · primeras {tabla.filas.length} filas</p>
            <table className="w-full border-collapse bg-white text-[11px]">
              <tbody>
                {tabla.filas.map((fila, i) => (
                  <tr key={i} className={i === 0 ? "font-semibold text-slate-800" : "text-slate-600"}>
                    {fila.map((celda, j) => (
                      <td key={j} className="max-w-[220px] truncate border border-slate-200 px-1.5 py-0.5" title={celda}>{celda}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <footer className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 px-3 py-2">
        <button
          type="button"
          disabled={!doc.fileName}
          onClick={() => window.open(api.documentoArchivoUrl(doc.id), "_blank", "noopener,noreferrer")}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40"
        >
          <ExternalLink className="h-3.5 w-3.5" /> Abrir
        </button>
        <button
          type="button"
          disabled={!doc.fileName}
          onClick={() => { window.location.href = api.documentoArchivoUrl(doc.id, true); }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40"
        >
          <Download className="h-3.5 w-3.5" /> Descargar
        </button>
        {puedeEditar && (
          <button type="button" onClick={onEditar} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50">
            <Clock className="h-3.5 w-3.5" /> Nueva versión
          </button>
        )}
        {puedeEliminar && (
          <button
            type="button"
            onClick={() => void onEliminar()}
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-2.5 py-1.5 text-[11px] font-semibold text-red-600 hover:bg-red-50"
          >
            <Trash2 className="h-3.5 w-3.5" /> Eliminar
          </button>
        )}
      </footer>
    </section>
  );
}
