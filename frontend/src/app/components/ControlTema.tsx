import { Check, Moon, Sun } from "lucide-react";
import type { Tema } from "../lib/tema";

const OPCIONES: { valor: Tema; etiqueta: string; descripcion: string }[] = [
  { valor: "claro", etiqueta: "Claro", descripcion: "Fondo claro y tarjetas blancas." },
  { valor: "oscuro", etiqueta: "Oscuro", descripcion: "Grafito profundo con acento naranja." },
];

/** Interruptor compacto para la barra superior. */
export function BotonTema({ tema, onAlternar }: { tema: Tema; onAlternar: () => void }) {
  const oscuro = tema === "oscuro";
  return (
    <button
      type="button"
      onClick={onAlternar}
      aria-label={oscuro ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
      title={oscuro ? "Tema claro" : "Tema oscuro"}
      aria-pressed={oscuro}
      className="rounded-lg p-2 text-gray-500 transition-colors hover:bg-gray-100 hover:text-[#9A3412]"
    >
      {oscuro ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
    </button>
  );
}

/** Selector de tema con vistas previas, para la página de perfil. */
export function SelectorTema({ tema, onCambiar }: { tema: Tema; onCambiar: (tema: Tema) => void }) {
  return (
    <div role="radiogroup" aria-label="Tema de la interfaz" className="grid grid-cols-2 gap-3">
      {OPCIONES.map((opcion) => {
        const activo = tema === opcion.valor;
        return (
          <button
            key={opcion.valor}
            type="button"
            role="radio"
            aria-checked={activo}
            onClick={() => onCambiar(opcion.valor)}
            className={`rounded-lg border p-3 text-left transition-colors ${
              activo
                ? "border-[#F39200] bg-[#F39200]/5 ring-1 ring-[#F39200]/30"
                : "border-slate-200 bg-white hover:border-slate-300"
            }`}
          >
            <Miniatura oscuro={opcion.valor === "oscuro"} />
            <span className="mt-2.5 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-gray-800">{opcion.etiqueta}</span>
              <span
                className={`flex h-4 w-4 items-center justify-center rounded-full border ${
                  activo
                    ? "border-[#F39200] bg-[#F39200] text-[#1B1B1B]"
                    : "border-gray-300 text-transparent"
                }`}
              >
                <Check className="h-2.5 w-2.5" strokeWidth={3} />
              </span>
            </span>
            <span className="mt-0.5 block text-[11px] text-gray-500">{opcion.descripcion}</span>
          </button>
        );
      })}
    </div>
  );
}

function Miniatura({ oscuro }: { oscuro: boolean }) {
  const marco = oscuro ? "border-white/10 bg-[#151618]" : "border-[#E2E8F0] bg-[#F8FAFC]";
  const barra = oscuro ? "border-white/10 bg-[#1E2023]" : "border-[#E2E8F0] bg-[#FFFFFF]";
  const tarjeta = oscuro ? "border-white/10 bg-[#1E2023]" : "border-[#E2E8F0] bg-[#FFFFFF]";
  const linea = oscuro ? "bg-white/25" : "bg-[#CBD5E1]";
  const lineaSuave = oscuro ? "bg-white/15" : "bg-[#E2E8F0]";

  return (
    <span aria-hidden="true" className={`block overflow-hidden rounded-md border ${marco}`}>
      <span className={`flex items-center gap-1.5 border-b px-2 py-1.5 ${barra}`}>
        <span className="h-1.5 w-1.5 bg-[#F39200]" />
        <span className={`h-1 w-10 rounded-full ${linea}`} />
        <span className={`ml-auto h-1 w-4 rounded-full ${lineaSuave}`} />
      </span>
      <span className="flex gap-1.5 p-2">
        <span className={`h-8 w-5 rounded-sm ${oscuro ? "bg-[#0F1012]" : "bg-[#1B1B1B]"}`} />
        <span className="block flex-1 space-y-1">
          <span className={`block h-1.5 w-3/4 rounded-full ${linea}`} />
          <span className={`block h-1.5 w-1/2 rounded-full ${lineaSuave}`} />
          <span className="flex gap-1 pt-0.5">
            <span className={`h-3 flex-1 rounded-sm border ${tarjeta}`} />
            <span className={`h-3 flex-1 rounded-sm border ${tarjeta}`} />
          </span>
        </span>
      </span>
    </span>
  );
}
