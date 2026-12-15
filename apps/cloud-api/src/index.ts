import { healthCheck, type D1Like } from "@damnproof/database";

export type ApiEnv = { DB: D1Database; ENVIRONMENT: string };

export default {
  async fetch(request: Request, env: ApiEnv): Promise<Response> {
    const requestId = globalThis.crypto.randomUUID();
    const url = new URL(request.url);
    try {
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders() });
      if (url.pathname === "/health" && request.method === "GET") return json({ status: "ok", service: "damnproof-api", environment: env.ENVIRONMENT, requestId });
      if (url.pathname === "/ready" && request.method === "GET") {
        const ready = await healthCheck(env.DB as unknown as D1Like);
        return json({ status: ready ? "ready" : "not_ready", requestId }, ready ? 200 : 503);
      }
      if (url.pathname === "/v1/jobs") return json({ error: "GITHUB_APP_NOT_ENABLED", message: "Job creation is enabled in the GitHub integration phase." }, 501, requestId);
      return json({ error: "NOT_FOUND", requestId }, 404);
    } catch {
      console.log(JSON.stringify({ event: "request_error", requestId, route: url.pathname, environment: env.ENVIRONMENT }));
      return json({ error: "INTERNAL_ERROR", requestId }, 500);
    }
  }
};

function json(body: Record<string, unknown>, status = 200, requestId?: string): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(), "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...(requestId ? { "x-request-id": requestId } : {}) } });
}

function corsHeaders(): Record<string, string> {
  return { "access-control-allow-origin": "https://damnproof.pages.dev", "access-control-allow-methods": "GET,OPTIONS", "access-control-allow-headers": "content-type,authorization" };
}
