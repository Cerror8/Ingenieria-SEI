# Oportunidades SECOP II y Claude como IA principal

## Qué hace

- **Módulo «Oportunidades SECOP»** (menú lateral, ruta `/oportunidades`): lista los procesos de SECOP II que cumplen los filtros de la empresa, con buscador, filtros por estado, decisión, tipo y departamento, y enlace al proceso en SECOP. **Todo el módulo es solo para el rol `admin`**: los demás usuarios no ven el menú, la campana ni los correos, y la API les responde `403`.
- **Filtros globales** (solo administrador, botón «Filtros de búsqueda»): tipos de contrato, departamentos, palabras clave de ingeniería civil, palabras a excluir y opción de incluir otros departamentos cuando el objeto menciona una palabra clave. Valores iniciales: Obra, Interventoría y Consultoría en Nariño.
- **Decisiones** (solo administrador): Nueva, En estudio, Vamos a ofertar, Descartada. Un proceso en «Vamos a ofertar» muestra «Crear proyecto», que abre *Nuevo proyecto* con el objeto, la entidad, el tipo, el precio base y el enlace precargados.
- **Análisis con Claude** (por ahora solo administrador): puntaje de conveniencia de 0 a 100, resumen, fortalezas, riesgos, requisitos clave y recomendación. Cada revisión automática califica hasta 3 procesos nuevos (`OPORTUNIDADES_IA_POR_CORRIDA`).
- **Campana**: muestra los procesos nuevos desde la última vez que la persona abrió el módulo.
- **Correos**: aviso cada 2 horas (8 a. m. a 6 p. m.) cuando hay procesos nuevos, y resumen a las 6:30 a. m. con procesos nuevos, los que cierran en 3 días, la agenda del día y las tareas vencidas o que vencen hoy. Solo los reciben los administradores activos.
- **Claude como IA principal**: con `ANTHROPIC_API_KEY` definida, el asistente flotante, los borradores de informe, la lectura de APU y el análisis SECOP usan Claude. Sin esa clave se sigue usando NVIDIA. `IA_PROVEEDOR=nvidia` fuerza NVIDIA. El asistente también conoce las oportunidades SECOP abiertas.
- **Acceso a la IA**: solo rol `admin` mientras `IA_PARA_TODOS` no sea `true`. A los demás usuarios no les aparece el botón del asistente y la API responde `403`.

## Fuente de datos

Datos abiertos de Colombia, dataset *SECOP II - Procesos de Contratación* (`p6dx-8zbt`) en datos.gov.co. Es público y no requiere clave; con `SECOP_APP_TOKEN` (gratuito en datos.gov.co) el límite de consultas es mayor. El dataset se actualiza con uno o dos días de retraso respecto a SECOP, por eso cada revisión mira una ventana móvil de 4 días (`OPORTUNIDADES_VENTANA_DIAS`) y los repetidos solo se actualizan.

## Programación

Vercel Hobby solo permite crons diarios, así que las corridas las dispara GitHub Actions (`.github/workflows/oportunidades.yml`):

| Hora Bogotá | Ruta | Qué hace |
|-------------|------|----------|
| 6:30 a. m. | `GET /api/cron/oportunidades-resumen` | Revisa SECOP y envía el resumen de la mañana |
| 8, 10, 12, 2, 4 y 6 | `GET /api/cron/oportunidades` | Revisa SECOP, califica con Claude y avisa si hay nuevos |

Ambas rutas exigen `Authorization: Bearer CRON_SECRET`. GitHub puede retrasar unos minutos las corridas programadas. También se pueden lanzar a mano desde la pestaña *Actions* (botón *Run workflow*) o con «Revisar SECOP ahora» en el módulo.

## Configuración

1. **Vercel → Settings → Environment Variables** (Production y Preview):
   - `ANTHROPIC_API_KEY`: clave de https://console.anthropic.com. Se cobra por uso y es independiente del plan de claude.ai.
   - Opcionales: `CLAUDE_MODEL` (predeterminado `claude-sonnet-5-5`), `SECOP_APP_TOKEN`, `IA_PARA_TODOS`, `OPORTUNIDADES_IA_POR_CORRIDA`, `OPORTUNIDADES_VENTANA_DIAS`.
   - `CRON_SECRET` hoy solo existe en Production; los correos usan `SMTP_*`, que ya están configurados.
2. **GitHub → Settings → Secrets and variables → Actions → New repository secret**: `CRON_SECRET` con el mismo valor que en Vercel.
3. Desplegar. Las tablas `oportunidades_secop`, `oportunidades_config` y `oportunidades_vistas` se crean solas al arrancar (`lib/esquema.ts`).
4. Entrar como administrador al módulo y pulsar «Revisar SECOP ahora» para la primera carga (trae 7 días y no envía correos de "nuevos").

## API

| Método | Ruta | Acceso |
|--------|------|--------|
| `GET` | `/api/oportunidades?estado=abiertas\|todas&decision=&tipo=&departamento=&q=&pagina=` | admin |
| `GET` | `/api/oportunidades/avisos` | admin |
| `POST` | `/api/oportunidades/visto` | admin |
| `GET` · `PATCH` | `/api/oportunidades/configuracion` | admin |
| `POST` | `/api/oportunidades/sincronizar` | admin |
| `PATCH` | `/api/oportunidades/:id/decision` | admin |
| `POST` | `/api/oportunidades/:id/analizar` | admin (IA) |

## Archivos

- Backend: `lib/secop.ts`, `oportunidades/` (modelos, repositorio, servicio, correos, contexto), `routes/oportunidades.ts`, rutas nuevas en `routes/cron.ts`, Claude en `ia/cliente.ts`, acceso solo admin en `routes/ia.ts`.
- Frontend: `features/oportunidades/` (vista, modal de filtros y precarga de proyecto), sección SECOP en `layout/NotificationsMenu.tsx`, asistente en `components/AsistenteIA.tsx`.
