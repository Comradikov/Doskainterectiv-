import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter/index.css";
import { App } from "./App";
import "./library.css";
// Route changes are announced only after an open editor can keep its draft.
window.addEventListener("hashchange", (change) => {
  const before = new CustomEvent("library-before-navigate", {
    cancelable: true,
    detail: change.newURL,
  });
  if (!window.dispatchEvent(before)) {
    history.pushState(null, "", change.oldURL);
    return;
  }
  window.dispatchEvent(new Event("library-navigate"));
});
createRoot(document.getElementById("root")!).render(<App />);
