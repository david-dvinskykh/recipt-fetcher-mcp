// Shows a shop's latest status and keeps it current while the page is open.
export async function showStatus(shop, element) {
  const key = `status_${shop}`;
  const render = (status) => {
    element.dataset.state = status?.state ?? "";
    const time = status && new Date(status.at).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" });
    element.textContent = status ? `${status.message} (${time})` : "Не подключено";
  };
  chrome.storage.local.onChanged.addListener((changes) => {
    if (changes[key]) render(changes[key].newValue);
  });
  render((await chrome.storage.local.get(key))[key]);
}
