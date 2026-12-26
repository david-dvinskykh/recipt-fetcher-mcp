// Lidl finishes its login by redirecting to com.lidlplus.app://callback?code=…
// Chrome drops that redirect without showing it, so the code is read here from
// the response header. Allegro's session cookie is HttpOnly, so it is read
// through the cookies API. Both go straight to the user's own receipts server.

import {
  ALLEGRO_COOKIES, ALLEGRO_COOKIE_URLS, ALLEGRO_LOGIN, LIDL_CALLBACK, LIDL_MATCH,
} from "./config.js";
import { callTool } from "./mcp.js";

const ALLEGRO_ALARM = "allegro-sync";
const ALLEGRO_CHANGED_ALARM = "allegro-changed";
const SYNC_MINUTES = 360;

const loadSettings = async () => {
  const { settings } = await chrome.storage.local.get("settings");
  return settings?.endpoint && settings?.apiKey ? settings : undefined;
};

const setStatus = async (shop, state, message) => {
  await chrome.storage.local.set({ [`status_${shop}`]: { state, message, at: Date.now() } });
};

const describeError = (error) =>
  error instanceof TypeError ? "Нет связи с MetaMCP. Проверьте адрес и доступ в настройках расширения" : error.message;

async function login(provider, fields, continuation) {
  const settings = await loadSettings();
  if (!settings) throw new Error("Сначала укажите адрес MetaMCP и ключ в настройках расширения");
  return callTool(settings, "receipts_login", {
    provider,
    fields,
    ...(continuation && { continuation }),
  });
}

// --- Lidl Plus ---

async function connectLidl() {
  await setStatus("lidl", "busy", "Открываю вход…");
  const { connect } = await login("lidl", {});
  if (!connect?.redirect?.url || !connect?.next?.continuation) {
    throw new Error("Сервер чеков не прислал адрес входа в Lidl");
  }
  const tab = await chrome.tabs.create({ url: "about:blank" });
  await chrome.storage.session.set({
    lidlPending: { tabId: tab.id, continuation: connect.next.continuation },
  });
  await chrome.tabs.update(tab.id, { url: connect.redirect.url });
  await setStatus("lidl", "busy", "Войдите в Lidl Plus в открытой вкладке");
}

async function handleLidlCallback(tabId, location) {
  const params = new URL(location).searchParams;
  const code = params.get("code");
  const { lidlPending } = await chrome.storage.session.get("lidlPending");
  const ours = lidlPending?.tabId === tabId;

  // A login started from MetaMCP's own Connect form: only that form holds the
  // matching continuation, so the code is shown for pasting there.
  if (code && !ours) await chrome.storage.session.set({ lidlCode: code });
  if (code && ours) await setStatus("lidl", "busy", "Передаю вход серверу чеков…");
  if (tabId >= 0) {
    const page = code && !ours ? "result.html?code" : "result.html";
    await chrome.tabs.update(tabId, { url: chrome.runtime.getURL(page) });
  }

  if (!code) {
    await setStatus("lidl", "error", `Lidl не завершил вход: ${params.get("error") ?? "нет кода"}`);
    return;
  }
  if (!ours) return;
  await chrome.storage.session.remove("lidlPending");
  try {
    const result = await login("lidl", { code }, lidlPending.continuation);
    await setStatus("lidl", result.ok ? "ok" : "error", result.message);
  } catch (error) {
    await setStatus("lidl", "error", describeError(error));
  }
}

chrome.webRequest.onHeadersReceived.addListener(
  (details) => {
    const location = details.responseHeaders?.find((h) => h.name.toLowerCase() === "location")?.value;
    if (location?.startsWith(LIDL_CALLBACK)) handleLidlCallback(details.tabId, location);
  },
  { urls: [LIDL_MATCH], types: ["main_frame", "sub_frame", "xmlhttprequest"] },
  ["responseHeaders"],
);

// --- Allegro ---

async function readAllegroCookie() {
  const found = new Map();
  for (const url of ALLEGRO_COOKIE_URLS) {
    for (const cookie of await chrome.cookies.getAll({ url })) {
      if (ALLEGRO_COOKIES.includes(cookie.name)) found.set(cookie.name, cookie.value);
    }
  }
  if (!found.has(ALLEGRO_COOKIES[0])) return undefined;
  return [...found].map(([name, value]) => `${name}=${value}`).join("; ");
}

async function syncAllegro() {
  const cookie = await readAllegroCookie();
  if (!cookie) {
    await setStatus("allegro", "error", "Вы не вошли в Allegro в этом браузере");
    return false;
  }
  await setStatus("allegro", "busy", "Передаю вход серверу чеков…");
  const result = await login("allegro", { cookie });
  await setStatus("allegro", result.ok ? "ok" : "error", result.message);
  return result.ok;
}

async function connectAllegro() {
  // From now on the session is kept fresh on the server without the user.
  await chrome.storage.local.set({ allegroEnabled: true });
  await chrome.alarms.create(ALLEGRO_ALARM, { periodInMinutes: SYNC_MINUTES });
  if (!(await syncAllegro())) await chrome.tabs.create({ url: ALLEGRO_LOGIN });
}

chrome.cookies.onChanged.addListener(async ({ cookie, removed }) => {
  if (removed || cookie.name !== ALLEGRO_COOKIES[0]) return;
  if (!ALLEGRO_COOKIE_URLS.some((url) => new URL(url).hostname.endsWith(cookie.domain.replace(/^\./, "")))) return;
  const { allegroEnabled } = await chrome.storage.local.get("allegroEnabled");
  // One delayed run covers the burst of cookie writes a login makes.
  if (allegroEnabled) await chrome.alarms.create(ALLEGRO_CHANGED_ALARM, { delayInMinutes: 0.5 });
});

chrome.alarms.onAlarm.addListener(async ({ name }) => {
  if (name !== ALLEGRO_ALARM && name !== ALLEGRO_CHANGED_ALARM) return;
  try {
    await syncAllegro();
  } catch (error) {
    await setStatus("allegro", "error", describeError(error));
  }
});

// --- Popup ---

const actions = { lidl: connectLidl, allegro: connectAllegro };

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const action = actions[message.connect];
  if (!action) return false;
  (async () => {
    try {
      await action();
    } catch (error) {
      await setStatus(message.connect, "error", describeError(error));
    }
    sendResponse({});
  })();
  return true;
});
