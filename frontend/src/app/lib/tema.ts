import { useCallback, useEffect, useState } from "react";

export type Tema = "claro" | "oscuro";

const CLAVE_TEMA = "sei-tema";

function leerTema(): Tema {
  return window.localStorage.getItem(CLAVE_TEMA) === "oscuro" ? "oscuro" : "claro";
}

export function aplicarTema(tema: Tema) {
  document.documentElement.classList.toggle("dark", tema === "oscuro");
}

export function aplicarTemaGuardado() {
  aplicarTema(leerTema());
}

export function useTema() {
  const [tema, setTema] = useState<Tema>(leerTema);

  useEffect(() => {
    window.localStorage.setItem(CLAVE_TEMA, tema);
    aplicarTema(tema);
  }, [tema]);

  const alternar = useCallback(
    () => setTema((actual) => (actual === "claro" ? "oscuro" : "claro")),
    [],
  );

  return { tema, setTema, alternar };
}
