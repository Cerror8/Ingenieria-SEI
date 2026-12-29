# Roles, permisos e IA (plan de diciembre de 2026)

## Matriz de permisos

La matriz vive en `backend/src/auth/permisos.ts` (y una copia para ocultar opciones en
`frontend/src/app/lib/permisos.ts`). El backend es quien decide; el frontend solo esconde
lo que el rol no puede usar.

| Permiso | Administrador | Licitador | Contador | Usuario | Externo |
|---|:-:|:-:|:-:|:-:|:-:|
| Ver todos los proyectos | ✓ | ✓ | ✓ | ✓ | Solo asignados, en consulta |
| Crear y editar proyectos, EDT, tableros | ✓ | ✓ | ✓* | ✓ | — |
| Eliminar proyectos, catálogos y formatos | ✓ | ✓ | — | — | — |
| Contabilidad de obra y cajas menores | ✓ | ✓ | ✓ | — | — |
| Gestionar usuarios y roles | ✓ | ✓ | — | — | — |
| Oportunidades SECOP y sus avisos | ✓ | ✓ | — | — | — |
| Licitar (preparar y presentar ofertas) | ✓ | ✓ | — | — | — |
| Asistente de IA | ✓ | ✓ | — | — | — |

\* El contador hoy conserva lo que ya podía hacer un usuario. Si debe ser solo de consulta
fuera de finanzas, se cambia en la fase 2.

- **Contador**: maneja toda la contabilidad de cada proyecto: presupuesto contractual,
  presupuestos de negociación, ejecución y alerta, desembolsos, otros valores, contabilidad de
  obra y caja menor. La futura caja menor propia y cualquier otro módulo contable se protegen con
  `requierePermiso("finanzas")`, así que el contador los tendrá sin más cambios.

- **Licitador**: los mismos permisos de administrador más el de licitar. Recibe los avisos
  que hoy llegan a los administradores (`adminsParaCorreo`). Para los avisos del módulo SECOP
  usar `correosConPermiso("secop")`. Si el licitador no debe gestionar usuarios, se quita
  `"usuarios"` de su fila en la matriz.
- **Externo**: solo ve los proyectos marcados en `proyecto_miembros` (pantalla Usuarios →
  botón «Proyectos»). Entra a «Mis proyectos» y en cada proyecto ve Resumen y Documentos.
  No ve desembolsos, tableros, calendario, informes, formatos ni la lista de usuarios.
  Si pide un proyecto que no tiene asignado, la API responde 404.
- **Usuario** pierde el acceso a Contabilidad de obra (allí se registran las cajas menores).

## Fase 2 (después del 30 de diciembre)

1. Permitir que un externo con acceso `edicion` suba documentos a sus proyectos.
2. Contador en modo consulta fuera de finanzas (si se decide así).
3. Módulo de oportunidades SECOP en la plataforma, solo para `secop`, con avisos por
   correo a `correosConPermiso("secop")`.
4. Sacar las migraciones del arranque (`asegurarEsquema`) a un paso del build o a un
   script que se corre una vez por despliegue.

## Asistente de IA con Claude

### La llave (la crea Aaron, nunca va en el código ni en el chat)

1. Entrar a https://platform.claude.com con la cuenta de la empresa (es una cuenta de la
   Consola de Claude, distinta de claude.ai) y completar los datos de facturación.
2. Settings → API Keys → Create Key. Nombre sugerido: `ingenieria-sei-produccion`.
3. Copiar la llave una sola vez y guardarla en Vercel: proyecto `ingenieria-sei` →
   Settings → Environment Variables → `ANTHROPIC_API_KEY`, marcada como Sensitive,
   solo para Production (y otra llave distinta para Preview si se usa).
4. En la Consola, poner un límite de gasto mensual para la organización.
5. Si la llave se filtra: borrarla en la Consola y crear otra.

En la computadora de desarrollo no hace falta llave: `ant auth login` (CLI `ant`) deja una
sesión que el SDK usa solo.

### Cómo «aprende» de la plataforma

Claude no se reentrena con los datos de SEI. Lo que se hace es darle herramientas de solo
lectura sobre la plataforma, filtradas por los permisos del usuario que pregunta:

- `buscar_proyectos`, `ver_proyecto`, `ver_presupuesto` (solo si tiene `finanzas`),
  `buscar_documentos`, `ver_edt`, `ver_tareas`, `ver_oportunidades_secop` (solo `secop`).
- Endpoint `POST /api/ia/preguntar` con `requierePermiso("ia")`, SDK `@anthropic-ai/sdk`,
  modelo `claude-opus-5-6` con `thinking: {type: "adaptive"}` y caché del prompt del sistema.
  Opus 5.6 exige retención de datos de 30 días en la cuenta de Anthropic.
- Cada respuesta cita el proyecto o documento de donde salió. La IA no escribe en la base
  de datos en la primera versión.

### Correo y calendario de cada usuario

Hoy la plataforma usa un solo buzón (SMTP/IMAP) y su calendario es interno. Para conectar
el Gmail y el Google Calendar de cada persona:

1. En Google Cloud, al cliente OAuth que ya usa el inicio de sesión, agregar los permisos
   `gmail.readonly` (o `gmail.send`) y `calendar.events`, pedidos aparte con un botón
   «Conectar mi correo» (no en el inicio de sesión normal).
2. Guardar el refresh token cifrado por usuario (tabla nueva `conexiones_google`).
3. Gmail es un permiso «restringido»: si todos los usuarios son de un dominio de Google
   Workspace, la app puede marcarse como «Interna» y no necesita revisión de Google. Si
   entran cuentas @gmail.com, Google exige verificación y una evaluación de seguridad.

## Ajustes al integrar con el código del 22 de diciembre

- **Carpetas y licitaciones** (`/api/licitaciones`): permiso `licitar` (administrador y licitador).
  Solo quien creó una carpeta o documento, o un rol administrativo, puede eliminarlo.
- **Oportunidades SECOP**: las acciones usan el permiso `secop`; el menú, la vista y los avisos
  de la campana también. El asistente de IA usa `ia` (o `IA_PARA_TODOS=true`).
- **Contabilidad de obra**: todas sus rutas (movimientos, soportes PDF, Sociedad) exigen
  `finanzas`. Quien no lo tiene sigue viendo la sección de desembolsos y actas parciales.
- **Externos**: también quedan fuera de `presupuesto-apu`, oportunidades, licitaciones e IA;
  en el detalle del proyecto no ven los botones Informes ni Editar, y cualquier otra ruta
  los devuelve a «Mis proyectos».

## Cambio del 22 de diciembre (tarde)

- **Usuario**: tiene todo lo de las obras, incluida la contabilidad de obra, la caja menor, los
  soportes y Sociedad (permiso `finanzas`). No gestiona usuarios, SECOP ni licitaciones.
- **IA para todos**: todos los roles tienen el permiso `ia`. El externo solo usa el chat, y la IA
  solo ve sus proyectos asignados, sin tableros internos ni desembolsos.
- **Externo**: además de Resumen y Documentos de sus proyectos (ver y descargar), tiene el menú
  «Formatos»: ve los formatos y valores de referencia y los descarga en Excel, sin diligenciar
  ni ver los registros internos.

## Cambios del 28 de diciembre

- **Contabilidad general** (menú «Contabilidad», permiso `finanzas`): toda la contabilidad de
  todos los proyectos, con filtros, soportes PDF, desembolsos y exportación a Excel.
  Ruta: `GET /api/contabilidad/resumen`.
- **Externos con edición**: en Usuarios → «Proyectos», cada proyecto se marca «Solo consulta» o
  «Puede subir documentos». Con edición, el externo sube documentos a ese proyecto y puede borrar
  los que él mismo subió.
- **Avisos de SECOP**: llegan a administradores y licitadores (permiso `secop`).
- **Migraciones**: `backend/src/lib/esquema.ts` guarda la versión aplicada en `esquema_version`.
  Si la base ya está en `ESQUEMA_VERSION`, el arranque no corre ningún ALTER TABLE. Al agregar un
  cambio de esquema, subir `ESQUEMA_VERSION`. Para aplicarlas antes de desplegar:
  `npm --prefix backend run db:migrar` (usa `DATABASE_URL`).
- **Documentos**: se pueden eliminar (administrador o quien lo subió); al subir, la ventana muestra
  el documento para revisarlo y permite «Eliminar y subir otro». Las evidencias de tareas piden la
  fecha del documento.
