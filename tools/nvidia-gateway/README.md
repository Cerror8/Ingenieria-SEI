# Gateway local NVIDIA para Codex

El servicio expone `http://127.0.0.1:4040/v1` y traduce `/responses` a NVIDIA Chat Completions. Solo escucha en loopback y exige `NVIDIA_GATEWAY_API_KEY` en cada ruta `/v1`.

## Preparar el secreto

En el editor, crea `~/.config/nvidia/agent.env` con exactamente una entrada para cada nombre:

- `NVIDIA_API_KEY`
- `NVIDIA_GATEWAY_API_KEY`

Guarda las claves únicamente en ese archivo, fuera del repositorio. El gateway lee el archivo directamente al arrancar y nunca imprime sus valores. En Windows, `~` corresponde a la carpeta de usuario.

## Arranque

Desde la raíz del repositorio:

```powershell
npm run nvidia:gateway
```

La dirección base que usa Codex es `http://127.0.0.1:4040/v1`; la salud local se consulta en `http://127.0.0.1:4040/health`.

## Alcance

- Respuestas JSON y streaming SSE compatible a nivel de eventos, aunque el modelo se consulta sin streaming y los eventos se emiten al terminar la generación.
- Mensajes de texto, imágenes, herramientas `function`, y resultados de herramientas.
- Codex debe enviar el historial completo en `input`; `previous_response_id`, búsqueda web alojada y archivos remotos no se implementan.
- No expongas el puerto 4040 a la red. El servidor se enlaza solo a `127.0.0.1`.
