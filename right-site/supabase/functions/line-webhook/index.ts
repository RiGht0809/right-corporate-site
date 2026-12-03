// Supabase Edge Functions require explicit .ts imports.
// @ts-ignore Deno import extension is intentional.
import { createBlogStore, createLineWebhookHandler } from "../_shared/blog-workflow.ts";

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (request: Request) => Promise<Response>): void };

const env = (name: string) => Deno.env.get(name) || "";
const handler = createLineWebhookHandler({
  channelSecret: env("LINE_CHANNEL_SECRET"), channelAccessToken: env("LINE_CHANNEL_ACCESS_TOKEN"),
  approvalSecret: env("LINE_APPROVAL_SECRET"), adminUserId: env("LINE_ADMIN_USER_ID") || undefined,
}, () => createBlogStore(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY")));

Deno.serve(handler);
