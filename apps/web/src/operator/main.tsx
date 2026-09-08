import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { setSurface } from "../shared/api";
import { App } from "./App";

// Declared before anything renders: every API call and the socket handshake
// carry it, which is what keeps this screen's session separate from the other.
setSurface("terminal");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
