import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Bot, Loader2, Send, Sparkles, Trash2, X } from "lucide-react";
import { api, ApiError, type EstadoIAApi, type MensajeIAApi } from "../api/client";

const SUGERENCIAS_PROYECTO = [
  "Resume el estado del proyecto y sus riesgos principales.",
  "¿Qué actividades del EDT están vencidas y quién las tiene?",
  "Compara el avance físico con la ejecución presupuestal.",
];
const SUGERENCIAS_GENERALES = [
  "¿Qué proyectos tienen menos días restantes?",
  "¿Cuáles proyectos tienen la ejecución presupuestal más alta que el avance físico?",
  "Haz un resumen ejecutivo de todos los proyectos en ejecución.",
  "¿Qué procesos abiertos de SECOP nos conviene ofertar y por qué?",
];

/** Texto con **negrillas** y viñetas simples, sin interpretar HTML. */
function TextoIA({ texto }: { texto: string }) {
  return (
    <div className="space-y-1.5">
      {texto.split(/\n{2,}/).map((parrafo, i) => (
        <p key={i} className="whitespace-pre-wrap">
          {parrafo.split(/(\*\*[^*]+\*\*)/g).map((parte, j) =>
            parte.startsWith("**") && parte.endsWith("**")
              ? <strong key={j}>{parte.slice(2, -2)}</strong>
              : <span key={j}>{parte.replace(/^#{1,4}\s*/gm, "")}</span>,
          )}
        </p>
      ))}
    </div>
  );
}

export function AsistenteIA({ proyectoId }: { proyectoId: string | null }) {
  const [abierto, setAbierto] = useState(false);
  const [estado, setEstado] = useState<EstadoIAApi | null>(null);
  const [usarProyecto, setUsarProyecto] = useState(true);
  const [mensajes, setMensajes] = useState<MensajeIAApi[]>([]);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const finRef = useRef<HTMLDivElement>(null);

  const contexto = usarProyecto && proyectoId ? proyectoId : null;

  // El estado se consulta al cargar: si el usuario no tiene acceso a la IA, el botón no se muestra.
  useEffect(() => {
    api.iaEstado().then(setEstado).catch(() => setEstado({ configurada: false, permitida: false, proveedor: "Claude", modelo: "" }));
  }, []);

  // Cambiar de proyecto empieza una conversación nueva con el contexto correcto.
  useEffect(() => {
    setMensajes([]);
    setError(null);
  }, [contexto]);

  useEffect(() => {
    finRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [mensajes, enviando]);

  const enviar = async (pregunta: string) => {
    const limpio = pregunta.trim();
    if (!limpio || enviando) return;
    const historial: MensajeIAApi[] = [...mensajes, { role: "user" as const, content: limpio }].slice(-12);
    setMensajes(historial);
    setTexto("");
    setError(null);
    setEnviando(true);
    try {
      const { respuesta } = await api.iaChat(historial, contexto);
      setMensajes((m) => [...m, { role: "assistant", content: respuesta }]);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No se pudo consultar la IA.");
    } finally {
      setEnviando(false);
    }
  };

  const alEnviar = (evento: FormEvent) => {
    evento.preventDefault();
    void enviar(texto);
  };

  const alTeclear = (evento: KeyboardEvent<HTMLTextAreaElement>) => {
    if (evento.key === "Enter" && !evento.shiftKey) {
      evento.preventDefault();
      void enviar(texto);
    }
  };

  // Por ahora la IA es solo para administradores (lo decide el servidor).
  if (!estado || estado.permitida === false) return null;
  const nombreIA = estado.proveedor === "Claude" ? "Claude" : "Asistente IA";

  if (!abierto) {
    return (
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full bg-[#1B1B1B] px-4 py-3 text-sm font-semibold text-white shadow-lg ring-2 ring-[#F39200]/60 transition-transform hover:scale-105"
        title={`Abrir ${nombreIA}`}
      >
        <Sparkles className="h-4 w-4 text-[#F39200]" />
        {nombreIA}
      </button>
    );
  }

  const sugerencias = contexto ? SUGERENCIAS_PROYECTO : SUGERENCIAS_GENERALES;

  return (
    <section
      aria-label="Asistente de IA"
      className="fixed bottom-4 right-4 z-40 flex h-[min(640px,calc(100dvh-2rem))] w-[min(420px,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
    >
      <header className="flex items-start justify-between gap-2 bg-[#1B1B1B] px-4 py-3 text-white">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sm font-bold"><Bot className="h-4 w-4 text-[#F39200]" /> {nombreIA}</p>
          <p className="truncate text-[11px] text-white/60">
            {estado.modelo ? `${estado.proveedor} · ${estado.modelo.split("/").pop()}` : estado.proveedor}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {mensajes.length > 0 && (
            <button type="button" onClick={() => { setMensajes([]); setError(null); }} title="Nueva conversación" aria-label="Nueva conversación" className="rounded p-1.5 text-white/70 hover:bg-white/10 hover:text-white">
              <Trash2 className="h-4 w-4" />
            </button>
          )}
          <button type="button" onClick={() => setAbierto(false)} title="Cerrar asistente" aria-label="Cerrar asistente" className="rounded p-1.5 text-white/70 hover:bg-white/10 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs text-slate-600">
        <span className="truncate">
          Contexto: <strong>{contexto ? `proyecto ${contexto}` : "todos los proyectos"}</strong>
        </span>
        {proyectoId && (
          <label className="flex flex-shrink-0 items-center gap-1.5">
            <input type="checkbox" checked={usarProyecto} onChange={(e) => setUsarProyecto(e.target.checked)} className="accent-[#F39200]" />
            Solo este proyecto
          </label>
        )}
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm">
        {estado && !estado.configurada && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            La IA no está configurada en el servidor. Define la variable <code>ANTHROPIC_API_KEY</code> (Claude) en Vercel.
          </p>
        )}
        {mensajes.length === 0 && (
          <div className="space-y-2">
            <p className="text-xs text-slate-500">
              Pregunta sobre los datos registrados. La IA solo usa la información de la plataforma; revisa siempre las cifras antes de usarlas en un documento oficial.
            </p>
            {sugerencias.map((s) => (
              <button key={s} type="button" disabled={enviando || estado?.configurada === false} onClick={() => void enviar(s)} className="block w-full rounded-lg border border-slate-200 px-3 py-2 text-left text-xs text-slate-700 transition-colors hover:border-[#F39200] hover:bg-orange-50 disabled:opacity-50">
                {s}
              </button>
            ))}
          </div>
        )}
        {mensajes.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
            <div className={m.role === "user"
              ? "max-w-[85%] rounded-lg rounded-br-sm bg-[#F39200] px-3 py-2 text-[#1B1B1B]"
              : "max-w-[92%] rounded-lg rounded-bl-sm bg-slate-100 px-3 py-2 text-slate-800"}>
              {m.role === "user" ? <p className="whitespace-pre-wrap">{m.content}</p> : <TextoIA texto={m.content} />}
            </div>
          </div>
        ))}
        {enviando && (
          <p className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Analizando datos…</p>
        )}
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
        <div ref={finRef} />
      </div>

      <form onSubmit={alEnviar} className="flex items-end gap-2 border-t border-slate-100 p-3">
        <label htmlFor="asistente-pregunta" className="sr-only">Pregunta para la IA</label>
        <textarea
          id="asistente-pregunta"
          rows={2}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={alTeclear}
          maxLength={4000}
          disabled={estado?.configurada === false}
          placeholder="Escribe tu pregunta… (Enter para enviar)"
          className="min-h-[44px] flex-1 resize-none rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#F39200] focus:outline-none focus:ring-4 focus:ring-[#F39200]/15 disabled:bg-slate-50"
        />
        <button type="submit" disabled={enviando || !texto.trim() || estado?.configurada === false} title="Enviar" aria-label="Enviar pregunta" className="rounded-lg bg-[#C2410C] p-2.5 text-white hover:bg-[#9A3412] disabled:opacity-50">
          <Send className="h-4 w-4" />
        </button>
      </form>
    </section>
  );
}
