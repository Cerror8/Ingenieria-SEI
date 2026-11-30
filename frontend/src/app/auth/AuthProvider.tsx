import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { api } from "../api/client";
import type { Usuario } from "../types";

type ContextoAuth = {
  usuario: Usuario | null;
  cargando: boolean;
  iniciarSesion: (email: string, password: string) => Promise<{ requiere2fa: boolean }>;
  verificar2fa: (codigo: string) => Promise<void>;
  cerrarSesion: () => Promise<void>;
  actualizarPerfil: (datos: {
    nombre: string;
    fotoUrl: string | null;
    telefono: string | null;
    whatsappOptIn: boolean;
  }) => Promise<void>;
  cambiarCorreo: (datos: { email: string; password: string }) => Promise<void>;
  cambiarPassword: (datos: { actual: string; nueva: string }) => Promise<void>;
};

const AuthContext = createContext<ContextoAuth | null>(null);

const MINUTOS_INACTIVIDAD = 10;
const MS_INACTIVIDAD = MINUTOS_INACTIVIDAD * 60 * 1000;
export const AVISO_SESION_INACTIVA = "sei_aviso_sesion_inactiva";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    let activo = true;

    api
      .usuarioActual()
      .then(({ usuario: actual }) => {
        if (activo) setUsuario(actual);
      })
      .catch(() => {
        if (activo) setUsuario(null);
      })
      .finally(() => {
        if (activo) setCargando(false);
      });

    return () => {
      activo = false;
    };
  }, []);

  const iniciarSesion = useCallback(async (email: string, password: string) => {
    const resultado = await api.iniciarSesion(email, password);
    if (resultado.usuario) {
      setUsuario(resultado.usuario);
      return { requiere2fa: false };
    }
    return { requiere2fa: true };
  }, []);

  const verificar2fa = useCallback(async (codigo: string) => {
    const { usuario: autenticado } = await api.verificar2fa(codigo);
    setUsuario(autenticado);
  }, []);

  const cerrarSesion = useCallback(async () => {
    await api.cerrarSesion().catch(() => undefined);
    setUsuario(null);
  }, []);

  // Cierra la sesión tras 10 minutos sin interacción real del usuario.
  useEffect(() => {
    if (!usuario) return;

    let temporizador: number | undefined;
    let ultimaActividad = Date.now();
    let cerrando = false;

    const cerrarPorInactividad = () => {
      if (cerrando) return;
      cerrando = true;
      sessionStorage.setItem(AVISO_SESION_INACTIVA, "1");
      void cerrarSesion();
    };

    const programar = () => {
      window.clearTimeout(temporizador);
      const restante = MS_INACTIVIDAD - (Date.now() - ultimaActividad);
      if (restante <= 0) {
        cerrarPorInactividad();
        return;
      }
      temporizador = window.setTimeout(cerrarPorInactividad, restante);
    };

    const registrarActividad = () => {
      ultimaActividad = Date.now();
      programar();
    };

    const alCambiarVisibilidad = () => {
      if (document.visibilityState === "visible") programar();
    };

    const eventos = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    eventos.forEach((evento) =>
      window.addEventListener(evento, registrarActividad, { passive: true }),
    );
    document.addEventListener("visibilitychange", alCambiarVisibilidad);
    programar();

    return () => {
      window.clearTimeout(temporizador);
      eventos.forEach((evento) => window.removeEventListener(evento, registrarActividad));
      document.removeEventListener("visibilitychange", alCambiarVisibilidad);
    };
  }, [usuario, cerrarSesion]);

  const actualizarPerfil = useCallback(
    async (datos: {
      nombre: string;
      fotoUrl: string | null;
      telefono: string | null;
      whatsappOptIn: boolean;
    }) => {
      const { usuario: actualizado } = await api.actualizarPerfil(datos);
      setUsuario(actualizado);
    },
    [],
  );

  const cambiarCorreo = useCallback(async (datos: { email: string; password: string }) => {
    const { usuario: actualizado } = await api.cambiarCorreo(datos);
    setUsuario(actualizado);
  }, []);

  const cambiarPassword = useCallback(async (datos: { actual: string; nueva: string }) => {
    await api.cambiarPassword(datos);
  }, []);

  const valor = useMemo(
    () => ({
      usuario,
      cargando,
      iniciarSesion,
      verificar2fa,
      cerrarSesion,
      actualizarPerfil,
      cambiarCorreo,
      cambiarPassword,
    }),
    [
      usuario,
      cargando,
      iniciarSesion,
      verificar2fa,
      cerrarSesion,
      actualizarPerfil,
      cambiarCorreo,
      cambiarPassword,
    ],
  );

  return <AuthContext.Provider value={valor}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const contexto = useContext(AuthContext);
  if (!contexto) throw new Error("useAuth debe usarse dentro de AuthProvider");
  return contexto;
}
