import React from "react";
import { createRoot } from "react-dom/client";
import App from "./ui/App.js";

const el = document.getElementById("root");
if (!el) throw new Error("missing #root mount");
createRoot(el).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
