import { createRoot } from "react-dom/client";
import { VaultApp } from "../src/ui/App";
import "../app/globals.css";
import { installPhoneBack } from "../src/client/phoneBack";

const apiBase = import.meta.env.VITE_API_BASE_URL || "";
if (apiBase) window.__PM169_CONFIG__ = { apiBase };

// Keep the field being typed in above the keyboard.
window.addEventListener("keyboardDidShow", () => {
  const field = document.activeElement;
  if (field instanceof HTMLElement && field.matches("input, textarea, select, [contenteditable]")) field.scrollIntoView({ block: "center" });
});

installPhoneBack(); // Android's back button closes the window on top instead of leaving the app

createRoot(document.getElementById("root")!).render(<VaultApp />);
