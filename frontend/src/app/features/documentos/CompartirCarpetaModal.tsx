import { useCallback, useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ClipboardList,
  Copy,
  Link2,
  ShieldOff,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  api,
  ApiError,
  fechaCorta,
  type AccesoCompartidoApi,
  type CompartidoApi,
} from "../../api/client";
import { nombreCarpeta } from "../../lib/carpetas";

const VIGENCIAS = [
  { valor: "", etiqueta: "Sin vencimiento" },
  { valor: "7", etiqueta: "7 días" },
  { valor: "15", etiqueta: "15 días" },
  { valor: "30", etiqueta: "30 días" },
  { valor: "90", etiqueta: "90 días" },
];

type EnlaceCreado = { url: string; etiqueta: string };

export function CompartirCarpetaModal({
  abierto,
  proyectoId,
  carpeta,
  onCerrar,
}: {
  abierto: boolean;
  proyectoId: string;
  carpeta: string;
  onCerrar: () => void;
}) {
  const [enlaces, setEnlaces] = useState<CompartidoApi[]>([]);
  const [etiqueta, setEtiqueta] = useState("");
  const [permiteSubida, setPermiteSubida] = useState(true);
  const [vigencia, setVigencia] = useState("");
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creado, setCreado] = useState<EnlaceCreado | null>(null);
  const [copiado, setCopiado] = useState<string | null>(null);
  const [accesos, setAccesos] = useState<Record<string, AccesoCompartidoApi[] | "cargando">>({});

  const cargar = useCallback(async () => {
    setError(null);
    try {
      const { compartidos } = await api.compartidos(proyectoId, carpeta);
      setEnlaces(compartidos);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No se pudieron cargar los enlaces.");
    }
  }, [proyectoId, carpeta]);

  useEffect(() => {
    if (!abierto) return;
    setEtiqueta("");
    setPermiteSubida(true);
    setVigencia("");
    setCreado(null);
    setCopiado(null);
    setAccesos({});
    void cargar();
  }, [abierto, cargar]);

  if (!abierto) return null;

  const copiar = async (texto: string, clave: string) => {
    try {
      await navigator.clipboard.writeText(texto);
    } catch {
      const campo = document.createElement("textarea");
      campo.value = texto;
      document.body.appendChild(campo);
      campo.select();
      document.execCommand("copy");
      campo.remove();
    }
    setCopiado(clave);
    window.setTimeout(() => setCopiado((actual) => (actual === clave ? null : actual)), 2200);
  };

  const crear = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (creando) return;
    setCreando(true);
    setError(null);

    try {
      const resultado = await api.crearCompartido({
        proyectoId,
        carpeta,
        etiqueta: etiqueta.trim(),
        permiteSubida,
        diasVigencia: vigencia ? Number(vigencia) : null,
      });
      const url = `${window.location.origin}/compartido/${resultado.token}`;
      setCreado({ url, etiqueta: etiqueta.trim() });
      setEnlaces((actual) => [resultado.compartido, ...actual]);
      setEtiqueta("");
      await copiar(url, "nuevo");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No se pudo crear el enlace.");
    } finally {
      setCreando(false);
    }
  };

  const revocar = async (enlace: CompartidoApi) => {
    if (
      !window.confirm(
        `¿Revocar el enlace${enlace.etiqueta ? ` de “${enlace.etiqueta}”` : ""}? La persona externa dejará de tener acceso inmediatamente.`,
      )
    ) {
      return;
    }
    try {
      await api.revocarCompartido(enlace.id);
      setEnlaces((actual) => actual.filter((item) => item.id !== enlace.id));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No se pudo revocar el enlace.");
    }
  };

  const verAccesos = async (id: string) => {
    if (accesos[id]) {
      setAccesos((actual) => {
        const copia = { ...actual };
        delete copia[id];
        return copia;
      });
      return;
    }
    setAccesos((actual) => ({ ...actual, [id]: "cargando" }));
    try {
      const { accesos: lista } = await api.accesosCompartido(id);
      setAccesos((actual) => ({ ...actual, [id]: lista }));
    } catch {
      setAccesos((actual) => ({ ...actual, [id]: [] }));
    }
  };

  const activos = enlaces.filter((enlace) => !enlace.revocadoEn);

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4">
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-2xl bg-white shadow-xl sm:rounded-lg">
        <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-sm font-bold text-gray-900">
              <Link2 className="h-4 w-4 text-[#C2410C]" />
              Compartir carpeta
            </h2>
            <p className="mt-1 truncate text-xs text-slate-500" title={carpeta}>
              {nombreCarpeta(carpeta)} · <span className="font-mono text-[11px]">{proyectoId}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar"
            className="rounded-md p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form className="space-y-3 px-5 py-4" onSubmit={crear}>
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-800">
            Las personas externas podrán descargar y, si lo permites, cargar archivos en esta
            carpeta. No pueden modificar ni eliminar documentos y cada enlace es revocable.
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="compartir-etiqueta" className="text-xs font-semibold text-slate-700">
                Para quién <span className="font-normal text-slate-400">(opcional)</span>
              </label>
              <input
                id="compartir-etiqueta"
                type="text"
                maxLength={120}
                value={etiqueta}
                onChange={(event) => setEtiqueta(event.target.value)}
                placeholder="Ej.: Interventoría, contratista…"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-[#F39200] focus:ring-4 focus:ring-[#F39200]/15"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="compartir-vigencia" className="text-xs font-semibold text-slate-700">
                Vigencia
              </label>
              <select
                id="compartir-vigencia"
                value={vigencia}
                onChange={(event) => setVigencia(event.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-[#F39200] focus:ring-4 focus:ring-[#F39200]/15"
              >
                {VIGENCIAS.map((opcion) => (
                  <option key={opcion.valor} value={opcion.valor}>
                    {opcion.etiqueta}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2.5">
            <input
              type="checkbox"
              checked={permiteSubida}
              onChange={(event) => setPermiteSubida(event.target.checked)}
              className="h-4 w-4 accent-[#F39200]"
            />
            <span className="text-xs font-medium text-slate-700">
              Permitir que carguen archivos (quedan como <strong>Borrador</strong> y se notifica al
              líder y a los administradores)
            </span>
          </label>

          {error && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={creando}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#F39200] px-4 py-2.5 text-sm font-bold text-[#1B1B1B] transition-colors hover:bg-[#FFAA2B] disabled:opacity-60"
          >
            <Link2 className="h-4 w-4" />
            {creando ? "Creando enlace…" : "Crear enlace"}
          </button>
        </form>

        {creado && (
          <div className="mx-5 mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
            <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-800">
              <Check className="h-4 w-4" /> Enlace creado
              {creado.etiqueta ? ` para ${creado.etiqueta}` : ""}
            </p>
            <div className="mt-2 flex items-center gap-2">
              <input
                readOnly
                value={creado.url}
                onFocus={(event) => event.currentTarget.select()}
                className="min-w-0 flex-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-2 font-mono text-[11px] text-slate-700"
              />
              <button
                type="button"
                onClick={() => void copiar(creado.url, "nuevo")}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-emerald-800"
              >
                {copiado === "nuevo" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiado === "nuevo" ? "Copiado" : "Copiar"}
              </button>
            </div>
            <p className="mt-1.5 text-[11px] text-emerald-700">
              El enlace se muestra una sola vez y quedó copiado. Compártelo por el medio que prefieras.
            </p>
          </div>
        )}

        <div className="border-t border-gray-100 px-5 py-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Enlaces activos
            </h3>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-500">
              {activos.length}
            </span>
          </div>

          {activos.length === 0 ? (
            <p className="mt-2 rounded-lg border border-dashed border-gray-200 px-3 py-4 text-center text-xs text-gray-500">
              Aún no hay enlaces para esta carpeta.
            </p>
          ) : (
            <ul className="mt-2 space-y-2">
              {activos.map((enlace) => {
                const detalle = accesos[enlace.id];
                return (
                  <li key={enlace.id} className="rounded-lg border border-slate-200 bg-white p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-slate-800">
                          {enlace.etiqueta || "Sin etiqueta"}
                        </p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-medium text-slate-500">
                          <span className="font-mono">••••{enlace.tokenUltimos}</span>
                          <span>· {enlace.permiteSubida ? "Descarga y carga" : "Solo descarga"}</span>
                          <span>
                            · {enlace.expiraEn ? `Vence ${fechaCorta(enlace.expiraEn)}` : "Sin vencimiento"}
                          </span>
                        </p>
                        <p className="mt-0.5 text-[10px] text-slate-400">
                          Creado {fechaCorta(enlace.creadoEn)} por {enlace.creadoPor} ·{" "}
                          {enlace.accesos} acceso{enlace.accesos === 1 ? "" : "s"} ·{" "}
                          {enlace.subidas} carga{enlace.subidas === 1 ? "" : "s"}
                          {enlace.ultimoAccesoEn
                            ? ` · último ${fechaCorta(enlace.ultimoAccesoEn)}`
                            : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void verAccesos(enlace.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2 py-1.5 text-[10px] font-semibold text-gray-600 transition-colors hover:border-orange-200 hover:bg-orange-50 hover:text-orange-700"
                        >
                          <ClipboardList className="h-3 w-3" />
                          {detalle ? "Ocultar" : "Accesos"}
                        </button>
                        <button
                          type="button"
                          onClick={() => void revocar(enlace)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2 py-1.5 text-[10px] font-semibold text-red-600 transition-colors hover:bg-red-50"
                        >
                          <Trash2 className="h-3 w-3" />Revocar
                        </button>
                      </div>
                    </div>

                    {detalle === "cargando" && (
                      <p className="mt-2 text-[10px] text-slate-400">Cargando accesos…</p>
                    )}
                    {Array.isArray(detalle) && (
                      <div className="mt-2 max-h-40 overflow-y-auto rounded-md bg-slate-50 p-2">
                        {detalle.length === 0 ? (
                          <p className="text-[10px] text-slate-400">Sin accesos registrados.</p>
                        ) : (
                          <ul className="space-y-1">
                            {detalle.map((acceso, indice) => (
                              <li
                                key={`${enlace.id}-${indice}`}
                                className="flex items-center justify-between gap-2 text-[10px] text-slate-600"
                              >
                                <span className="inline-flex items-center gap-1 font-semibold">
                                  {acceso.accion === "Subida" ? (
                                    <Upload className="h-3 w-3 text-emerald-600" />
                                  ) : acceso.accion === "Descarga" ? (
                                    <ShieldOff className="h-3 w-3 text-slate-400" />
                                  ) : (
                                    <Link2 className="h-3 w-3 text-orange-600" />
                                  )}
                                  {acceso.accion}
                                </span>
                                <span className="truncate" title={acceso.detalle}>
                                  {acceso.detalle}
                                </span>
                                <span className="shrink-0 font-mono text-slate-400">
                                  {new Date(acceso.creadoEn).toLocaleString("es-CO")}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
