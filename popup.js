document.getElementById("export").addEventListener("click", () => {
  chrome.runtime.sendMessage({ action: "EXPORT_JIRA_BOARD" });
});
