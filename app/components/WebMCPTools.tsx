"use client";

import { useEffect } from "react";

export function WebMCPTools() {
  useEffect(() => {
    const context = document.modelContext;
    if (!context) {
      console.warn("[WebMCP] A supported browser and a secure context are required.");
      return;
    }
    const registration = new AbortController();
    void context.registerTool({
      name: "get_app_info",
      description: "读取当前应用页面的标题和路径，不修改应用状态。",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true },
      execute: () => ({ title: document.title, pathname: window.location.pathname }),
    }, { signal: registration.signal }).catch(error => {
      if (!registration.signal.aborted) console.error("[WebMCP] Failed to register application tools:", error);
    });
    return () => registration.abort();
  }, []);
  return null;
}
