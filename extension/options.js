const form = document.getElementById("form");
const result = document.getElementById("result");

const show = (state, text) => {
  result.dataset.state = state;
  result.textContent = text;
};

const { settings } = await chrome.storage.local.get("settings");
if (settings) {
  form.endpoint.value = settings.endpoint;
  form.apiKey.value = settings.apiKey;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const url = new URL(form.endpoint.value.trim());
  const local = ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.protocol !== "https:" && !local) {
    show("error", "Нужен адрес, который начинается с https://");
    return;
  }
  // Must stay the first await: Chrome only asks while the click is fresh.
  // Match patterns carry no port, so the port is left out.
  const granted = await chrome.permissions.request({ origins: [`${url.protocol}//${url.hostname}/*`] });
  if (!granted) {
    show("error", "Без доступа к этому адресу расширение не сможет передать вход");
    return;
  }
  await chrome.storage.local.set({ settings: { endpoint: url.href, apiKey: form.apiKey.value.trim() } });
  show("ok", "Сохранено. Теперь нажмите на значок расширения и подключите магазин.");
});
