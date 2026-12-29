import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { externoDocumentos, externoFormatos, externoIA, externoSoloLectura, requierePermiso, soloInternos } from "./auth/permisos.js";
import { requireAuth } from "./auth/session.js";
import { pool } from "./db.js";
import { ah, errorHandler } from "./http.js";
import { archivos } from "./routes/archivos.js";
import { auditoria } from "./routes/auditoria.js";
import { auth } from "./routes/auth.js";
import { calendario } from "./routes/calendario.js";
import { compartido } from "./routes/compartido.js";
import { compartidos } from "./routes/compartidos.js";
import { contactos } from "./routes/contactos.js";
import { cron } from "./routes/cron.js";
import { dashboard } from "./routes/dashboard.js";
import { documentos } from "./routes/documentos.js";
import { edt } from "./routes/edt.js";
import { estructuras } from "./routes/estructuras.js";
import { formatos } from "./routes/formatos.js";
import { google } from "./routes/google.js";
import { ia } from "./routes/ia.js";
import { indicadores } from "./routes/indicadores.js";
import { informes } from "./routes/informes.js";
import { miTablero } from "./routes/mi-tablero.js";
import { notificaciones } from "./routes/notificaciones.js";
import { oportunidades } from "./routes/oportunidades.js";
import { contabilidad } from "./routes/contabilidad.js";
import { licitaciones } from "./routes/licitaciones.js";
import { personal } from "./routes/personal.js";
import { proyectos } from "./routes/proyectos.js";
import { proyectoValores } from "./routes/proyecto-valores.js";
import { presupuestoApu } from "./routes/presupuesto-apu.js";
import { tableros } from "./routes/tableros.js";
import { tareas } from "./routes/tareas.js";
import { usuarios } from "./routes/usuarios.js";
import { valores } from "./routes/valores.js";

export const app = express();

// Vercel y otros proxies: usa la IP real del cliente para el rate limit y las cookies seguras.
app.set("trust proxy", 1);

app.disable("x-powered-by");
app.use(
  helmet({
    // La CSP de la interfaz se define en vercel.json; la API solo devuelve JSON o archivos.
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: "same-site" },
  }),
);

// Límite general anti-abuso; los endpoints de acceso tienen límites más estrictos en routes/auth.ts.
const limitadorApi = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 1000,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Demasiadas peticiones. Espera unos minutos e inténtalo de nuevo." },
});
app.use("/api", limitadorApi);

/** Sube este marcador cuando cambien las rutas: /api/salud lo muestra para saber qué versión corre. */
export const VERSION_API = "2026-12-29 marca-fechas-google";

const origenes = (process.env.CORS_ORIGIN ?? "http://localhost:5174")
  .split(",")
  .map((origen) => origen.trim())
  .filter(Boolean);

app.use(cors({ origin: origenes, credentials: true }));
app.use(express.json({ limit: "4mb" }));
app.use(cookieParser());

app.get(
  "/api/salud",
  ah(async (_req, res) => {
    await pool.query("SELECT 1");
    // "version" permite comprobar desde el navegador qué backend está respondiendo.
    res.json({ ok: true, version: VERSION_API });
  }),
);

app.use("/api/auth", auth);
app.use("/api/cron", cron);
// Enlaces de carpeta: el acceso externo por token no usa sesión.
app.use("/api/compartido", compartido);

app.use("/api/compartidos", requireAuth, soloInternos, compartidos);
app.use("/api/dashboard", requireAuth, soloInternos, dashboard);
// Externos: solo consultan los proyectos asignados (ver proyectos/servicio.ts).
app.use("/api/proyectos", requireAuth, externoSoloLectura, proyectos);
app.use("/api/proyectos", requireAuth, soloInternos, proyectoValores);
app.use("/api/proyectos", requireAuth, soloInternos, presupuestoApu);
app.use("/api/indicadores", requireAuth, soloInternos, indicadores);
// Externos: consultan sus documentos y, con acceso de edición, suben documentos a ese proyecto.
app.use("/api/documentos", requireAuth, externoDocumentos, documentos);
app.use("/api/edt", requireAuth, soloInternos, edt);
app.use("/api/contactos-externos", requireAuth, soloInternos, contactos);
app.use("/api/estructuras", requireAuth, estructuras);
app.use("/api/archivos", requireAuth, soloInternos, archivos);
app.use("/api/informes", requireAuth, soloInternos, informes);
app.use("/api/auditoria", requireAuth, soloInternos, auditoria);
app.use("/api/tableros", requireAuth, soloInternos, tableros);
app.use("/api/tableros", requireAuth, soloInternos, tareas);
app.use("/api/mi-tablero", requireAuth, miTablero);
app.use("/api/notificaciones", requireAuth, notificaciones);
app.use("/api/oportunidades", requireAuth, soloInternos, oportunidades);
app.use("/api/calendario", requireAuth, soloInternos, calendario);
app.use("/api/usuarios", requireAuth, soloInternos, usuarios);
app.use("/api/valores", requireAuth, externoSoloLectura, valores);
// Externos: ven y descargan formatos (GET y exportar a Excel); no ven los registros internos.
app.use("/api/formatos", requireAuth, externoFormatos, formatos);
app.use("/api/personal", requireAuth, soloInternos, personal);
app.use("/api/licitaciones", requireAuth, soloInternos, licitaciones);
// Contabilidad general de todos los proyectos (sección del contador).
app.use("/api/contabilidad", requireAuth, soloInternos, requierePermiso("finanzas"), contabilidad);
app.use("/api/ia", requireAuth, externoIA, ia);
app.use("/api/google", requireAuth, soloInternos, google);

// Rutas de la API que no existen en este servidor: respuesta JSON clara (en vez de la página HTML de Express),
// casi siempre significa que el backend en ejecución es una versión anterior y hay que reiniciarlo o redesplegar.
app.use("/api", (req, res) => {
  res.status(404).json({ error: `El servidor no reconoce ${req.method} ${req.originalUrl.split("?")[0]}. Reinicia el backend o publica la última versión.` });
});

app.use(errorHandler);
