import type { Metadata } from "next";
import { env } from "cloudflare:workers";
import { ReleaseReporter } from "./components/ReleaseReporter";
import { WebMCPTools } from "./components/WebMCPTools";
import { AppDataProvider } from "./components/AppDataProvider";
import "./globals.css";
import { Figtree } from "next/font/google";
import { cn } from "@/lib/utils";
import { TooltipProvider } from "@/components/ui/tooltip";

const figtree = Figtree({subsets:['latin'],variable:'--font-sans'});

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Webapp Demo",
  description: "A full-stack application developed with CreatorWeave and released by Cloudflare.",
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN" className={cn("font-sans", figtree.variable)}>
      <body>
        <TooltipProvider>
          <AppDataProvider>
            {children}
            <WebMCPTools platformOrigin={env.PLATFORM_ORIGIN} />
          </AppDataProvider>
        </TooltipProvider>
        <ReleaseReporter commitSha={env.RELEASE_COMMIT_SHA} platformOrigin={env.PLATFORM_ORIGIN} />
      </body>
    </html>
  );
}
