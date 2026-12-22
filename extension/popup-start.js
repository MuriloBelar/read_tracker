// Start before loading the UI modules. The worker owns the entire save, even if
// the popup disappears before its response arrives. Never resend on render.
{
  const params = new URLSearchParams(location.search);
  const tabId = Number(params.get("tabId"));
  const payload = params.has("tabId") && Number.isInteger(tabId) ? { tabId } : {};
  window.popupSaveRequest = chrome.runtime.sendMessage({ type: "saveCurrentTab", ...payload })
    .catch((error) => ({ error: error.message }));
}
