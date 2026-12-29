import { lazy, Suspense, useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ClipboardList,
  Download,
  Eye,
  FileSpreadsheet,
  FolderDown,
  Pencil,
  Plus,
  Send,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import {
  api,
  fechaCorta,
  type FormatoApi,
  type ValorReferenciaApi,
  type ValorTablaApi,
} from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import { SectionHero } from "../../components/SectionHero";
import { CargandoModule, ErrorModule } from "../../components/DataState";
import { DiligenciarFormato } from "./DiligenciarFormato";
import { esAdministrativo, esExterno } from "../../lib/permisos";

/** Plantillas Excel en blanco de los formatos de presupuesto (misma forma que los libros de referencia). */
const PLANTILLAS_FORMATO: Record<string, { archivo: string; etiqueta: string }> = {
  "formato-referencia-ppto-contraste": { archivo: "PPTO_contraste_precios_plantilla.xlsx", etiqueta: "Plantilla Excel" },
  "formato-referencia-ppto-capitulos": { archivo: "PPTO_capitulos_APU_plantilla.xlsx", etiqueta: "Plantilla Excel" },
  "formato-referencia-apu": { archivo: "PPTO_capitulos_APU_plantilla.xlsx", etiqueta: "Plantilla Excel" },
};

const AnalizarValorModal = lazy(() => import("./AnalizarValorModal").then((m) => ({ default: m.AnalizarValorModal })));
const ValorPreviewModal = lazy(() => import("./ValorPreviewModal").then((m) => ({ default: m.ValorPreviewModal })));

const TIPOS_VALOR = ["Presupuesto", "APU", "EDT", "Cronograma", "Otro"];

const sePuedeAnalizar = (nombre: string) => /\.(xlsx|xls|csv|pdf|docx)$/i.test(nombre);

const TAMANO_LEGIBLE = (bytes: number) => {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
};

export function FormatosView() {
  const { usuario } = useAuth();
  const esAdmin = esAdministrativo(usuario?.rol);
  // Un externo solo ve y descarga los formatos (sin diligenciar registros internos).
  const externo = esExterno(usuario?.rol);
  const [valores, setValores] = useState<ValorReferenciaApi[] | null>(null);
  const [formatos, setFormatos] = useState<FormatoApi[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modalValor, setModalValor] = useState(false);
  const [valorEditar, setValorEditar] = useState<ValorReferenciaApi | null>(null);
  const [modalFormato, setModalFormato] = useState(false);
  const [formatoEditar, setFormatoEditar] = useState<FormatoApi | null>(null);
  const [formatoActivo, setFormatoActivo] = useState<FormatoApi | null>(null);
  const [valorPreview, setValorPreview] = useState<ValorReferenciaApi | null>(null);
  const [valorAnalisis, setValorAnalisis] = useState<ValorReferenciaApi | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    try {
      setError(null);
      const [rValores, rFormatos] = await Promise.all([api.valores(), api.formatos()]);
      setValores(rValores.valores);
      setFormatos(rFormatos.formatos);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar el módulo de Formatos.");
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const descargarFormato = async (formato: FormatoApi) => {
    try {
      const { archivo, nombre } = await api.exportarFormato(formato.id, { filas: [] });
      const url = URL.createObjectURL(archivo);
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = nombre;
      enlace.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      mostrarAviso(e instanceof Error ? e.message : "No se pudo descargar el formato.");
    }
  };

  const mostrarAviso = (mensaje: string) => {
    setAviso(mensaje);
    window.setTimeout(() => setAviso(null), 4000);
  };

  const eliminarValor = async (valor: ValorReferenciaApi) => {
    if (!window.confirm(`¿Eliminar el valor de referencia “${valor.nombre}”? Los formatos asociados quedarán sin valor base.`)) return;
    try {
      await api.eliminarValor(valor.id);
      mostrarAviso(`Valor “${valor.nombre}” eliminado.`);
      void cargar();
    } catch (e) {
      mostrarAviso(e instanceof Error ? e.message : "No se pudo eliminar el valor");
    }
  };

  const eliminarFormato = async (formato: FormatoApi) => {
    const mensaje = formato.esReferencia
      ? `¿Desactivar el formato de referencia “${formato.nombre}”? Conserva sus ${formato.totalRegistros} registro(s), pero deja de aparecer en la lista.`
      : `¿Eliminar el formato “${formato.nombre}” junto con sus ${formato.totalRegistros} registro(s)?`;
    if (!window.confirm(mensaje)) return;
    try {
      await api.eliminarFormato(formato.id);
      mostrarAviso(
        formato.esReferencia
          ? `Formato de referencia “${formato.nombre}” desactivado.`
          : `Formato “${formato.nombre}” eliminado.`,
      );
      void cargar();
    } catch (e) {
      mostrarAviso(e instanceof Error ? e.message : "No se pudo eliminar el formato");
    }
  };

  if (error) return <ErrorModule mensaje={error} onRetry={cargar} />;
  if (valores === null || formatos === null) return <CargandoModule mensaje="Cargando Formatos…" />;

  return (
    <div className="space-y-5">
      <SectionHero
        eyebrow="Formatos institucionales"
        icon={ClipboardList}
        title="Formatos"
        subtitle="Valores de referencia preestablecidos y formatos que se diligencian desde la plataforma."
        kpis={[
          { label: "Valores de referencia", value: valores.length, icon: FolderDown },
          { label: "Formatos", value: formatos.length, icon: ClipboardList },
          { label: "Registros", value: formatos.reduce((suma, f) => suma + f.totalRegistros, 0), icon: Send },
          { label: "De referencia", value: formatos.filter((f) => f.esReferencia).length, icon: FileSpreadsheet },
        ]}
      />

      {aviso && (
        <div className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm font-medium text-green-700">
          {aviso}
        </div>
      )}

      <section className="sei-fade-up rounded-lg border border-gray-100 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#C2410C]/10">
              <FolderDown className="h-4 w-4 text-[#C2410C]" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-gray-800">Valores de referencia</h2>
              <p className="text-xs text-gray-400">
                {valores.length === 0 ? "Sin archivos subidos" : `${valores.length} archivo(s)`}
              </p>
            </div>
          </div>
          {esAdmin && (
            <button
              type="button"
              onClick={() => setModalValor(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#F39200] px-3.5 py-2 text-xs font-bold text-[#1B1B1B] transition-colors hover:bg-[#FFAA2B]"
            >
              <Plus className="h-3.5 w-3.5" />
              Subir valor
            </button>
          )}
        </div>

        {valores.length === 0 ? (
          <p className="px-5 py-8 text-center text-xs text-gray-400">
            Sube aquí los Excel de valores (presupuesto, APU, EDT) que servirán de base para los formatos.
          </p>
        ) : (
          <ul className="divide-y divide-gray-50">
            {valores.map((valor) => (
              <li key={valor.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                <FileSpreadsheet className="h-4 w-4 flex-shrink-0 text-emerald-600" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-gray-800">{valor.nombre}</p>
                  <p className="truncate text-xs text-gray-400">
                    {valor.tipo} · {valor.archivoNombre} · {TAMANO_LEGIBLE(Number(valor.archivoTamano))} ·{" "}
                    {fechaCorta(valor.creadoEn)}
                    {valor.actualizadoEn.slice(0, 10) !== valor.creadoEn.slice(0, 10)
                      ? ` · actualizado ${fechaCorta(valor.actualizadoEn)}`
                      : ""}
                    {valor.totalTablas > 0 ? ` · ${valor.totalTablas} tabla(s) analizada(s)` : ""}
                  </p>
                  {valor.descripcion && (
                    <p className="mt-0.5 truncate text-xs text-gray-400">{valor.descripcion}</p>
                  )}
                </div>
                {esAdmin && sePuedeAnalizar(valor.archivoNombre) && (
                  <button
                    type="button"
                    onClick={() => setValorAnalisis(valor)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#C2410C]/10 px-3 py-1.5 text-xs font-bold text-[#C2410C] transition-colors hover:bg-[#C2410C]/20"
                  >
                    <Table2 className="h-3.5 w-3.5" />
                    Analizar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setValorPreview(valor)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-600 transition-colors hover:bg-gray-50"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Vista previa
                </button>
                <a
                  href={api.valorArchivoUrl(valor.id, true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-600 transition-colors hover:bg-gray-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Descargar
                </a>
                {esAdmin && (
                  <button
                    type="button"
                    onClick={() => setValorEditar(valor)}
                    aria-label={`Editar ${valor.nombre}`}
                    title="Editar referencia o subir nueva versión"
                    className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-amber-50 hover:text-amber-600"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}
                {esAdmin && (
                  <button
                    type="button"
                    onClick={() => void eliminarValor(valor)}
                    aria-label={`Eliminar ${valor.nombre}`}
                    className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="sei-fade-up rounded-lg border border-gray-100 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#C2410C]/10">
              <ClipboardList className="h-4 w-4 text-[#C2410C]" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-gray-800">Formatos para diligenciar</h2>
              <p className="text-xs text-gray-400">
                {formatos.length === 0 ? "Sin formatos creados" : `${formatos.length} formato(s)`}
              </p>
            </div>
          </div>
          {esAdmin && (
            <button
              type="button"
              onClick={() => setModalFormato(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#F39200] px-3.5 py-2 text-xs font-bold text-[#1B1B1B] transition-colors hover:bg-[#FFAA2B]"
            >
              <Plus className="h-3.5 w-3.5" />
              Nuevo formato
            </button>
          )}
        </div>

        {formatos.length === 0 ? (
          <p className="px-5 py-8 text-center text-xs text-gray-400">
            Crea el primer formato definiendo sus campos; luego se podrá diligenciar desde aquí.
          </p>
        ) : (
          <ul className="divide-y divide-gray-50">
            {formatos.map((formato) => (
              <li key={formato.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-semibold text-gray-800">{formato.nombre}</p>
                    {formato.esReferencia && (
                      <span className="flex-shrink-0 rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#9A3412]">
                        Referencia
                      </span>
                    )}
                  </div>
                  <p className="truncate text-xs text-gray-400">
                    {formato.campos.length} campo(s)
                    {formato.valorNombre ? ` · basado en “${formato.valorNombre}”` : ""} ·{" "}
                    {formato.totalRegistros} registro(s)
                  </p>
                  {formato.descripcion && PLANTILLAS_FORMATO[formato.id] && (
                    <p className="mt-0.5 line-clamp-2 text-[11px] text-gray-400">{formato.descripcion}</p>
                  )}
                </div>
                {PLANTILLAS_FORMATO[formato.id] && (
                  <a
                    href={`${import.meta.env.BASE_URL}plantillas/${PLANTILLAS_FORMATO[formato.id].archivo}`}
                    download
                    title="Descargar la estructura en Excel para llenarla fuera de la plataforma"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-600 transition-colors hover:bg-gray-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {PLANTILLAS_FORMATO[formato.id].etiqueta}
                  </a>
                )}
                {externo ? (
                  <button
                    type="button"
                    onClick={() => void descargarFormato(formato)}
                    title="Descargar el formato en Excel"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#C2410C]/10 px-3 py-1.5 text-xs font-bold text-[#C2410C] transition-colors hover:bg-[#C2410C]/20"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Descargar Excel
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setFormatoActivo(formato)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#C2410C]/10 px-3 py-1.5 text-xs font-bold text-[#C2410C] transition-colors hover:bg-[#C2410C]/20"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Diligenciar
                  </button>
                )}
                {esAdmin && (
                  <button
                    type="button"
                    onClick={() => setFormatoEditar(formato)}
                    aria-label={`Editar ${formato.nombre}`}
                    title="Editar formato"
                    className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-amber-50 hover:text-amber-600"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}
                {esAdmin && (
                  <button
                    type="button"
                    onClick={() => void eliminarFormato(formato)}
                    aria-label={`Eliminar ${formato.nombre}`}
                    className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {modalValor && (
        <ModalValor
          onCerrar={() => setModalValor(false)}
          onListo={(mensaje) => {
            setModalValor(false);
            mostrarAviso(mensaje);
            void cargar();
          }}
        />
      )}

      {valorEditar && (
        <ModalValor
          valor={valorEditar}
          onCerrar={() => setValorEditar(null)}
          onListo={(mensaje) => {
            setValorEditar(null);
            mostrarAviso(mensaje);
            void cargar();
          }}
        />
      )}

      {modalFormato && (
        <ModalFormato
          valores={valores}
          onCerrar={() => setModalFormato(false)}
          onListo={(mensaje) => {
            setModalFormato(false);
            mostrarAviso(mensaje);
            void cargar();
          }}
        />
      )}

      {valorPreview && (
        <Suspense fallback={<div className="fixed inset-0 z-50 grid place-items-center bg-black/30 text-sm text-white">Cargando vista previa…</div>}>
          <ValorPreviewModal valor={valorPreview} onCerrar={() => setValorPreview(null)} />
        </Suspense>
      )}

      {valorAnalisis && (
        <Suspense fallback={<div className="fixed inset-0 z-50 grid place-items-center bg-black/30 text-sm text-white">Cargando herramientas de análisis…</div>}>
          <AnalizarValorModal
            valor={valorAnalisis}
            onCerrar={() => {
              setValorAnalisis(null);
              void cargar();
            }}
            onCambio={() => void cargar()}
          />
        </Suspense>
      )}

      {formatoEditar && (
        <ModalFormato
          valores={valores}
          formato={formatoEditar}
          onCerrar={() => setFormatoEditar(null)}
          onListo={(mensaje) => {
            setFormatoEditar(null);
            mostrarAviso(mensaje);
            void cargar();
          }}
        />
      )}

      {formatoActivo && (
        <DiligenciarFormato
          formato={formatoActivo}
          onCerrar={() => {
            setFormatoActivo(null);
            void cargar();
          }}
          onGuardado={(mensaje) => mostrarAviso(mensaje)}
        />
      )}
    </div>
  );
}

function Modal({ titulo, onCerrar, children }: { titulo: string; onCerrar: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <h3 className="text-sm font-bold text-gray-900">{titulo}</h3>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar"
            className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

const INPUT =
  "w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-800 outline-none transition-colors focus:border-[#C2410C] focus:ring-2 focus:ring-[#C2410C]/20";

function ModalValor({
  valor,
  onCerrar,
  onListo,
}: {
  valor?: ValorReferenciaApi;
  onCerrar: () => void;
  onListo: (mensaje: string) => void;
}) {
  const editar = Boolean(valor);
  const [nombre, setNombre] = useState(valor?.nombre ?? "");
  const [tipo, setTipo] = useState(valor?.tipo ?? TIPOS_VALOR[0]);
  const [descripcion, setDescripcion] = useState(valor?.descripcion ?? "");
  const [archivo, setArchivo] = useState<File | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const opcionesTipo = TIPOS_VALOR.includes(tipo) ? TIPOS_VALOR : [tipo, ...TIPOS_VALOR];

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (!editar && !archivo) {
      setError("Selecciona un archivo");
      return;
    }
    setCargando(true);
    setError(null);
    try {
      if (valor) {
        await api.actualizarValor(valor.id, {
          nombre: nombre.trim() || undefined,
          tipo,
          descripcion: descripcion.trim() || null,
        });
        if (archivo) await api.reemplazarValorArchivo(valor.id, archivo);
        onListo(
          `Valor “${nombre.trim() || valor.nombre}” actualizado${
            archivo ? " con una nueva versión del archivo" : ""
          }.`,
        );
      } else {
        await api.subirValor(archivo!, {
          tipo,
          nombre: nombre.trim() || undefined,
          descripcion: descripcion.trim() || undefined,
        });
        onListo(`Valor “${nombre.trim() || archivo!.name}” subido correctamente.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar el valor");
    } finally {
      setCargando(false);
    }
  };

  return (
    <Modal
      titulo={editar ? "Editar valor de referencia" : "Subir valor de referencia"}
      onCerrar={onCerrar}
    >
      <form onSubmit={enviar} className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-bold text-gray-600">Tipo</label>
          <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={INPUT}>
            {opcionesTipo.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold text-gray-600">Nombre (opcional)</label>
          <input
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Presupuesto La Palizada"
            className={INPUT}
            maxLength={200}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold text-gray-600">Descripción (opcional)</label>
          <textarea
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
            rows={2}
            className={INPUT}
            maxLength={500}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold text-gray-600">
            {editar ? "Nueva versión del archivo (opcional)" : "Archivo"}
          </label>
          <input
            type="file"
            accept=".xls,.xlsx,.pdf,.doc,.docx,.csv,.txt,.png,.jpg,.jpeg"
            onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
            className="w-full text-sm text-gray-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#C2410C]/10 file:px-3 file:py-2 file:text-xs file:font-bold file:text-[#C2410C]"
          />
          {editar && !archivo && (
            <p className="mt-1 text-[11px] text-gray-400">
              Archivo actual: {valor!.archivoNombre}. Si adjuntas otro, lo reemplaza y conserva las
              tablas ya analizadas.
            </p>
          )}
          {archivo && (
            <p className="mt-1 text-xs text-gray-400">
              {archivo.name} · {TAMANO_LEGIBLE(archivo.size)}
            </p>
          )}
        </div>
        {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCerrar}
            className="rounded-lg border border-gray-200 px-4 py-2 text-xs font-bold text-gray-600 transition-colors hover:bg-gray-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={cargando}
            className="rounded-lg bg-[#C2410C] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#9A3412] disabled:opacity-50"
          >
            {cargando ? "Guardando…" : editar ? "Guardar cambios" : "Subir"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ModalFormato({
  valores,
  formato,
  onCerrar,
  onListo,
}: {
  valores: ValorReferenciaApi[];
  formato?: FormatoApi;
  onCerrar: () => void;
  onListo: (mensaje: string) => void;
}) {
  const editar = Boolean(formato);
  const [nombre, setNombre] = useState(formato?.nombre ?? "");
  const [descripcion, setDescripcion] = useState(formato?.descripcion ?? "");
  const [valorId, setValorId] = useState(formato?.valorId ?? "");
  const [tablas, setTablas] = useState<ValorTablaApi[]>([]);
  const [tablaId, setTablaId] = useState("");
  const [campos, setCampos] = useState<string[]>(
    formato?.campos.length ? formato.campos : [""],
  );
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTablaId("");
    if (!valorId) {
      setTablas([]);
      return;
    }
    let cancelado = false;
    api
      .valorTablas(valorId)
      .then(({ tablas: lista }) => {
        if (!cancelado) setTablas(lista);
      })
      .catch(() => {
        if (!cancelado) setTablas([]);
      });
    return () => {
      cancelado = true;
    };
  }, [valorId]);

  const usarColumnas = (id: string) => {
    const tabla = tablas.find((item) => item.id === id);
    if (!tabla) return;
    if (
      campos.some((campo) => campo.trim()) &&
      !window.confirm("Se reemplazarán los campos actuales por las columnas de la tabla. ¿Continuar?")
    ) {
      return;
    }
    setTablaId(id);
    setCampos(tabla.columnas.map((columna) => columna.etiqueta).slice(0, 60));
  };

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    const limpios = campos.map((c) => c.trim()).filter(Boolean);
    if (limpios.length === 0) {
      setError("Define al menos un campo");
      return;
    }
    setCargando(true);
    setError(null);
    try {
      if (formato) {
        await api.actualizarFormato(formato.id, {
          nombre: nombre.trim(),
          descripcion: descripcion.trim() || null,
          campos: limpios,
          valorId: valorId || null,
        });
        onListo(`Formato “${nombre.trim()}” actualizado correctamente.`);
      } else {
        await api.crearFormato({
          nombre: nombre.trim(),
          descripcion: descripcion.trim() || undefined,
          campos: limpios,
          valorId: valorId || null,
        });
        onListo(`Formato “${nombre.trim()}” creado correctamente.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar el formato");
    } finally {
      setCargando(false);
    }
  };

  return (
    <Modal titulo={editar ? "Editar formato" : "Nuevo formato"} onCerrar={onCerrar}>
      <form onSubmit={enviar} className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-bold text-gray-600">Nombre</label>
          <input
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Formato de control de calidad"
            className={INPUT}
            maxLength={200}
            required
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold text-gray-600">Descripción (opcional)</label>
          <textarea
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
            rows={2}
            className={INPUT}
            maxLength={500}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold text-gray-600">
            Valor de referencia (opcional)
          </label>
          <select value={valorId} onChange={(e) => setValorId(e.target.value)} className={INPUT}>
            <option value="">Sin valor asociado</option>
            {valores.map((v) => (
              <option key={v.id} value={v.id}>
                {v.nombre} ({v.tipo})
              </option>
            ))}
          </select>
        </div>
        {tablas.length > 0 && (
          <div>
            <label className="mb-1 block text-xs font-bold text-gray-600">
              Columnas desde tabla analizada (opcional)
            </label>
            <select value={tablaId} onChange={(e) => usarColumnas(e.target.value)} className={INPUT}>
              <option value="">Definir campos manualmente</option>
              {tablas.map((tabla) => (
                <option key={tabla.id} value={tabla.id}>
                  {tabla.hoja} · {tabla.columnas.length} columna(s)
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-gray-400">
              Copia las etiquetas de la hoja como campos del formato.
            </p>
          </div>
        )}
        <div>
          <label className="mb-1 block text-xs font-bold text-gray-600">Campos a diligenciar</label>
          <div className="space-y-2">
            {campos.map((campo, indice) => (
              <div key={indice} className="flex items-center gap-2">
                <input
                  value={campo}
                  onChange={(e) =>
                    setCampos((prev) => prev.map((c, i) => (i === indice ? e.target.value : c)))
                  }
                  placeholder={`Campo ${indice + 1}`}
                  className={INPUT}
                  maxLength={120}
                />
                <button
                  type="button"
                  onClick={() => setCampos((prev) => prev.filter((_, i) => i !== indice))}
                  aria-label="Quitar campo"
                  className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setCampos((prev) => [...prev, ""])}
              className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-gray-300 px-3 py-2 text-xs font-bold text-gray-500 transition-colors hover:border-[#C2410C] hover:text-[#C2410C]"
            >
              <Plus className="h-3.5 w-3.5" />
              Agregar campo
            </button>
          </div>
        </div>
        {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCerrar}
            className="rounded-lg border border-gray-200 px-4 py-2 text-xs font-bold text-gray-600 transition-colors hover:bg-gray-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={cargando}
            className="rounded-lg bg-[#C2410C] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#9A3412] disabled:opacity-50"
          >
            {cargando ? "Guardando…" : editar ? "Guardar cambios" : "Crear formato"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

