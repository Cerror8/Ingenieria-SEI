import { useEffect, useState } from "react";

const DURACION_MS = 650;

// Anima cifras enteras (con sufijo opcional, p. ej. "45%") desde 0 al valor real.
export function useValorAnimado(valor: string | number): string {
  const texto = String(valor);
  const [mostrado, setMostrado] = useState(texto);

  useEffect(() => {
    const coincide = /^(\d+)(\D*)$/.exec(texto);
    const reducido = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (!coincide || reducido) {
      setMostrado(texto);
      return;
    }

    const destino = Number(coincide[1]);
    const sufijo = coincide[2] ?? "";
    const inicio = performance.now();
    let frame = 0;

    const paso = (ahora: number) => {
      const avance = Math.min((ahora - inicio) / DURACION_MS, 1);
      const suavizado = 1 - Math.pow(1 - avance, 3);
      setMostrado(`${Math.round(destino * suavizado)}${sufijo}`);
      if (avance < 1) frame = requestAnimationFrame(paso);
    };

    frame = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(frame);
  }, [texto]);

  return mostrado;
}