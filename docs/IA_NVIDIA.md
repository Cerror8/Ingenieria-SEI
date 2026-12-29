# IA de NVIDIA en la plataforma

La plataforma usa la API de NVIDIA (compatible con OpenAI Chat Completions) para dos funciones:

1. **Asistente IA** — botón flotante "Asistente IA" en todas las pantallas.
   - Dentro de un proyecto responde con los datos de ese proyecto: contrato, fechas, valores
     (negociación, ejecución, alerta), avance físico y presupuestal, avance EDT por fase,
     actividades vencidas, tareas abiertas, indicadores, desembolsos/actas e informes recientes.
   - Fuera de un proyecto responde con el resumen de todos los proyectos.
2. **Borradores de informe** — en *Área proyectos → Informes*:
   - **Redactar con IA** en el informe semanal: llena el campo de actividades. Lo que ya se haya
     escrito se envía como notas para que la IA lo incluya. El ingeniero revisa y guarda.
   - **Borradores con IA → Informe mensual / Informe ejecutivo**: genera el texto del mes elegido
     (o de los últimos 30 días para el ejecutivo) con botón *Copiar*.

La IA solo recibe cifras y textos del proyecto; no recibe datos de usuarios, contraseñas ni archivos.
Cada borrador queda registrado en la auditoría.

## Configuración

| Variable | Obligatoria | Uso |
|---|---|---|
| `NVIDIA_API_KEY` | Sí (en Vercel) | Clave `nvapi-…` de build.nvidia.com |
| `NVIDIA_MODEL` | No | Modelo. Por defecto `nvidia/nemotron-3.5-super-vl-120b-a12b` (el mismo del gateway) |
| `NVIDIA_BASE_URL` | No | Por defecto `https://integrate.api.nvidia.com/v1` |
| `NVIDIA_TIMEOUT_MS` | No | Por defecto 50000 (Vercel corta la función a los 60 s) |

- **Local:** si `NVIDIA_API_KEY` no está en `backend/.env`, el backend lee el mismo archivo secreto del
  gateway: `~/.config/nvidia/agent.env` (o la ruta de `NVIDIA_SECRET_FILE`). No hace falta copiar la clave.
- **Vercel:** agrega `NVIDIA_API_KEY` en *Project → Settings → Environment Variables* (Production y
  Preview, tipo *Sensitive*) y vuelve a desplegar.

## Endpoints

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/ia/estado` | `{ configurada, proveedor, modelo }` |
| POST | `/api/ia/chat` | `{ proyectoId?, mensajes: [{ role, content }] }` → `{ respuesta, modelo }` |
| POST | `/api/ia/informe` | `{ proyectoId, tipo: Semanal\|Mensual\|Ejecutivo, desde, hasta, notas? }` → `{ contenido, modelo }` |

Todos requieren sesión. Hay un límite de 40 consultas cada 10 minutos por usuario.

## Gateway local (tools/nvidia-gateway)

El gateway sigue disponible para conectar herramientas tipo Codex en `http://127.0.0.1:4040/v1`.
La plataforma **no** depende de él: el backend llama directo a NVIDIA.

## Código

- `backend/src/ia/cliente.ts` — llamada a NVIDIA, manejo de errores y límite de tiempo.
- `backend/src/ia/contexto.ts` — arma el contexto con datos de la base.
- `backend/src/ia/servicio.ts` — instrucciones del asistente y de cada tipo de informe.
- `backend/src/routes/ia.ts` — rutas y límite de uso.
- `frontend/src/app/components/AsistenteIA.tsx` — panel del asistente.
- `frontend/src/app/features/informes/InformesView.tsx` — botones de borrador.
