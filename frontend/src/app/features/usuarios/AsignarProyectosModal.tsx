import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { api, type ProyectoApi } from "../../api/client";
import type { UsuarioAdmin } from "../../types";

type Acceso = "lectura" | "edicion";

/** Elige los proyectos que ve una cuenta externa. */
export function AsignarProyectosModal({
  usuario,
  onCerrar,
  onGuardado,
}: {
  usuario: UsuarioAdmin;
  onCerrar: () => void;
  onGuardado: (mensaje: string) => void;
}) {
  const [proyectos, setProyectos] = useState<ProyectoApi[]>([]);
  const [elegidos, setElegidos] = useState<Record<string, Acceso>>({});
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vigente = true;
    Promise.all([api.proyectos(), api.proyectosDeUsuario(usuario.id)])
      .then(([todos, asignados]) => {
        if (!vigente) return;
        setProyectos(todos.proyectos);
        setElegidos(Object.fromEntries(asignados.proyectos.map((p) => [p.proyectoId, p.acceso])));
      })
      .catch((e) => vigente && setError(e instanceof Error ? e.message : "No se pudo cargar."))
      .finally(() => vigente && setCargando(false));
    return () => {
      vigente = false;
    };
  }, [usuario.id]);

  const alternar = (id: string) =>
    setElegidos((prev) => {
      const siguiente = { ...prev };
      if (siguiente[id]) delete siguiente[id];
      else siguiente[id] = "lectura";
      return siguiente;
    });

  async function guardar() {
    setGuardando(true);
    setError(null);
    try {
      const lista = Object.entries(elegidos).map(([proyectoId, acceso]) => ({ proyectoId, acceso }));
      await api.asignarProyectos(usuario.id, lista);
      onGuardado(`Proyectos de ${usuario.nombre} actualizados (${lista.length}).`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <p className="text-sm font-bold text-slate-800">Proyectos de {usuario.nombre}</p>
            <p className="text-xs text-slate-500">La cuenta externa solo verá los proyectos marcados. Con «Puede subir documentos» también carga archivos.</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="rounded p-1 text-slate-400 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-[50vh] space-y-1 overflow-y-auto px-5 py-3">
          {cargando && <p className="text-xs text-slate-500">Cargando proyectos…</p>}
          {!cargando && proyectos.length === 0 && <p className="text-xs text-slate-500">No hay proyectos.</p>}
          {proyectos.map((p) => (
            <label key={p.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 hover:bg-slate-50">
              <input type="checkbox" checked={Boolean(elegidos[p.id])} onChange={() => alternar(p.id)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-slate-700">{p.nombre}</span>
                <span className="block text-[11px] text-slate-400">{p.id}</span>
              </span>
              {elegidos[p.id] && (
                <select
                  value={elegidos[p.id]}
                  onChange={(e) => {
                    const acceso = e.target.value as Acceso;
                    setElegidos((prev) => ({ ...prev, [p.id]: acceso }));
                  }}
                  aria-label={`Acceso a ${p.nombre}`}
                  className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600"
                >
                  <option value="lectura">Solo consulta</option>
                  <option value="edicion">Puede subir documentos</option>
                </select>
              )}
            </label>
          ))}
        </div>
        {error && <p className="px-5 pb-2 text-xs text-red-600">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
          <button type="button" onClick={onCerrar} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">
            Cancelar
          </button>
          <button
            type="button"
            disabled={guardando || cargando}
            onClick={() => void guardar()}
            className="rounded-lg bg-[#F39200] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#d98200] disabled:opacity-60"
          >
            {guardando ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </div>
    </div>
  );
}
