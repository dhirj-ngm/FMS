// TV dashboard entry point — built in step 4. The operator terminal is the
// entry point in use today; this exists so the two-entry-point build is wired
// up from the start rather than retrofitted.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <p style={{ fontFamily: "system-ui", padding: 24 }}>Dashboard coming in step 4.</p>
  </StrictMode>,
);
