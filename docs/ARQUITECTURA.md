# Arquitectura · SE Ingeniería SAS

Este documento describe cómo está organizado el sistema y las convenciones que debe seguir cualquier cambio nuevo. Los contratos de la API (rutas, cuerpos, códigos y mensajes de error) son estables: la refactorización por capas no los modificó y el frontend depende de ellos.

## Vista general

```
Navegador
   │  React 19 + Vite (SPA)          cookie httpOnly rap_sid
   ▼
Vercel
   ├── frontend (estático)
   └── /api → función serverless (api/) → Express 4 (backend/src)
                                              │
                        ┌─────────────────────┼─────────────────────┐
                        ▼                     ▼                     ▼
                  PostgreSQL             Vercel Blob           Servicios externos
                (schema app)            (archivos, opcional)   Google OAuth · Gmail SMTP/IMAP
                                                                 WhatsApp Cloud API (opcional)
```

- **Frontend:** React 19, Vite 8, TypeScript, Tailwind CSS 4, React Router 7, Recharts y Lucide. Es una SPA; no hay renderizado en servidor.
- **Backend:** Express 4 con TypeScript ESM (NodeNext). Se ejecuta con `tsx` en desarrollo y se compila a `backend/dist` para la función `api/` de Vercel.
- **Base de datos:** PostgreSQL 16. Todo el modelo vive en el esquema `app` (`database/init/01_schema.sql`, `02_dominio.sql`, `03_seed.sql`). Docker local en el puerto **5433**; en producción Neon.
- **Almacenamiento de archivos:** disco local en desarrollo (`backend/uploads`) y Vercel Blob en producción cuando está configurado.

## Capas del backend

Cada dominio tiene su propia carpeta en `backend/src/<dominio>/` con hasta tres archivos. Las rutas solo traducen HTTP; el resto vive en clases.

| Archivo | Responsabilidad | Reglas |
|---------|-----------------|--------|
| `routes/<dominio>.ts` | Frontera HTTP: leer `req`, validar con zod, cookies, limitadores, multer, elegir el código de estado y responder | **Sin SQL ni reglas de negocio.** Usa `ah()` para que los errores lleguen al `errorHandler`. |
| `<dominio>/modelos.ts` | Constantes, esquemas zod, tipos, reglas puras (p. ej. validar una ruta de subida) | Sin acceso a base de datos ni a `req`/`res`. |
| `<dominio>/servicio.ts` | Casos de uso: permisos de negocio, orquestación, auditoría, transacciones | Recibe la sesión (`UsuarioSesion`) y un repositorio inyectable. Lanza `HttpError`. |
| `<dominio>/repositorio.ts` | Todo el SQL del dominio, parametrizado | Clase con `Consulta = Db \| typeof pool` inyectable; sin lógica HTTP. |

Flujo de una petición:

```
routes/x.ts        zod.parse(req.body) + sesión
    │
    ▼
XServicio          reglas + permisos + auditoría
    │
    ▼
XRepositorio       SQL parametrizado
    │
    ▼
pool / withTx      PostgreSQL (schema app)
```

Convenciones adoptadas tras la refactorización:

- **Inyección para pruebas:** `new XRepositorio(client)` y `(fn) => fn(client)` permiten ejecutar un servicio completo dentro de una transacción de verificación y revertirla al final.
- **Transacciones:** cuando un caso de uso escribe en varias tablas se usa `withTx` de `db.ts` (inyectable como `Transaccion`), nunca `BEGIN` suelto en una ruta.
- **Errores:** `HttpError(status, mensaje)` define el contrato. `errorHandler` (`http.ts`) traduce `ZodError` a `400` con `detalles`, violaciones `23505`/`23503`/`23514` a `409`/`409`/`400` y lo inesperado a `500 { error: "Error interno" }`.
- **Respuestas:** cada recurso viaja bajo su clave (`{ usuario }`, `{ proyecto }`, `{ tareas }`…), igual que antes de la refactorización.
- **Auditoría:** las acciones relevantes llaman a `registrarAuditoria` (`src/audit.ts`), que escribe en `app.auditoria`.
- **Fechas:** validación compartida en `src/comun/fechas.ts` (`AAAA-MM-DD` real); la base usa `DATE` y `TIMESTAMPTZ` según el campo.
- **Autorización HTTP:** `requireAuth` y `requireAdmin` (`auth/session.ts`) se montan en `app.ts`; los permisos finos (gestor de tarea, autor de comentario, etc.) viven en los servicios.
- **Idioma del código:** nombres de clases, métodos y variables en español; los nombres de tablas y columnas ya existentes no se renombran.

## Dominios

| Carpeta | Montaje | Responsabilidad |
|---------|---------|-----------------|
| `auth` | `/api/auth` | Registro, login local, 2FA (desafío/canje), Google OAuth, perfil, cambio de correo/contraseña, logout. Sesiones en `auth/session.ts`. |
| `usuarios` | `/api/usuarios` | Administración: listado, alta, aprobación/rechazo de solicitudes, cambios de rol/estado, reset de 2FA. |
| `dashboard` | `/api/dashboard` | KPIs, estados, avances, líneas, próximos vencimientos, alertas y presupuestos. |
| `proyectos` | `/api/proyectos` | CRUD de proyectos, acciones de flujo, contrato, fechas y responsables. |
| `proyecto-valores` | `/api/proyectos` | Valores propios del proyecto (montos, avance, otros valores) y su historial. |
| `indicadores` | `/api/indicadores` | Indicadores, vínculos con EDT/actividades y cumplimiento automático. |
| `documentos` | `/api/documentos` | Metadatos documentales, versiones, carpetas, ZIP por proyecto y checklist documental. |
| `edt` | `/api/edt` | Estructura de desglose del trabajo por fases, actividades, plantillas y sincronización con tareas. |
| `contactos` | `/api/contactos-externos` | Correo externo bidireccional por actividad. |
| `estructuras` | `/api/estructuras` | Catálogo de estructuras modelo de carpetas (solo lectura, sin repositorio por ser estático). |
| `archivos` | `/api/archivos` | Autorización de subida directa a Blob y límites por carpeta (sin SQL). |
| `informes` | `/api/informes` | Informes semanal, mensual y trimestral. |
| `auditoria` | `/api/auditoria` | Consulta del registro de auditoría (solo lectura). |
| `tableros` | `/api/tableros` | Tableros, columnas y movimientos de tareas. |
| `tareas` | `/api/tableros` | Detalle de tarea: comentarios, adjuntos y flujo Entendido → Revisión → Aprobado/Devuelto. |
| `mi-tablero` | `/api/mi-tablero` | Tareas personales del usuario y su aislamiento por cuenta. |
| `notificaciones` | `/api/notificaciones` | Tareas próximas a vencer, alcance propio o global para `admin`. |
| `calendario` | `/api/calendario` | Eventos propios y fechas límite de tareas. |
| `valores` | `/api/valores` | Carga y análisis de tablas de valores (Excel) y sus hojas. |
| `formatos` | `/api/formatos` | Formatos de referencia y registros llenados por proyecto. |
| `cron` | `/api/cron` | Tareas programadas con `Bearer CRON_SECRET`: recordatorios, recepción de correo y respaldo a Blob. |

Soporte transversal en `backend/src/`:

- `db.ts`: pool, tipos `Db`/`Consulta`, `withTx`.
- `auth/session.ts`: cookie de sesión, `usuarioDeSesion`, guardas.
- `http.ts`: `HttpError`, `ah`, `errorHandler`.
- `audit.ts`: escritura de auditoría.
- `lib/`: integraciones (correo SMTP/IMAP, WhatsApp, almacenamiento/Blob, TOTP, carpetas, PDF/Excel, etc.).
- `comun/`: esquemas y utilidades compartidas entre dominios.

## Frontend

```
frontend/src/app/
├── api/client.ts        Único cliente HTTP tipado + ApiError
├── auth/AuthProvider    Sesión, login/2FA, perfil y cierre por inactividad
├── components/          Compartidos (PDF, estados de carga, modales)
├── constants.ts         Navegación y configuración visual
├── lib/                 Utilidades de formato
├── features/<módulo>/   una carpeta por módulo funcional
├── layout/              Sidebar, menús de perfil/notificaciones, shell
└── App.tsx              Rutas pública (/login, /registro) y privada (/)
```

- Todo el tráfico pasa por `api/client.ts`; no se usa `fetch` suelto en componentes. Los tipos de `types.ts` reflejan el JSON del backend, por eso los contratos no deben cambiar sin tocar ambos lados.
- `AuthProvider` resuelve la sesión una sola vez con `GET /auth/me`, expone `usuario` y las acciones de cuenta, y cierra la sesión tras **10 minutos sin interacción** (ver más abajo).
- No hay gestor de estado global adicional: el estado de cada vista es local y se recarga desde la API.

## Sesión y seguridad

- Cookie `rap_sid` (`httpOnly`, `sameSite=lax`, `secure` en producción) con token aleatorio; en `app.sesiones` solo vive su hash SHA-256.
- Duración del servidor: `SESSION_TTL_DIAS` (7 días por defecto). El `maxAge` de la cookie coincide.
- **Cierre por inactividad (10 minutos):** el frontend escucha `pointerdown`, `keydown`, `wheel` y `touchstart`; al reiniciarse el temporizador llama a `POST /auth/logout` (destruye la sesión en el servidor y borra la cookie) y vuelve al login con el aviso «Tu sesión se cerró tras 10 minutos de inactividad». También verifica el tiempo transcurrido al volver a una pestaña oculta, porque los navegadores frenan los temporizadores en segundo plano.
  - Es una política de interfaz: impide seguir usando la aplicación sin actividad, pero la cookie sigue siendo válida en el servidor hasta su TTL si alguien la reutiliza. Si se requiere garantía del lado del servidor, habría que añadir una columna de última actividad a `app.sesiones` y una expiración deslizante (ver «Deuda conocida»).
- 2FA TOTP opcional por cuenta (RFC 6238), desafíos de 5 minutos y códigos de respaldo de un solo uso.
- Límites de intentos en login, registro y canje 2FA; límite general de 1 000 peticiones/15 min por IP.
- Detalle completo en [`AUTENTICACION.md`](AUTENTICACION.md).

## Base de datos

- Un solo esquema `app`; migraciones idempotentes en `database/init/`.
- Claves `UUID` con `gen_random_uuid()` (salvo catálogos con id de texto), borrados en cascada donde el hijo no tiene sentido sin el padre.
- `app.auditoria` es append-only desde la aplicación (no hay UPDATE/DELETE desde las rutas).
- Respaldos con `npm run db:backup` y restauración con `backend/scripts/restaurar-respaldo.mjs`.
- Modelo detallado en [`BASE_DE_DATOS.md`](BASE_DE_DATOS.md).

## Verificación

```bash
# Backend
cd backend && npx tsc --noEmit

# Frontend
cd frontend && npm run typecheck && npm run build
```

Además de la comprobación de tipos, los cambios de backend se verifican con scripts temporales que:

1. abren una transacción en la base local,
2. inyectan el cliente en el repositorio y el runner en el servicio,
3. crean filas marcadas con un prefijo único, ejercitan los casos de uso y comparan mensajes/estados,
4. hacen `ROLLBACK` y comprueban que no quedan residuos (incluidas auditorías escritas por el pool),
5. se eliminan al terminar.

Nunca se ejecutan contra producción. Los scripts no se dejan en el repositorio.

## Cómo añadir un dominio o endpoint

1. Crea `backend/src/<dominio>/modelos.ts` con esquemas zod, constantes y tipos.
2. Añade el SQL en `<dominio>/repositorio.ts` (consulta parametrizada, cliente inyectable).
3. Implementa los casos de uso en `<dominio>/servicio.ts` con reglas, auditoría y transacciones.
4. Monta la ruta en `routes/<dominio>.ts` solo con validación, sesión y respuesta; enlázala en `app.ts` con `requireAuth` si aplica.
5. Extiende `frontend/src/app/api/client.ts` y `types.ts` si el frontend consume el endpoint.
6. Verifica con `tsc`, el build del frontend y (si toca datos) un script de rollback como el descrito arriba.

## Deuda conocida y decisiones abiertas

- **Expiración por inactividad solo en el cliente.** Para una garantía estrictamente del servidor hace falta una columna de última actividad en `sesiones` y extenderla en cada petición autenticada.
- **Limitadores en memoria.** `express-rate-limit` guarda el conteo por instancia; en Vercel con varias instancias el límite efectivo se multiplica. Un almacén compartido (Redis/Upstash) lo haría exacto.
- **Limpieza programada.** `sesiones` y `desafios_2fa` caducados se eliminan de forma oportunista; conviene un cron de purga.
- **Pruebas automatizadas.** La verificación actual son scripts de rollback; migrar los casos críticos a pruebas de contrato (supertest o similar) evitaría repetirlas a mano.
- **`archivos` y `estructuras` sin repositorio.** Es intencional: el primero no toca SQL y el segundo es un catálogo estático.
- **Seguimiento ↔ EDT.** El vínculo entre la tarjeta «Actividades» de Seguimiento y el EDT quedó aplazado por decisión del equipo; hoy Seguimiento se alimenta de las actividades del Gantt (`app.actividades`).
