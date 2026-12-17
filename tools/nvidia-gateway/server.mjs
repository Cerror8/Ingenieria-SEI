import { createServer } from "node:http";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

const MODEL = "nvidia/nemotron-3.5-super-vl-120b-a12b";
const UPSTREAM = "https://integrate.api.nvidia.com/v1/chat/completions";
const PORT = Number(process.env.NVIDIA_GATEWAY_PORT ?? 4040);
const HOST = "127.0.0.1";
const SECRET_FILE = process.env.NVIDIA_SECRET_FILE ?? path.join(homedir(), ".config", "nvidia", "agent.env");
const MAX_BODY = 12 * 1024 * 1024;

function parseEnv(text) {
  const values = new Map();
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*(NVIDIA_API_KEY|NVIDIA_GATEWAY_API_KEY)\s*=\s*(.*?)\s*$/);
    if (!match) continue;
    const value = match[2].replace(/^(['"])(.*)\1$/, "$2").trim();
    values.set(match[1], [...(values.get(match[1]) ?? []), value]);
  }
  return values;
}

function credential(values, name) {
  const entries = values.get(name) ?? [];
  if (entries.length !== 1 || !entries[0] || /<.*>|YOUR_API_KEY|PLACEHOLDER/i.test(entries[0])) {
    throw new Error(`${name} debe tener una sola entrada, no vacía y sin placeholder en ${SECRET_FILE}`);
  }
  return entries[0];
}

function authorizationMatches(header, expected) {
  const supplied = header?.match(/^Bearer\s+(.+)$/i)?.[1] ?? "";
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function body(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error("La solicitud supera 12 MB"), { status: 413 }));
        req.destroy();
      } else chunks.push(chunk);
    });
    req.on("end", () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); }
      catch { reject(Object.assign(new Error("JSON inválido"), { status: 400 })); }
    });
    req.on("error", reject);
  });
}

function textoDeContenido(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.filter((part) => part?.type === "input_text" || part?.type === "output_text" || part?.type === "text")
    .map((part) => part.text ?? "").join("\n");
}

function mensajesDeEntrada(input, instructions) {
  const mensajes = [];
  if (instructions) mensajes.push({ role: "system", content: instructions });
  if (typeof input === "string") {
    mensajes.push({ role: "user", content: input });
    return mensajes;
  }
  if (!Array.isArray(input)) throw Object.assign(new Error("input debe ser texto o una lista de elementos Responses"), { status: 400 });

  for (const item of input) {
    if (!item || typeof item !== "object") continue;
    if (item.type === "message" || item.role) {
      const role = ["system", "developer", "user", "assistant"].includes(item.role) ? item.role : "user";
      const content = Array.isArray(item.content)
        ? item.content.flatMap((part) => {
            if (part?.type === "input_image") {
              const url = part.image_url?.url ?? part.image_url;
              return url ? [{ type: "image_url", image_url: { url, detail: part.image_url?.detail ?? "auto" } }] : [];
            }
            if (part?.type === "input_text" || part?.type === "output_text" || part?.type === "text") {
              return [{ type: "text", text: part.text ?? "" }];
            }
            return [];
          })
        : textoDeContenido(item.content);
      if (typeof content === "string" || content.length) mensajes.push({ role, content });
      continue;
    }
    if (item.type === "function_call_output") {
      mensajes.push({ role: "tool", tool_call_id: item.call_id, content: typeof item.output === "string" ? item.output : JSON.stringify(item.output) });
      continue;
    }
    if (item.type === "function_call") {
      mensajes.push({ role: "assistant", content: null, tool_calls: [{
        id: item.call_id ?? item.id ?? `call_${randomUUID()}`,
        type: "function",
        function: { name: item.name, arguments: typeof item.arguments === "string" ? item.arguments : JSON.stringify(item.arguments ?? {}) },
      }] });
    }
  }
  return mensajes;
}

function herramientasDeEntrada(tools) {
  if (!Array.isArray(tools)) return undefined;
  const salida = tools.flatMap((tool) => {
    if (tool?.type === "function") {
      const fn = tool.function ?? tool;
      return [{ type: "function", function: {
        name: fn.name,
        description: fn.description,
        parameters: fn.parameters ?? { type: "object", properties: {} },
        ...(fn.strict === undefined ? {} : { strict: fn.strict }),
      } }];
    }
    if (tool?.type === "web_search_preview") return [{ type: "web_search", web_search: {} }];
    return [];
  });
  return salida.length ? salida : undefined;
}

function eleccionDeHerramienta(choice) {
  if (typeof choice === "string") return ["auto", "none", "required"].includes(choice) ? choice : "auto";
  if (choice?.type === "function" && choice.name) return { type: "function", function: { name: choice.name } };
  return "auto";
}

function respuestaResponses(chat, requestModel) {
  const choice = chat.choices?.[0];
  if (!choice?.message) throw new Error("NVIDIA devolvió una respuesta vacía");
  const message = choice.message;
  const output = [];
  let outputText = "";
  if (typeof message.content === "string" && message.content) {
    outputText = message.content;
    output.push({
      id: `msg_${randomUUID()}`, type: "message", role: "assistant", status: "completed",
      content: [{ type: "output_text", text: outputText, annotations: [] }],
    });
  }
  for (const call of message.tool_calls ?? []) {
    output.push({
      id: call.id ?? `fc_${randomUUID()}`, type: "function_call", call_id: call.id ?? `call_${randomUUID()}`,
      name: call.function?.name ?? "", arguments: call.function?.arguments ?? "{}", status: "completed",
    });
  }
  const usage = chat.usage ?? {};
  const inputTokens = usage.prompt_tokens ?? 0;
  const outputTokens = usage.completion_tokens ?? 0;
  return {
    id: `resp_${randomUUID()}`, object: "response", created_at: Math.floor(Date.now() / 1000),
    status: "completed", error: null, incomplete_details: null, instructions: null,
    max_output_tokens: null, model: requestModel, output, parallel_tool_calls: true,
    previous_response_id: null, reasoning: { effort: null, summary: null }, store: false,
    temperature: null, text: { format: { type: "text" }, verbosity: "medium" }, tool_choice: "auto",
    tools: [], top_p: null, truncation: "disabled", usage: {
      input_tokens: inputTokens, input_tokens_details: { cached_tokens: usage.prompt_tokens_details?.cached_tokens ?? 0 },
      output_tokens: outputTokens, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: usage.total_tokens ?? inputTokens + outputTokens,
    }, output_text: outputText,
  };
}

function event(res, name, data) {
  res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
}

function enviarSse(res, response) {
  event(res, "response.created", { type: "response.created", response: { ...response, status: "in_progress", output: [] } });
  event(res, "response.in_progress", { type: "response.in_progress", response: { ...response, status: "in_progress", output: [] } });
  response.output.forEach((item, index) => {
    event(res, "response.output_item.added", { type: "response.output_item.added", output_index: index, item: { ...item, status: "in_progress" } });
    if (item.type === "message") {
      event(res, "response.content_part.added", { type: "response.content_part.added", item_id: item.id, output_index: index, content_index: 0, part: { type: "output_text", text: "", annotations: [] } });
      const delta = item.content[0]?.text ?? "";
      if (delta) event(res, "response.output_text.delta", { type: "response.output_text.delta", item_id: item.id, output_index: index, content_index: 0, delta });
      event(res, "response.output_text.done", { type: "response.output_text.done", item_id: item.id, output_index: index, content_index: 0, text: delta });
    } else {
      event(res, "response.function_call_arguments.delta", { type: "response.function_call_arguments.delta", item_id: item.id, output_index: index, delta: item.arguments });
      event(res, "response.function_call_arguments.done", { type: "response.function_call_arguments.done", item_id: item.id, output_index: index, arguments: item.arguments });
    }
    event(res, "response.output_item.done", { type: "response.output_item.done", output_index: index, item });
  });
  event(res, "response.completed", { type: "response.completed", response });
  res.end("data: [DONE]\n\n");
}

function responder(res, status, data) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(data));
}

async function main() {
  let raw;
  try { raw = await readFile(SECRET_FILE, "utf8"); }
  catch { throw new Error(`No se pudo leer el archivo secreto local ${SECRET_FILE}`); }
  const env = parseEnv(raw);
  const nvidiaKey = credential(env, "NVIDIA_API_KEY");
  const gatewayKey = credential(env, "NVIDIA_GATEWAY_API_KEY");

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://${HOST}:${PORT}`);
    if (req.method === "GET" && url.pathname === "/health") return responder(res, 200, { ok: true });
    if (!authorizationMatches(req.headers.authorization, gatewayKey)) return responder(res, 401, { error: { message: "Autenticación requerida", type: "authentication_error" } });
    if (req.method === "GET" && url.pathname === "/v1/models") {
      return responder(res, 200, { object: "list", data: [{ id: MODEL, object: "model", created: 0, owned_by: "nvidia" }] });
    }
    if (req.method !== "POST" || url.pathname !== "/v1/responses") return responder(res, 404, { error: { message: "Ruta no encontrada", type: "not_found" } });

    try {
      const input = await body(req);
      const requestModel = input.model ?? MODEL;
      if (requestModel !== MODEL) return responder(res, 400, { error: { message: `Modelo permitido: ${MODEL}`, type: "invalid_request_error" } });
      if (input.previous_response_id) return responder(res, 400, { error: { message: "Envía el historial completo en input; previous_response_id no está habilitado en este gateway local", type: "invalid_request_error" } });
      const chatRequest = {
        model: MODEL,
        messages: mensajesDeEntrada(input.input ?? [], input.instructions),
        stream: false,
        ...(input.max_output_tokens ? { max_tokens: input.max_output_tokens } : {}),
        ...(input.temperature === null || input.temperature === undefined ? {} : { temperature: input.temperature }),
        ...(input.top_p === null || input.top_p === undefined ? {} : { top_p: input.top_p }),
        ...(input.tool_choice ? { tool_choice: eleccionDeHerramienta(input.tool_choice) } : {}),
      };
      const tools = herramientasDeEntrada(input.tools);
      if (tools) chatRequest.tools = tools;

      const upstream = await fetch(UPSTREAM, {
        method: "POST",
        headers: { authorization: `Bearer ${nvidiaKey}`, "content-type": "application/json" },
        body: JSON.stringify(chatRequest),
        signal: AbortSignal.timeout(240_000),
      });
      const result = await upstream.json().catch(() => ({}));
      if (!upstream.ok) return responder(res, upstream.status, { error: { message: result.error?.message ?? "El proveedor NVIDIA rechazó la solicitud", type: "upstream_error", code: result.error?.code } });
      const response = respuestaResponses(result, requestModel);
      if (input.stream) {
        res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", connection: "keep-alive" });
        return enviarSse(res, response);
      }
      return responder(res, 200, response);
    } catch (error) {
      if (res.headersSent) return res.end();
      return responder(res, error.status ?? 502, { error: { message: error.message ?? "Error del gateway", type: "gateway_error" } });
    }
  });

  server.listen(PORT, HOST, () => {
    process.stdout.write(`Gateway Responses activo en http://${HOST}:${PORT}/v1 (sin mostrar secretos)\n`);
  });
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
