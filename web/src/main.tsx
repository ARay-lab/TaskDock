import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AgentboardViewer } from "./AgentboardViewer";
import { getTaskboardMetadata } from "./api";
import "./styles.css";

async function main() {
  const metadata = await getTaskboardMetadata().catch(() => undefined);
  const realtime = metadata?.realtime;
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <AgentboardViewer pollIntervalMs={realtime?.transport === "poll" ? realtime.intervalMs : undefined} />
    </StrictMode>,
  );
}

void main();
