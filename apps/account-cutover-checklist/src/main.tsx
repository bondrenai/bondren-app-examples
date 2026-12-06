import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BondrenAppProvider } from "@bondren/apps-sdk";
import { App } from "./App";
import "./styles.css";

const root = document.getElementById("root");
if (!root) {
  throw new Error("Bondren app root element is missing");
}

createRoot(root).render(
  <StrictMode>
    {/* autoHeight defaults to true so embedded frames report exact height via bondren:resize */}
    <BondrenAppProvider>
      <App />
    </BondrenAppProvider>
  </StrictMode>,
);
