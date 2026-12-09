import type { Metadata } from "next";
import { env } from "cloudflare:workers";
import { ReleaseReporter } from "./components/ReleaseReporter";
import "./globals.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Webapp Demo",
  description: "A full-stack application developed with CreatorWeave and released by Cloudflare.",
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="zh-CN"><body>{children}<ReleaseReporter commitSha={env.RELEASE_COMMIT_SHA} platformOrigin={env.PLATFORM_ORIGIN} /></body></html>;
}
