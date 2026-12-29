import { useCallback, useEffect, useRef, useState } from "react";
import { puede } from "../lib/permisos";
import { Bell, CalendarClock, CheckCircle2, ChevronRight, Radar } from "lucide-react";
import { api, type AvisosOportunidadesApi } from "../api/client";
import { useAuth } from "../auth/AuthProvider";
import type { AlcanceNotificaciones, NotificacionTarea, PrioridadTablero } from "../types";

const COLOR_PRIORIDAD: Record<PrioridadTablero, string> = {
  Alta: "border-l-red-500",
  Media: "border-l-amber-500",
  Baja: "border-l-sky-500",
};

function textoVencimiento(dias: number) {
  if (dias < 0) {
    const n = Math.abs(dias);
    return `Vencida hace ${n} ${n === 1 ? "día" : "días"}`;
  }
  if (dias === 0) return "Vence hoy";
  if (dias === 1) return "Vence mañana";
  return `Vence en ${dias} días`;
}

export function NotificationsMenu({ onNavigate }: { onNavigate: (v: string) => void }) {
  const [abierto, setAbierto] = useState(false);
  const [items, setItems] = useState<NotificacionTarea[]>([]);
  const [alcance, setAlcance] = useState<AlcanceNotificaciones>("mias");
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [secop, setSecop] = useState<AvisosOportunidadesApi | null>(null);
  // Los avisos de SECOP son solo para administradores.
  const { usuario } = useAuth();
  const esAdmin = puede(usuario?.rol, "secop");
  const ref = useRef<HTMLDivElement>(null);

  const cargar = useCallback(async () => {
    // Los avisos de SECOP no deben impedir que se vean las tareas.
    if (esAdmin) api.avisosOportunidades().then(setSecop).catch(() => setSecop(null));
    try {
      const respuesta = await api.notificaciones();
      setItems(respuesta.notificaciones);
      setAlcance(respuesta.alcance);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar las notificaciones");
    } finally {
      setCargando(false);
    }
  }, [esAdmin]);

  useEffect(() => {
    void cargar();
    const intervalo = window.setInterval(() => void cargar(), 120_000);
    return () => window.clearInterval(intervalo);
  }, [cargar]);

  useEffect(() => {
    if (abierto) void cargar();
  }, [abierto, cargar]);

  useEffect(() => {
    if (!abierto) return;
    const cerrarFuera = (evento: MouseEvent) => {
      if (ref.current && !ref.current.contains(evento.target as Node)) setAbierto(false);
    };
    const cerrarEscape = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") setAbierto(false);
    };
    document.addEventListener("mousedown", cerrarFuera);
    document.addEventListener("keydown", cerrarEscape);
    return () => {
      document.removeEventListener("mousedown", cerrarFuera);
      document.removeEventListener("keydown", cerrarEscape);
    };
  }, [abierto]);

  const total = items.length;
  const totalSecop = secop?.total ?? 0;
  const totalCampana = total + totalSecop;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setAbierto((valor) => !valor)}
        aria-haspopup="menu"
        aria-expanded={abierto}
        aria-label={`Notificaciones${total ? `: ${total} tareas próximas a vencer` : ""}${
          totalSecop ? `, ${totalSecop} procesos nuevos en SECOP` : ""
        }`}
        className="relative rounded-md p-2 transition-colors hover:bg-slate-100"
      >
        <Bell className="h-4 w-4 text-slate-400" />
        {totalCampana > 0 && (
          <span className="sei-figure absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center bg-[#F39200] px-1 text-[9px] font-semibold text-[#1B1B1B]">
            {totalCampana > 9 ? "9+" : totalCampana}
          </span>
        )}
      </button>

      {abierto && (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-2 w-[min(20rem,calc(100vw-2rem))] overflow-hidden rounded-md border border-slate-200 bg-white shadow-lg"
        >
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <div>
              <p className="sei-label text-[#1B1B1B]">Notificaciones</p>
              <p className="mt-1 text-[11px] leading-snug text-slate-500">
                {total > 0
                  ? `${total} ${
                      total === 1
                        ? alcance === "todas"
                          ? "tarea del equipo"
                          : "tarea tuya"
                        : alcance === "todas"
                          ? "tareas del equipo"
                          : "tareas tuyas"
                    } próxima${total === 1 ? "" : "s"} a vencer`
                  : alcance === "todas"
                    ? "Tareas del equipo con fecha límite en los próximos 7 días"
                    : "Tus tareas asignadas con fecha límite en los próximos 7 días"}
              </p>
            </div>
            <Bell className="h-4 w-4 text-gray-300" />
          </div>

          <div className="max-h-80 overflow-y-auto">
            {totalSecop > 0 && secop && (
              <div className="border-b border-slate-200 bg-orange-50/40">
                <p className="px-4 pt-2.5 sei-label text-[#9A3412]">
                  {totalSecop === 1 ? "1 proceso nuevo en SECOP" : `${totalSecop} procesos nuevos en SECOP`}
                </p>
                {secop.oportunidades.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAbierto(false);
                      setSecop({ total: 0, oportunidades: [] });
                      onNavigate("oportunidades");
                    }}
                    className="flex w-full items-start gap-3 px-4 py-2.5 text-left transition-colors hover:bg-orange-50"
                  >
                    <Radar className="mt-0.5 h-4 w-4 flex-shrink-0 text-[#F39200]" />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 block text-xs font-semibold text-gray-800">{o.objeto}</span>
                      <span className="mt-0.5 block truncate text-[11px] text-gray-500">
                        {o.tipoContrato} · {o.entidad}{o.ciudad ? ` · ${o.ciudad}` : ""}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}
            {cargando ? (
              <p className="px-4 py-6 text-center text-xs text-gray-400">Cargando notificaciones…</p>
            ) : error ? (
              <p className="px-4 py-6 text-center text-xs text-red-500">{error}</p>
            ) : total === 0 ? (
              <div className="flex flex-col items-center gap-2 px-6 py-8 text-center">
                <CheckCircle2 className="h-8 w-8 text-green-400" />
                <p className="text-xs font-semibold text-gray-600">Sin tareas próximas a vencer</p>
                <p className="text-[11px] text-gray-400">
                  Cuando una tarea se acerque a su fecha límite aparecerá aquí.
                </p>
              </div>
            ) : (
              items.map((item) => {
                const dias = Number(item.diasRestantes);
                const vencida = dias < 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAbierto(false);
                      onNavigate("tableros");
                    }}
                    className={`flex w-full items-start gap-3 border-l-2 px-4 py-3 text-left transition-colors hover:bg-slate-50 ${
                      COLOR_PRIORIDAD[item.prioridad]
                    }`}
                  >
                    <CalendarClock
                      className={`mt-0.5 h-4 w-4 flex-shrink-0 ${
                        vencida ? "text-red-500" : dias <= 1 ? "text-amber-500" : "text-gray-400"
                      }`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold text-gray-800">
                        {item.titulo}
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] text-gray-400">
                        {alcance === "todas"
                          ? `${item.responsable} · ${item.tablero}`
                          : item.tablero}
                      </span>
                      <span
                        className={`mt-0.5 block text-[11px] font-semibold ${
                          vencida ? "text-red-600" : dias <= 1 ? "text-amber-600" : "text-gray-500"
                        }`}
                      >
                        {textoVencimiento(dias)}
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setAbierto(false);
              onNavigate("tableros");
            }}
            className="sei-label flex w-full items-center justify-center gap-1 border-t border-slate-200 px-4 py-2.5 text-[#9A3412] transition-colors hover:bg-[#F39200]/10"
          >
            Ir a Tareas generales
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
