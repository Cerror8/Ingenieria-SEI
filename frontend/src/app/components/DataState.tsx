import { AlertTriangle, RefreshCw } from "lucide-react";

export function CargandoModule({ mensaje = "Cargando información…" }: { mensaje?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="min-h-[320px] rounded-lg border border-slate-200/80 bg-white p-5 shadow-sm"
    >
      <span className="sr-only">{mensaje}</span>
      <div className="flex items-center justify-between gap-4">
        <div className="sei-esqueleto h-3 w-40" />
        <div className="sei-esqueleto h-7 w-24" />
      </div>
      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="sei-esqueleto h-20" />
        ))}
      </div>
      <div className="mt-5 space-y-2.5">
        {[0, 1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="sei-esqueleto h-8"
            style={{ animationDelay: `${i * 90}ms` }}
          />
        ))}
      </div>
    </div>
  );
}

export function ErrorModule({
  mensaje,
  onRetry,
}: {
  mensaje: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex min-h-[320px] flex-col items-center justify-center gap-4 rounded-xl border border-red-100 bg-white px-6 text-center shadow-sm">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-50">
        <AlertTriangle className="h-6 w-6 text-red-500" />
      </div>
      <div>
        <p className="text-sm font-bold text-gray-800">No se pudo cargar la información</p>
        <p className="mt-1 max-w-md text-xs text-gray-500">{mensaje}</p>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-2 rounded-lg bg-[#C2410C] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#9A3412]"
        >
          <RefreshCw className="h-4 w-4" />
          Reintentar
        </button>
      )}
    </div>
  );
}
