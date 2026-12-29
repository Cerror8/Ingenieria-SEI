import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { esExterno, puede } from "../lib/permisos";
import { useLocation, useNavigate } from "react-router-dom";
import { Menu } from "lucide-react";
import type { ViewType } from "../types";
import { Crumb } from "../components/shared";
import { Toast } from "../components/Toast";
import { BotonTema } from "../components/ControlTema";
import { useTema } from "../lib/tema";
import { Sidebar } from "./Sidebar";
import { ProfileMenu } from "./ProfileMenu";
import { NotificationsMenu } from "./NotificationsMenu";
import { ProjectDetailBoundary } from "../components/ProjectDetailBoundary";
import { CargandoModule } from "../components/DataState";
import { AsistenteIA } from "../components/AsistenteIA";
import { useAuth } from "../auth/AuthProvider";
import { rutaDeVista, vistaDeRuta } from "./rutas";

const DashboardView = lazy(() => import("../features/dashboard/DashboardView").then((m) => ({ default: m.DashboardView })));
const TablerosView = lazy(() => import("../features/tableros/TablerosView").then((m) => ({ default: m.TablerosView })));
const MiTableroView = lazy(() => import("../features/mi-tablero/MiTableroView").then((m) => ({ default: m.MiTableroView })));
const ProjectsListView = lazy(() => import("../features/projects/pages/ProjectsListView").then((m) => ({ default: m.ProjectsListView })));
const CreateProjectView = lazy(() => import("../features/projects/pages/CreateProjectView").then((m) => ({ default: m.CreateProjectView })));
const ProjectDetailView = lazy(() => import("../features/projects/pages/ProjectDetailView").then((m) => ({ default: m.ProjectDetailView })));
const AntecedentesView = lazy(() => import("../features/antecedentes/AntecedentesView").then((m) => ({ default: m.AntecedentesView })));
const InformesView = lazy(() => import("../features/informes/InformesView").then((m) => ({ default: m.InformesView })));
const SeguimientoView = lazy(() => import("../features/seguimiento/SeguimientoView").then((m) => ({ default: m.SeguimientoView })));
const PresupuestosView = lazy(() => import("../features/projects/PresupuestosView").then((m) => ({ default: m.PresupuestosView })));
const DocumentosView = lazy(() => import("../features/documentos/DocumentosView").then((m) => ({ default: m.DocumentosView })));
const CalendarView = lazy(() => import("../features/calendario/CalendarView").then((m) => ({ default: m.CalendarView })));
const ContabilidadGeneralView = lazy(() =>
  import("../features/contabilidad/ContabilidadGeneralView").then((m) => ({ default: m.ContabilidadGeneralView })),
);
const CarpetasLicitacionesView = lazy(() =>
  import("../features/licitaciones/CarpetasLicitacionesView").then((m) => ({ default: m.CarpetasLicitacionesView })),
);
const FormatosView = lazy(() => import("../features/formatos/FormatosView").then((m) => ({ default: m.FormatosView })));
const ProfileView = lazy(() => import("../features/perfil/ProfileView").then((m) => ({ default: m.ProfileView })));
const IndicadoresView = lazy(() => import("../features/indicadores/IndicadoresView").then((m) => ({ default: m.IndicadoresView })));
const OportunidadesView = lazy(() => import("../features/oportunidades/OportunidadesView").then((m) => ({ default: m.OportunidadesView })));
const UsuariosView = lazy(() => import("../features/usuarios/UsuariosView").then((m) => ({ default: m.UsuariosView })));

const ETIQUETAS_VISTA: Record<string, string> = {
  dashboard: "Resumen proyectos",
  "mi-tablero": "Mi tablero",
  tableros: "Tareas generales",
  licitaciones: "Carpetas y licitaciones",
  contabilidad: "Contabilidad general",
  projects: "Área proyectos",
  antecedentes: "Antecedentes",
  informes: "Informes",
  documentos: "Documentos",
  seguimiento: "Seguimiento",
  presupuesto: "Presupuesto",
  calendario: "Calendario",
  formatos: "Formatos",
  usuarios: "Usuarios",
  indicadores: "Indicadores",
  oportunidades: "Oportunidades SECOP",
  perfil: "Mi perfil",
};

const CLAVE_SIDEBAR = "sei-sidebar-colapsado";

export function AppShell() {
  // La vista, el proyecto y la pestaña salen de la URL: recargar o usar "atrás" conserva la pantalla.
  const location = useLocation();
  const irA = useNavigate();
  const { view, proyectoId: selectedProjectId, pestana: projectTab } = vistaDeRuta(location.pathname);
  const setView = (v: ViewType) => irA(rutaDeVista(v));
  const { usuario } = useAuth();
  const esAdmin = puede(usuario?.rol, "secop");
  const externo = esExterno(usuario?.rol);
  // Un externo solo tiene «Mis proyectos», «Formatos» y su perfil: cualquier otra ruta lo lleva a sus proyectos.
  useEffect(() => {
    if (externo && !["projects", "project-detail", "formatos", "perfil"].includes(view)) irA(rutaDeVista("projects"), { replace: true });
  }, [externo, view, irA]);
  const { tema, setTema, alternar } = useTema();
  const [sidebarColapsado, setSidebarColapsado] = useState(
    () => window.localStorage.getItem(CLAVE_SIDEBAR) === "1",
  );
  const [toast, setToast] = useState<string | null>(null);
  const [menuAbierto, setMenuAbierto] = useState(false);

  const navigate = (v: string) => {
    setView(v as ViewType);
    setMenuAbierto(false);
  };

  const selectProject = (id: string, tab = "resumen") => {
    irA(rutaDeVista("project-detail", id, tab));
    setMenuAbierto(false);
  };

  const editProject = (id: string) => {
    irA(rutaDeVista("edit-project", id));
    setMenuAbierto(false);
  };

  const cambiarPestana = useCallback(
    (tab: string) => {
      if (!selectedProjectId) return;
      const destino = rutaDeVista("project-detail", selectedProjectId, tab);
      if (destino !== location.pathname) irA(destino, { replace: true });
    },
    [selectedProjectId, location.pathname, irA],
  );

  useEffect(() => {
    const etiqueta = view === "project-detail" && selectedProjectId ? selectedProjectId : ETIQUETAS_VISTA[view];
    document.title = etiqueta ? `${etiqueta} · SE Ingeniería SAS` : "SE Ingeniería SAS";
  }, [view, selectedProjectId]);

  const showToast = (msg: string) => setToast(msg);

  useEffect(() => {
    window.localStorage.setItem(CLAVE_SIDEBAR, sidebarColapsado ? "1" : "0");
  }, [sidebarColapsado]);

  const getBreadcrumb = () => {
    if (view === "create-project" || view === "edit-project") {
      return [{ label: "Área proyectos" }, { label: view === "edit-project" ? "Editar proyecto" : "Nuevo proyecto" }];
    }
    if (view === "project-detail" && selectedProjectId) {
      return [{ label: "Área proyectos" }, { label: selectedProjectId }];
    }
    const etiqueta = ETIQUETAS_VISTA[view];
    return etiqueta ? [{ label: etiqueta }] : [];
  };

  return (
    <div className="sei-blueprint-light flex h-screen overflow-hidden bg-[var(--t-fondo)]">
      <Sidebar
        currentView={view}
        onNavigate={navigate}
        open={menuAbierto}
        onClose={() => setMenuAbierto(false)}
        collapsed={sidebarColapsado}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="z-10 flex flex-shrink-0 items-center justify-between gap-2 border-b border-slate-200/80 bg-white/95 px-4 py-3 backdrop-blur sm:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button
              type="button"
              onClick={() => setMenuAbierto(true)}
              aria-label="Abrir menú"
              aria-expanded={menuAbierto}
              className="rounded-lg p-2 text-gray-500 transition-colors hover:bg-gray-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setSidebarColapsado((valor) => !valor)}
              aria-label={sidebarColapsado ? "Expandir barra lateral" : "Retraer barra lateral"}
              aria-pressed={sidebarColapsado}
              title={sidebarColapsado ? "Expandir barra lateral" : "Retraer barra lateral"}
              className="hidden rounded-lg p-2 text-gray-500 transition-colors hover:bg-gray-100 lg:inline-flex"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden min-w-0 overflow-hidden sm:block">
              <Crumb items={getBreadcrumb()} />
            </div>
            <div className="min-w-0 overflow-hidden sm:hidden">
              <Crumb items={[{ label: getBreadcrumb().slice(-1)[0]?.label ?? "Panel" }]} />
            </div>
          </div>

          <div className="flex flex-shrink-0 items-center gap-2 sm:gap-4">
            <div className="hidden items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-slate-400 sm:flex">
              <span className="h-1.5 w-1.5 bg-emerald-500" />
              Sesión activa
            </div>
            <BotonTema tema={tema} onAlternar={alternar} />
            <NotificationsMenu onNavigate={navigate} />
            <ProfileMenu onNavigate={navigate} />
          </div>
        </header>

        <main className="sei-app flex-1 overflow-y-auto p-4 pb-24 sm:p-6 sm:pb-24">
          <div
            key={view === "project-detail" ? `${view}-${selectedProjectId}` : view}
            className="sei-vista"
          >
            <Suspense fallback={<CargandoModule mensaje="Cargando módulo…" />}>
            {view === "dashboard" && (
            <DashboardView
              onProjectSelect={selectProject}
              onOpenReports={() => navigate("informes")}
            />
          )}
          {view === "mi-tablero" && <MiTableroView onNavigate={navigate} />}
          {view === "tableros" && <TablerosView onNavigate={navigate} />}
          {view === "projects" && (
            <ProjectsListView
              onSelectProject={selectProject}
              onEditProject={editProject}
              onDocumentsProject={(id) => selectProject(id, "documentos")}
              onCreateProject={() => setView("create-project")}
            />
          )}
          {(view === "create-project" || (view === "edit-project" && selectedProjectId)) && (
            <CreateProjectView
              key={view === "edit-project" ? selectedProjectId : "nuevo"}
              proyectoId={view === "edit-project" ? selectedProjectId ?? undefined : undefined}
              onBack={() => setView("projects")}
              onSave={(id) => {
                selectProject(id);
                showToast(view === "edit-project" ? "Proyecto actualizado correctamente." : "Proyecto creado correctamente.");
              }}
            />
          )}
          {view === "project-detail" && selectedProjectId && (
            <ProjectDetailBoundary key={selectedProjectId}>
              <ProjectDetailView
                projectId={selectedProjectId}
                initialTab={projectTab}
                onBack={() => setView("projects")}
                onEdit={() => editProject(selectedProjectId)}
                onShowToast={showToast}
                onTabChange={cambiarPestana}
              />
            </ProjectDetailBoundary>
          )}
          {view === "antecedentes" && <AntecedentesView />}
          {view === "informes" && <InformesView />}
          {view === "documentos" && <DocumentosView />}
          {view === "seguimiento" && <SeguimientoView onSelectProject={selectProject} />}
          {view === "presupuesto" && <PresupuestosView onSelectProject={(id) => selectProject(id, "presupuesto")} />}
          {view === "calendario" && <CalendarView />}
          {view === "formatos" && <FormatosView />}
          {view === "licitaciones" && puede(usuario?.rol, "licitar") && <CarpetasLicitacionesView onShowToast={showToast} />}
          {view === "contabilidad" && puede(usuario?.rol, "finanzas") && <ContabilidadGeneralView onSelectProject={selectProject} />}
          {view === "usuarios" && <UsuariosView onShowToast={showToast} />}
          {view === "indicadores" && <IndicadoresView onSelectProject={selectProject} onShowToast={showToast} />}
          {view === "oportunidades" && esAdmin && (
            <OportunidadesView onShowToast={showToast} onCrearProyecto={() => setView("create-project")} />
          )}
          {view === "perfil" && (
            <ProfileView
              onShowToast={showToast}
              tema={tema}
              onCambiarTema={setTema}
            />
          )}
            </Suspense>
          </div>
        </main>
      </div>

      <AsistenteIA proyectoId={view === "project-detail" ? selectedProjectId : null} />
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </div>
  );
}
