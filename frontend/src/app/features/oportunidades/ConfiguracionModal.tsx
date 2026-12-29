import { useEffect, useState, type KeyboardEvent } from "react";
import { Loader2, Plus, X } from "lucide-react";
import { api, ApiError, type ConfiguracionOportunidadesApi } from "../../api/client";

/** Tipos de contrato tal como los publica SECOP II. */
const TIPOS_SECOP = [
  "Obra",
  "Interventoría",
  "Consultoría",
  "Prestación de servicios",
  "Decreto 092 de 2017",
  "Compraventa",
  "Suministros",
];

const DEPARTAMENTOS = [
  "Nariño", "Cauca", "Putumayo", "Valle del Cauca", "Huila", "Caquetá", "Amazonas", "Antioquia",
  "Atlántico", "Bogotá D.C.", "Bolívar", "Boyacá", "Caldas", "Casanare", "Cesar", "Chocó",
  "Córdoba", "Cundinamarca", "Guainía", "Guaviare", "La Guajira", "Magdalena", "Meta",
  "Norte de Santander", "Quindío", "Risaralda", "San Andrés, Providencia y Santa Catalina",
  "Santander", "Sucre", "Tolima", "Arauca", "Vaupés", "Vichada",
];

function EditorEtiquetas({
  id,
  etiqueta,
  ayuda,
  valores,
  onChange,
  sugerencias,
}: {
  id: string;
  etiqueta: string;
  ayuda: string;
  valores: string[];
  onChange: (valores: string[]) => void;
  sugerencias?: string[];
}) {
  const [texto, setTexto] = useState("");
  const agregar = (valor: string) => {
    const limpio = valor.trim();
    if (!limpio || valores.some((v) => v.toLowerCase() === limpio.toLowerCase())) return;
    onChange([...valores, limpio]);
    setTexto("");
  };
  const alTeclear = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      agregar(texto);
    }
  };

  return (
    <div>
      <label htmlFor={id} className="mb-1 block sei-label text-slate-500">{etiqueta}</label>
      <p className="mb-2 text-[11px] text-slate-500">{ayuda}</p>
      <div className="flex flex-wrap gap-1.5">
        {valores.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2 py-0.5 text-xs font-medium text-[#9A3412]">
            {v}
            <button type="button" onClick={() => onChange(valores.filter((x) => x !== v))} aria-label={`Quitar ${v}`} className="rounded-full hover:bg-orange-100">
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>
      <div className="mt-2 flex gap-2">
        <input
          id={id}
          list={sugerencias ? `${id}-lista` : undefined}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={alTeclear}
          placeholder="Escribe y pulsa Enter"
          className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-[#F39200] focus:outline-none focus:ring-4 focus:ring-[#F39200]/15"
        />
        {sugerencias && (
          <datalist id={`${id}-lista`}>
            {sugerencias.filter((s) => !valores.includes(s)).map((s) => <option key={s} value={s} />)}
          </datalist>
        )}
        <button type="button" onClick={() => agregar(texto)} className="rounded-lg border border-slate-300 px-2.5 text-slate-600 hover:border-[#F39200]" aria-label={`Agregar a ${etiqueta}`}>
          <Plus className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

export function ConfiguracionModal({ onClose, onGuardado }: { onClose: () => void; onGuardado: () => void }) {
  const [config, setConfig] = useState<ConfiguracionOportunidadesApi | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    api.configuracionOportunidades()
      .then(({ configuracion }) => setConfig(configuracion))
      .catch((e) => setError(e instanceof Error ? e.message : "No se pudo cargar la configuración"));
  }, []);

  useEffect(() => {
    const cerrar = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", cerrar);
    return () => document.removeEventListener("keydown", cerrar);
  }, [onClose]);

  const guardar = async () => {
    if (!config) return;
    setGuardando(true);
    setError(null);
    try {
      await api.guardarConfiguracionOportunidades(config);
      onGuardado();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No se pudo guardar.");
    } finally {
      setGuardando(false);
    }
  };

  const tipos = config ? [...new Set([...TIPOS_SECOP, ...config.tipos])] : TIPOS_SECOP;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="titulo-filtros-secop">
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
        <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 id="titulo-filtros-secop" className="text-base font-bold text-[#1B1B1B]">Filtros de búsqueda en SECOP II</h2>
            <p className="text-xs text-slate-500">Aplican a todos los usuarios, a los avisos y al resumen diario.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded p-1.5 text-slate-500 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {!config && !error && <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</p>}
          {config && (
            <>
              <fieldset>
                <legend className="mb-1 sei-label text-slate-500">Tipos de contrato</legend>
                <p className="mb-2 text-[11px] text-slate-500">Se traen todos los procesos de estos tipos en los departamentos elegidos.</p>
                <div className="flex flex-wrap gap-2">
                  {tipos.map((t) => (
                    <label key={t} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs">
                      <input
                        type="checkbox"
                        className="accent-[#F39200]"
                        checked={config.tipos.includes(t)}
                        onChange={(e) =>
                          setConfig({ ...config, tipos: e.target.checked ? [...config.tipos, t] : config.tipos.filter((x) => x !== t) })
                        }
                      />
                      {t}
                    </label>
                  ))}
                </div>
              </fieldset>

              <EditorEtiquetas
                id="cfg-departamentos"
                etiqueta="Departamentos principales"
                ayuda="Escribe el nombre como aparece en SECOP (con tildes), por ejemplo Nariño."
                valores={config.departamentos}
                sugerencias={DEPARTAMENTOS}
                onChange={(departamentos) => setConfig({ ...config, departamentos })}
              />

              <EditorEtiquetas
                id="cfg-palabras"
                etiqueta="Palabras clave de ingeniería civil"
                ayuda="Suman procesos de otros tipos de contrato en tus departamentos y, si lo activas abajo, de otros departamentos."
                valores={config.palabrasClave}
                onChange={(palabrasClave) => setConfig({ ...config, palabrasClave })}
              />

              <label className="flex items-start gap-2 rounded-lg border border-slate-200 p-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 accent-[#F39200]"
                  checked={config.incluirOtrosDepartamentos}
                  onChange={(e) => setConfig({ ...config, incluirOtrosDepartamentos: e.target.checked })}
                />
                <span>
                  <span className="font-semibold text-slate-800">Incluir otros departamentos</span>
                  <span className="block text-xs text-slate-500">Solo cuando el objeto del proceso menciona alguna palabra clave.</span>
                </span>
              </label>

              <EditorEtiquetas
                id="cfg-excluir"
                etiqueta="Excluir procesos que mencionen"
                ayuda="Descarta procesos cuyo objeto o descripción contenga estas palabras."
                valores={config.excluir}
                onChange={(excluir) => setConfig({ ...config, excluir })}
              />
            </>
          )}
          {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        </div>

        <footer className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700">Cancelar</button>
          <button type="button" onClick={() => void guardar()} disabled={!config || guardando} className="inline-flex items-center gap-2 rounded-lg bg-[#C2410C] px-4 py-2 text-sm font-semibold text-white hover:bg-[#9A3412] disabled:opacity-60">
            {guardando && <Loader2 className="h-4 w-4 animate-spin" />} Guardar filtros
          </button>
        </footer>
      </div>
    </div>
  );
}
