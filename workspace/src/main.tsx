import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { boot } from "./data/store";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/chat.css";
import "./styles/tickets.css";
import "./styles/people.css";
import "./styles/meet.css";

boot();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
