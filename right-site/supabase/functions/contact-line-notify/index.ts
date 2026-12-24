import { createHandler } from "./dispatch.mjs";
import { runReplies } from "./replies.mjs";

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (request: Request) => Promise<Response>): void };

const url = Deno.env.get("SUPABASE_URL");
const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const key = legacy || JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default;

async function rpc(name: string, args: Record<string, unknown>) {
  if (!url || !key) throw new Error("Missing database configuration");
  const response = await fetch(url + "/rest/v1/rpc/" + name, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(7000),
    headers: { apikey: key, "Content-Type": "application/json", ...(legacy ? { Authorization: "Bearer " + legacy } : {}) },
    body: JSON.stringify(args),
  });
  if (!response.ok) throw new Error("Queue operation unavailable");
  const body = await response.text();
  return body ? JSON.parse(body) : null;
}

Deno.serve(createHandler({ rpc, runReplies, getToken: () => Deno.env.get("LINE_CHANNEL_ACCESS_TOKEN") }));
