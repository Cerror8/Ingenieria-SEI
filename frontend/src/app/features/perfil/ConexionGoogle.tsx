import { useCallback, useEffect, useState } from "react";
import { CalendarDays, ExternalLink, Link2, Mail, Plus, RefreshCw, Unlink } from "lucide-react";
import { api, type CorreoGoogleApi, type EstadoGoogleApi, type EventoGoogleApi } from "../../api/client";

const fmt = (v: string, todoElDia: boolean) => {
  const d = new Date(todoElDia ? `${v.slice(0, 10)}T12:00:00` : v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleString("es-CO", todoElDia ? { dateStyle: "medium" } : { dateStyle: "medium", timeStyle: "short" });
};

/** Conexión personal con Google Calendar y Gmail (desde Mi perfil). */
export function ConexionGoogle({ onShowToast }: { onShowToast: (msg: string) => void }) {
  const [estado, setEstado] = useState<EstadoGoogleApi | null>(null);
  const [eventos, setEventos] = useState<EventoGoogleApi[] | null>(null);
  const [correos, setCorreos] = useState<CorreoGoogleApi[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [nuevo, setNuevo] = useState({ titulo: "", fecha: "", horaInicio: "08:00", horaFin: "09:00", lugar: "" });
  const [formAbierto, setFormAbierto] = useState(false);

  const cargarDatos = useCallback(async (e: EstadoGoogleApi) => {
    if (!e.conectado) return;
    const hoy = new Date();
    const fin = new Date(hoy.getTime() + 14 * 86400000);
    const [ev, co] = await Promise.allSettled([
      e.calendario ? api.googleEventos(hoy.toISOString(), fin.toISOString()) : Promise.resolve({ eventos: [] }),
      e.gmail ? api.googleCorreos() : Promise.resolve({ correos: [] }),
    ]);
    setEventos(ev.status === "fulfilled" ? ev.value.eventos : []);
    setCorreos(co.status === "fulfilled" ? co.value.correos : []);
    const fallo = [ev, co].find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
    setError(fallo ? (fallo.reason instanceof Error ? fallo.reason.message : "No se pudo leer Google.") : null);
  }, []);

  const cargar = useCallback(async () => {
    try {
      const e = await api.googleEstado();
      setEstado(e);
      await cargarDatos(e);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo consultar la conexión con Google.");
    }
  }, [cargarDatos]);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const r = p.get("google");
    if (r) {
      const msg: Record<string, string> = {
        conectado: "Tu cuenta de Google quedó conectada.",
        cancelado: "Cancelaste la conexión con Google.",
        estado: "La conexión expiró; inténtalo de nuevo.",
        error: "Google no completó la conexión. Inténtalo de nuevo.",
      };
      onShowToast(msg[r] ?? "Conexión con Google actualizada.");
      p.delete("google");
      const q = p.toString();
      window.history.replaceState(null, "", `${window.location.pathname}${q ? `?${q}` : ""}`);
    }
    void cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const conectar = async () => {
    setOcupado(true);
    try {
      const { url } = await api.googleConectar();
      window.location.href = url;
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo iniciar la conexión.");
      setOcupado(false);
    }
  };

  const desconectar = async () => {
    if (!window.confirm("¿Desconectar tu cuenta de Google de la plataforma?")) return;
    setOcupado(true);
    try {
      await api.googleDesconectar();
      setEventos(null);
      setCorreos(null);
      onShowToast("Cuenta de Google desconectada.");
      await cargar();
    } finally {
      setOcupado(false);
    }
  };

  const crearEvento = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!nuevo.titulo.trim() || !nuevo.fecha) return;
    setOcupado(true);
    try {
      await api.googleCrearEvento({
        titulo: nuevo.titulo.trim(),
        lugar: nuevo.lugar.trim() || undefined,
        inicio: `${nuevo.fecha}T${nuevo.horaInicio}:00-05:00`,
        fin: `${nuevo.fecha}T${nuevo.horaFin}:00-05:00`,
      });
      onShowToast("Evento creado en tu Google Calendar.");
      setNuevo({ titulo: "", fecha: "", horaInicio: "08:00", horaFin: "09:00", lugar: "" });
      setFormAbierto(false);
      if (estado) await cargarDatos(estado);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo crear el evento.");
    } finally {
      setOcupado(false);
    }
  };

  const campo = "rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700";

  return (
    <section className="rounded-lg border border-slate-200/80 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <Link2 className="h-4 w-4 text-[#C2410C]" /> Conexión con Google
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Conecta tu Google Calendar y tu Gmail para ver tu agenda y tus correos recientes aquí. Es opcional y solo afecta tu cuenta.
          </p>
        </div>
        {estado?.conectado ? (
          <div className="flex gap-2">
            <button type="button" onClick={() => estado && void cargarDatos(estado)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">
              <RefreshCw className="h-3.5 w-3.5" /> Actualizar
            </button>
            <button type="button" disabled={ocupado} onClick={() => void desconectar()} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-60">
              <Unlink className="h-3.5 w-3.5" /> Desconectar
            </button>
          </div>
        ) : (
          <button type="button" disabled={ocupado || !estado?.configurada} onClick={() => void conectar()} className="inline-flex items-center gap-1.5 rounded-lg bg-[#C2410C] px-3 py-2 text-xs font-semibold text-white disabled:opacity-60">
            <Link2 className="h-3.5 w-3.5" /> Conectar mi Google
          </button>
        )}
      </div>

      {estado && !estado.configurada && (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Un administrador aún debe configurar las credenciales de Google Cloud en el servidor.
        </p>
      )}
      {estado?.conectado && (
        <p className="mt-3 text-xs text-slate-500">
          Conectado como <strong className="text-slate-700">{estado.email || "tu cuenta de Google"}</strong>
          {estado.actualizadoEn && <> · desde {new Date(estado.actualizadoEn).toLocaleDateString("es-CO")}</>}
        </p>
      )}
      {error && <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}

      {estado?.conectado && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600">
                <CalendarDays className="h-3.5 w-3.5" /> Próximos 14 días
              </h3>
              {estado.calendario && (
                <button type="button" onClick={() => setFormAbierto((v) => !v)} className="inline-flex items-center gap-1 text-xs font-semibold text-[#C2410C]">
                  <Plus className="h-3.5 w-3.5" /> Nuevo evento
                </button>
              )}
            </div>
            {formAbierto && (
              <form onSubmit={(e) => void crearEvento(e)} className="mb-3 grid gap-2 rounded-lg border border-orange-200 bg-orange-50/60 p-3 sm:grid-cols-2">
                <input required value={nuevo.titulo} onChange={(e) => setNuevo({ ...nuevo, titulo: e.target.value })} placeholder="Ej. Visita de obra con interventoría" className={`${campo} sm:col-span-2`} />
                <input required type="date" value={nuevo.fecha} onChange={(e) => setNuevo({ ...nuevo, fecha: e.target.value })} className={campo} />
                <input value={nuevo.lugar} onChange={(e) => setNuevo({ ...nuevo, lugar: e.target.value })} placeholder="Lugar (opcional)" className={campo} />
                <label className="flex items-center gap-2 text-xs text-slate-600">De <input type="time" value={nuevo.horaInicio} onChange={(e) => setNuevo({ ...nuevo, horaInicio: e.target.value })} className={campo} /></label>
                <label className="flex items-center gap-2 text-xs text-slate-600">a <input type="time" value={nuevo.horaFin} onChange={(e) => setNuevo({ ...nuevo, horaFin: e.target.value })} className={campo} /></label>
                <button type="submit" disabled={ocupado} className="rounded-md bg-[#C2410C] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60 sm:col-span-2">Crear en Google Calendar</button>
              </form>
            )}
            {!estado.calendario ? (
              <p className="text-xs text-slate-400">No diste permiso de calendario.</p>
            ) : eventos === null ? (
              <p className="text-xs text-slate-400">Cargando…</p>
            ) : eventos.length === 0 ? (
              <p className="text-xs text-slate-400">Sin eventos en los próximos días.</p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {eventos.slice(0, 8).map((e) => (
                  <li key={e.id} className="flex items-start justify-between gap-2 px-3 py-2 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-700">{e.titulo}</p>
                      <p className="text-slate-500">{fmt(e.inicio, e.todoElDia)}{e.lugar ? ` · ${e.lugar}` : ""}</p>
                    </div>
                    {e.enlace && <a href={e.enlace} target="_blank" rel="noreferrer" className="shrink-0 text-slate-400 hover:text-slate-600" aria-label="Abrir en Google Calendar"><ExternalLink className="h-3.5 w-3.5" /></a>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600">
              <Mail className="h-3.5 w-3.5" /> Correos recientes
            </h3>
            {!estado.gmail ? (
              <p className="text-xs text-slate-400">No diste permiso de Gmail.</p>
            ) : correos === null ? (
              <p className="text-xs text-slate-400">Cargando…</p>
            ) : correos.length === 0 ? (
              <p className="text-xs text-slate-400">No hay correos.</p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {correos.slice(0, 8).map((c) => (
                  <li key={c.id} className="px-3 py-2 text-xs">
                    <a href={c.enlace} target="_blank" rel="noreferrer" className="block hover:underline">
                      <p className="truncate font-semibold text-slate-700">{c.asunto}</p>
                      <p className="truncate text-slate-500">{c.de.replace(/<.*>/, "").trim() || c.de}</p>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
