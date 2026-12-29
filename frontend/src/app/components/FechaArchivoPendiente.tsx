import { useState } from "react";

/** Antes de subir un archivo se pide la fecha del documento (obligatoria). */
export function FechaArchivoPendiente({
  archivo,
  subiendo = false,
  onCancelar,
  onSubir,
}: {
  archivo: File;
  subiendo?: boolean;
  onCancelar: () => void;
  onSubir: (fechaDocumento: string) => void;
}) {
  const [fecha, setFecha] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (fecha) onSubir(fecha);
      }}
      className="mt-2 flex flex-wrap items-end gap-2 rounded-lg border border-orange-200 bg-orange-50/60 p-2.5 text-xs"
    >
      <p className="w-full truncate text-slate-600">
        Archivo: <strong>{archivo.name}</strong>
      </p>
      <label className="flex flex-col gap-1 font-semibold text-slate-700">
        <span>
          Fecha del documento <span className="text-red-500">*</span>
        </span>
        <input
          type="date"
          required
          value={fecha}
          onChange={(e) => setFecha(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
        />
      </label>
      <div className="ml-auto flex gap-2">
        <button type="button" onClick={onCancelar} className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-600">
          Cancelar
        </button>
        <button type="submit" disabled={subiendo || !fecha} className="rounded-md bg-[#C2410C] px-3 py-1.5 font-semibold text-white disabled:opacity-60">
          {subiendo ? "Subiendo…" : "Subir"}
        </button>
      </div>
    </form>
  );
}
