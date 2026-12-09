"use client";

import { useEffect } from "react";

export function ReleaseReporter({ commitSha, platformOrigin }: { commitSha: string; platformOrigin: string }) {
  useEffect(() => {
    if (window.parent === window || !platformOrigin) return;
    let origin: string;
    try {
      const url = new URL(platformOrigin);
      if (url.protocol !== "https:" || url.origin !== platformOrigin) return;
      origin = url.origin;
    } catch { return; }
    const report = () => window.parent.postMessage({ type: "app-release:ready", commitSha }, origin);
    report();
    // Repeat briefly so the parent can install its listener after iframe mount.
    const timer = setInterval(report, 1000);
    const stop = setTimeout(() => clearInterval(timer), 10000);
    return () => { clearInterval(timer); clearTimeout(stop); };
  }, [commitSha, platformOrigin]);
  return null;
}
