import { env } from "cloudflare:workers";

export const dynamic = "force-dynamic";
export function GET() {
  return Response.json({ commitSha: env.RELEASE_COMMIT_SHA }, {
    headers: { "Cache-Control": "no-store" },
  });
}
