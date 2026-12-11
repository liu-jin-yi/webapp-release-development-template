"use client";

import { useEffect } from "react";
// Business tool factories can receive useDataSync().mutateData from AppDataProvider.
// Reuse the page's business actions; do not independently write and forget to refresh views.

export function WebMCPTools({ platformOrigin }: { platformOrigin: string }) {
  useEffect(() => {
    const context = document.modelContext;
    if (!context) {
      console.warn("[WebMCP] A supported browser and a secure context are required.");
      return;
    }
    // Share tools only with the configured publishing platform. Never derive
    // this allowlist from a caller message, referrer, or an arbitrary parent.
    const exposedTo: string[] = [];
    try {
      const url = new URL(platformOrigin);
      if (url.protocol === "https:" && url.origin === platformOrigin) exposedTo.push(url.origin);
    } catch { /* Without a valid platform origin, tools stay same-origin only. */ }
    const registration = new AbortController();
    void context.registerTool({
      name: "get_app_info",
      description: "读取当前应用页面的标题和路径，不修改应用状态。",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true },
      execute: (_input, { signal }) => {
        signal.throwIfAborted();
        return { title: document.title, pathname: window.location.pathname };
      },
    }, { signal: registration.signal, exposedTo }).catch(error => {
      if (!registration.signal.aborted) console.error("[WebMCP] Failed to register application tools:", error);
    });
    return () => registration.abort();
  }, [platformOrigin]);
  return null;
}
