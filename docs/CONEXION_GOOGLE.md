# Conexión con Google (Calendar y Gmail)

Cada usuario puede conectar **su propia** cuenta de Google desde **Mi perfil → Conexión con Google**.
Así ve sus próximos eventos y sus correos recientes dentro de SE Ingeniería SAS y puede crear eventos en su Google Calendar.
Es independiente del inicio de sesión: se entra a la plataforma como siempre.

## 1. Google Cloud (una sola vez, la hace el administrador)

1. Entra a https://console.cloud.google.com y crea o elige el proyecto (puede ser el mismo del login con Google).
2. **APIs y servicios → Biblioteca**: habilita **Google Calendar API** y **Gmail API**.
3. **Pantalla de consentimiento OAuth** (Google Auth Platform → Branding / Audience / Data access):
   - Nombre de la app: `SE Ingeniería SAS`, correo de soporte y logo.
   - En *Data access* agrega los permisos: `.../auth/calendar.events` y `.../auth/gmail.readonly`.
   - En *Audience*: si la empresa usa Google Workspace elige **Interno**. Si son cuentas @gmail.com elige **Externo**
     y, mientras la app está en modo *Prueba*, agrega a cada usuario en **Usuarios de prueba** (máximo 100).
     En modo Prueba Google vence la conexión cada 7 días; para que no venza hay que publicar la app
     (Gmail de solo lectura pide la verificación de Google).
4. **Clientes / Credenciales → el cliente OAuth web** que ya usa el login. En **URI de redirección autorizados** agrega:
   - Producción: `https://<tu-dominio>/api/google/callback`
   - Local: `http://localhost:4000/api/google/callback`

## 2. Variables en Vercel (Settings → Environment Variables)

| Variable | Valor |
|---|---|
| `GOOGLE_CLIENT_ID` | ya existe si el login con Google funciona |
| `GOOGLE_CLIENT_SECRET` | ya existe si el login con Google funciona |
| `GOOGLE_TOKENS_KEY` | una frase larga y aleatoria (mínimo 16 caracteres). Márcala como *Sensitive*. **No la cambies después**: si cambia, todos deben volver a conectar. |
| `GOOGLE_CONEXION_REDIRECT_URI` | opcional; `https://<tu-dominio>/api/google/callback`. Si no se pone, se deduce de `GOOGLE_REDIRECT_URI`. |

Después de guardarlas, vuelve a desplegar (Deployments → Redeploy).

## 3. Uso

- Mi perfil → **Conectar mi Google** → elegir la cuenta → aceptar los permisos.
- Se ven los eventos de los próximos 14 días y los últimos correos; **Nuevo evento** lo crea en Google Calendar.
- **Desconectar** borra el permiso guardado y lo revoca en Google.

## Seguridad

- El permiso permanente (refresh token) se guarda **cifrado** (AES-256-GCM) en la tabla `conexiones_google`.
- Gmail es solo lectura: la plataforma no envía ni borra correos.
- Los usuarios externos no tienen esta opción.
