import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { configureApi } from "./api";
import { PreviewApp } from "./PreviewApp";
import "./preview.css";

configureApi({ base: "/preview-api", kind: "preview" });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PreviewApp />
  </StrictMode>,
);
