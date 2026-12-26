import { showStatus } from "./status.js";

for (const button of document.querySelectorAll("button[data-shop]")) {
  const { shop } = button.dataset;
  showStatus(shop, document.getElementById(`status-${shop}`));
  button.addEventListener("click", async () => {
    const { settings } = await chrome.storage.local.get("settings");
    if (!settings) {
      await chrome.runtime.openOptionsPage();
      return;
    }
    button.disabled = true;
    await chrome.runtime.sendMessage({ connect: shop });
    button.disabled = false;
  });
}
