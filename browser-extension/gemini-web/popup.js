const message = (key) => chrome.i18n.getMessage(key) || key;
document.documentElement.lang = chrome.i18n.getUILanguage();
document.querySelectorAll("[data-message]").forEach((node) => {
  node.textContent = message(node.dataset.message);
});
const status = document.getElementById("status");
async function render() {
  const { bridgeStatus, pair } = await chrome.storage.local.get([
    "bridgeStatus",
    "pair",
  ]);
  const state = pair ? bridgeStatus?.state || "ready" : "unpaired";
  status.textContent =
    message("state_" + state.replaceAll("-", "_")) +
    (bridgeStatus?.at
      ? " · " + new Date(bridgeStatus.at).toLocaleTimeString()
      : "");
  document.getElementById("disconnect").disabled = !pair;
}
document
  .getElementById("pair-form")
  .addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = document.getElementById("pair");
    button.disabled = true;
    try {
      const result = await chrome.runtime.sendMessage({
        type: "pair",
        code: document.getElementById("code").value.trim(),
        profile: document.getElementById("profile").value.trim(),
      });
      if (!result?.ok) {
        status.textContent = message("pair_error");
        return;
      }
      document.getElementById("code").value = "";
      await render();
    } catch {
      status.textContent = message("pair_error");
    } finally {
      button.disabled = false;
    }
  });
document.getElementById("disconnect").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "disconnect" });
  await render();
});
chrome.storage.onChanged.addListener(() => void render());
void render();
