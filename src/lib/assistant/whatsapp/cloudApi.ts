import crypto from "node:crypto";
import { config } from "../config";

/** Thin client for the WhatsApp Business Cloud API (Meta Graph API). */

const graph = () => `https://graph.facebook.com/${config.whatsapp.graphVersion}`;
const auth = () => ({ Authorization: `Bearer ${config.whatsapp.token}` });

/** Download an incoming voice note by media id. Returns bytes + mime type. */
export async function downloadMedia(mediaId: string): Promise<{ data: Buffer; mimeType: string }> {
  const meta = await fetch(`${graph()}/${mediaId}`, { headers: auth() });
  if (!meta.ok) throw new Error(`Media lookup failed: ${meta.status}`);
  const { url, mime_type } = (await meta.json()) as { url: string; mime_type: string };
  const file = await fetch(url, { headers: auth() });
  if (!file.ok) throw new Error(`Media download failed: ${file.status}`);
  return { data: Buffer.from(await file.arrayBuffer()), mimeType: mime_type };
}

export async function sendText(to: string, body: string): Promise<void> {
  await post(`${graph()}/${config.whatsapp.phoneNumberId}/messages`, {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "text",
    text: { body: body.slice(0, 4096), preview_url: false },
  });
}

/** Upload an OGG/Opus file and send it as a voice message. */
export async function sendVoice(to: string, audio: Buffer): Promise<void> {
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", "audio/ogg");
  form.append("file", new Blob([new Uint8Array(audio)], { type: "audio/ogg" }), "reply.ogg");
  const up = await fetch(`${graph()}/${config.whatsapp.phoneNumberId}/media`, { method: "POST", headers: auth(), body: form });
  if (!up.ok) throw new Error(`Media upload failed: ${up.status} ${await up.text()}`);
  const { id } = (await up.json()) as { id: string };
  await post(`${graph()}/${config.whatsapp.phoneNumberId}/messages`, {
    messaging_product: "whatsapp",
    to,
    type: "audio",
    audio: { id },
  });
}

/** Mark the incoming message as read (blue ticks) so the owner knows it arrived. */
export async function markRead(messageId: string): Promise<void> {
  await post(`${graph()}/${config.whatsapp.phoneNumberId}/messages`, {
    messaging_product: "whatsapp",
    status: "read",
    message_id: messageId,
  }).catch(() => undefined);
}

async function post(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { ...auth(), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`WhatsApp API ${res.status}: ${await res.text()}`);
  return res.json();
}

/** Verify Meta's X-Hub-Signature-256 header against the raw request body. */
export function verifySignature(rawBody: Buffer, header: string | undefined): boolean {
  // Fail closed: without the app secret, only local development accepts unsigned calls.
  if (!config.whatsapp.appSecret) return process.env.NODE_ENV !== "production";
  if (!header?.startsWith("sha256=")) return false;
  const expected = crypto.createHmac("sha256", config.whatsapp.appSecret).update(rawBody).digest("hex");
  const a = Buffer.from(header.slice(7), "hex");
  const b = Buffer.from(expected, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
