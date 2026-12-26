// Minimal MCP client over streamable HTTP: just enough to call one tool.

const PROTOCOL_VERSION = "2025-06-18";
const TIMEOUT_MS = 60_000;

/** Returns the reply with the given id from a JSON or an event-stream body. */
export function parseReply(contentType, body, id) {
  const messages = [];
  if (contentType.includes("text/event-stream")) {
    for (const event of body.split(/\r?\n\r?\n/)) {
      const data = event
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");
      if (data) messages.push(JSON.parse(data));
    }
  } else if (body) {
    messages.push(...[JSON.parse(body)].flat());
  }
  return messages.find((message) => message.id === id);
}

/** MetaMCP prefixes tool names with the server's name, so match by suffix. */
export function findTool(tools, name) {
  const match = tools.find((tool) => tool.name === name || tool.name.endsWith(`__${name}`));
  return match?.name;
}

/** Unwraps a tool result into the object the tool returned. */
export function toolOutput(result) {
  const text = (result.content ?? []).map((part) => part.text ?? "").join("\n").trim();
  if (result.isError) throw new Error(text || "Сервер чеков вернул ошибку без описания");
  if (result.structuredContent) return result.structuredContent;
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("Сервер чеков ответил в незнакомом формате");
  }
}

/** Opens a session, calls one tool and closes the session. */
export async function callTool({ endpoint, apiKey }, name, args) {
  let session;
  let protocol;
  let nextId = 1;

  const send = async (method, payload) => {
    const response = await fetch(endpoint, {
      method,
      credentials: "omit",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "X-API-Key": apiKey,
        ...(session && { "Mcp-Session-Id": session }),
        ...(protocol && { "MCP-Protocol-Version": protocol }),
      },
      body: payload && JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 401 || response.status === 403) {
      throw new Error("MetaMCP не принял ключ. Проверьте адрес и ключ в настройках расширения");
    }
    if (!response.ok) throw new Error(`MetaMCP ответил ошибкой ${response.status}`);
    return response;
  };

  const request = async (method, params) => {
    const id = nextId++;
    const response = await send("POST", { jsonrpc: "2.0", id, method, params });
    session ??= response.headers.get("mcp-session-id") ?? undefined;
    const reply = parseReply(response.headers.get("content-type") ?? "", await response.text(), id);
    if (!reply) throw new Error("MetaMCP не прислал ответ. Проверьте адрес в настройках расширения");
    if (reply.error) throw new Error(reply.error.message);
    return reply.result;
  };

  try {
    const hello = await request("initialize", {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "receipts-login-extension", version: "1.0.0" },
    });
    protocol = hello.protocolVersion;
    await send("POST", { jsonrpc: "2.0", method: "notifications/initialized" });

    let tool;
    let cursor;
    do {
      const page = await request("tools/list", cursor ? { cursor } : {});
      tool = findTool(page.tools, name);
      cursor = page.nextCursor;
    } while (!tool && cursor);
    if (!tool) throw new Error("По этому адресу нет сервера чеков. Проверьте адрес в настройках расширения");

    return toolOutput(await request("tools/call", { name: tool, arguments: args }));
  } finally {
    if (session) {
      try {
        await send("DELETE");
      } catch {
        // The server drops idle sessions by itself.
      }
    }
  }
}
