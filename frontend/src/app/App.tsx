import type { ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import emblemaSei from "../assets/brand/emblema-sei.png";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import { LoginView } from "./features/auth/LoginView";
import { RegistroView } from "./features/auth/RegistroView";
import { AppShell } from "./layout/AppShell";
import { CompartidoPublicoView } from "./features/documentos/CompartidoPublicoView";

function PantallaCarga() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[var(--t-fondo)]">
      <div className="flex h-16 w-24 items-center justify-center rounded-xl border border-[var(--t-borde)] bg-white shadow-sm">
        <img src={emblemaSei} alt="SE Ingeniería SAS" className="h-10 w-auto" />
      </div>
      <div className="h-1 w-32 overflow-hidden rounded-full bg-slate-200">
        <div className="h-full w-1/2 animate-pulse rounded-full bg-[#F39200]" />
      </div>
      <p className="text-xs font-medium text-slate-500">Verificando sesión…</p>
    </div>
  );
}

function RutaPrivada() {
  const { usuario, cargando } = useAuth();
  const location = useLocation();
  if (cargando) return <PantallaCarga />;
  // Se recuerda la dirección pedida para volver a ella después de iniciar sesión.
  return usuario ? <AppShell /> : <Navigate to="/login" replace state={{ desde: location.pathname }} />;
}

function RutaPublica({ children }: { children: ReactNode }) {
  const { usuario, cargando } = useAuth();
  const location = useLocation();
  if (cargando) return <PantallaCarga />;
  const desde = (location.state as { desde?: string } | null)?.desde;
  const destino = desde && desde.startsWith("/") && !desde.startsWith("//") ? desde : "/";
  return usuario ? <Navigate to={destino} replace /> : <>{children}</>;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route
            path="/login"
            element={
              <RutaPublica>
                <LoginView />
              </RutaPublica>
            }
          />
          <Route
            path="/registro"
            element={
              <RutaPublica>
                <RegistroView />
              </RutaPublica>
            }
          />
          <Route path="/compartido/:token" element={<CompartidoPublicoView />} />
          <Route path="/*" element={<RutaPrivada />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
