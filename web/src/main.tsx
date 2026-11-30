import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { AgentboardViewer } from "./AgentboardViewer";
import { getTaskboardMetadata } from "./api";
import { resolveTaskboardLanguage, TaskboardLanguageProvider, type TaskboardLanguage } from "./i18n";
import "./styles.css";

const languagePreferenceKey = "taskdock.language";

function TaskdockApp({ pollIntervalMs }: { pollIntervalMs?: number }) {
  const [language, setLanguage] = useState(() =>
    resolveTaskboardLanguage(localStorage.getItem(languagePreferenceKey) ?? navigator.language),
  );

  useEffect(() => {
    document.documentElement.lang = language === "zh" ? "zh-CN" : "en";
  }, [language]);

  function changeLanguage(next: TaskboardLanguage) {
    localStorage.setItem(languagePreferenceKey, next);
    setLanguage(next);
  }

  return <TaskboardLanguageProvider language={language}>
    <AgentboardViewer pollIntervalMs={pollIntervalMs} onLanguageChange={changeLanguage} />
  </TaskboardLanguageProvider>;
}

async function main() {
  const metadata = await getTaskboardMetadata().catch(() => undefined);
  const realtime = metadata?.realtime;
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <TaskdockApp pollIntervalMs={realtime?.transport === "poll" ? realtime.intervalMs : undefined} />
    </StrictMode>,
  );
}

void main();
