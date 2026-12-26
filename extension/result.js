import { showStatus } from "./status.js";

if (location.search === "?code") {
  document.getElementById("manual").hidden = false;
  const button = document.getElementById("copy");
  button.addEventListener("click", async () => {
    const { lidlCode } = await chrome.storage.session.get("lidlCode");
    await navigator.clipboard.writeText(lidlCode ?? "");
    button.textContent = lidlCode ? "Скопировано" : "Код устарел, войдите ещё раз";
  });
} else {
  showStatus("lidl", document.getElementById("status"));
}
