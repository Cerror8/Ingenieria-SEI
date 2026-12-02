import { useMemo } from "react";
import { CheckCircle2, ChevronDown, CircleDashed, Clock, Eye, FolderOpen, XCircle } from "lucide-react";
import { api } from "../../api/client";
import { nombreCarpeta } from "../../lib/carpetas";
import type { Document } from "../../types";

const ESTILO_ESTADO_DOC: Record<Document["status"], { texto: string }> = {
  Aprobado: { texto: "text-emerald-800 font-semibold" },
  "En revisión": { texto: "text-amber-800" },
  Rechazado: { texto: "text-rose-700" },
  Borrador: { texto: "text-slate-500" },
};

function IconoEstadoDocumento({ estado }: { estado: Document["status"] }) {
  if (estado === "Aprobado") {
    return <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />;
  }
  if (estado === "En revisión") {
    return <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />;
  }
  if (estado === "Rechazado") {
    return <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />;
  }
  return <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-slate-300" />;
}

export function BloqueCarpeta({
  nombre,
  ruta,
  documentos,
  onFiltrar,
}: {
  nombre: string;
  ruta: string | null;
  documentos: Document[];
  onFiltrar?: () => void;
}) {
  const aprobados = documentos.filter((doc) => doc.status === "Aprobado").length;
  const edt = documentos.filter((doc) => doc.edtActividadId).length;
  const completa = documentos.length > 0 && aprobados === documentos.length;

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <header className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5">
        {onFiltrar ? (
          <button
            type="button"
            onClick={onFiltrar}
            title={ruta ?? nombre}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
          >
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-orange-500" />
            <span className="truncate text-sm font-bold text-slate-800 transition-colors hover:text-[#C2410C]">
              {nombre}
            </span>
          </button>
        ) : (
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm font-bold text-amber-700">
            <FolderOpen className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{nombre}</span>
          </span>
        )}
        <div className="flex shrink-0 items-center gap-1.5">
          {edt > 0 && (
            <span className="rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[9px] font-bold uppercase text-sky-700">
              EDT {edt}
            </span>
          )}
          <span
            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
              completa
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-slate-200 bg-white text-slate-500"
            }`}
          >
            {aprobados}/{documentos.length}
          </span>
        </div>
      </header>
      <ul className="divide-y divide-slate-50">
        {documentos.map((doc) => (
          <li key={doc.id} className="flex items-start gap-2 px-4 py-2">
            <IconoEstadoDocumento estado={doc.status} />
            <div className="min-w-0 flex-1">
              <button
                type="button"
                disabled={!doc.fileName}
                onClick={() =>
                  window.open(api.documentoArchivoUrl(doc.id), "_blank", "noopener,noreferrer")
                }
                title={doc.fileName ?? undefined}
                className={`block w-full truncate text-left text-xs leading-snug ${ESTILO_ESTADO_DOC[doc.status].texto} ${
                  doc.fileName ? "hover:underline" : "cursor-default"
                }`}
              >
                {doc.name}
              </button>
              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                <span>{doc.type}</span>
                <span aria-hidden>·</span>
                <span className="font-mono">{doc.version}</span>
                <span aria-hidden>·</span>
                <span>{doc.documentDate}</span>
                {doc.edtActividadId && (
                  <span className="rounded bg-sky-100 px-1 text-[9px] font-bold uppercase text-sky-700">
                    EDT
                  </span>
                )}
              </p>
            </div>
            <button
              type="button"
              disabled={!doc.fileName}
              onClick={() =>
                window.open(api.documentoArchivoUrl(doc.id), "_blank", "noopener,noreferrer")
              }
              title="Abrir documento"
              aria-label={`Abrir ${doc.name}`}
              className="shrink-0 rounded-md border border-slate-200 p-1 text-slate-400 transition-colors hover:border-orange-200 hover:bg-orange-50 hover:text-orange-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Eye className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Vista de carpetas de un proyecto: bloques con los documentos cargados y un
// panel plegable con las carpetas de la plantilla que siguen vacías.
export function VistaGeneralCarpetas({
  carpetas,
  documentos,
  onVerCarpeta,
  mensajeVacio = "Este proyecto no tiene carpetas ni documentos.",
}: {
  carpetas: string[];
  documentos: Document[];
  onVerCarpeta?: (ruta: string) => void;
  mensajeVacio?: string;
}) {
  const { conDocumentos, vacias, sinCarpeta } = useMemo(() => {
    const porRuta = new Map<string, Document[]>();
    const sinCarpeta: Document[] = [];
    for (const doc of documentos) {
      if (!doc.folder) {
        sinCarpeta.push(doc);
        continue;
      }
      const lista = porRuta.get(doc.folder) ?? [];
      lista.push(doc);
      porRuta.set(doc.folder, lista);
    }
    const rutas = [
      ...carpetas,
      ...[...porRuta.keys()]
        .filter((ruta) => !carpetas.includes(ruta))
        .sort((a, b) => a.localeCompare(b)),
    ];
    const bloques = rutas.map((ruta) => ({ ruta, documentos: porRuta.get(ruta) ?? [] }));
    return {
      conDocumentos: bloques.filter((bloque) => bloque.documentos.length > 0),
      vacias: bloques.filter((bloque) => bloque.documentos.length === 0),
      sinCarpeta,
    };
  }, [carpetas, documentos]);

  if (conDocumentos.length === 0 && vacias.length === 0 && sinCarpeta.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-6 text-center text-xs text-slate-400">
        {mensajeVacio}
      </p>
    );
  }

  return (
    <>
      {(conDocumentos.length > 0 || sinCarpeta.length > 0) && (
        <div className="grid gap-3 lg:grid-cols-2">
          {conDocumentos.map((carpeta) => (
            <BloqueCarpeta
              key={carpeta.ruta}
              nombre={nombreCarpeta(carpeta.ruta)}
              ruta={carpeta.ruta}
              documentos={carpeta.documentos}
              onFiltrar={onVerCarpeta ? () => onVerCarpeta(carpeta.ruta) : undefined}
            />
          ))}
          {sinCarpeta.length > 0 && (
            <BloqueCarpeta nombre="Sin carpeta" ruta={null} documentos={sinCarpeta} />
          )}
        </div>
      )}
      {vacias.length > 0 && (
        <details className="group rounded-xl border border-slate-200 bg-white">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-500 transition-colors hover:bg-slate-50/70 [&::-webkit-details-marker]:hidden">
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-slate-300" />
            Carpetas sin documentos ({vacias.length})
            <ChevronDown className="ml-auto h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
          </summary>
          <div className="grid gap-1 border-t border-slate-100 px-3 py-2 sm:grid-cols-2 xl:grid-cols-3">
            {vacias.map((carpeta) => (
              <button
                key={carpeta.ruta}
                type="button"
                onClick={onVerCarpeta ? () => onVerCarpeta(carpeta.ruta) : undefined}
                title={carpeta.ruta}
                className="flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-left text-[11px] font-medium text-slate-400 transition-colors hover:bg-slate-50 hover:text-slate-700"
              >
                <FolderOpen className="h-3 w-3 shrink-0 text-slate-300" />
                <span className="truncate">{nombreCarpeta(carpeta.ruta)}</span>
                <span className="ml-auto font-mono text-[10px]">0</span>
              </button>
            ))}
          </div>
        </details>
      )}
    </>
  );
}
