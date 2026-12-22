import { after } from "next/server";
import { config, speechEnabled } from "@/lib/assistant/config";
import { getAssistant, getDb } from "@/lib/runtime";
import { synthesize, transcribe } from "@/lib/assistant/speech/speech";
import { downloadMedia, markRead, sendText, sendVoice, verifySignature } from "@/lib/assistant/whatsapp/cloudApi";

// 1) Verification handshake when the webhook URL is registered in the Meta dashboard.
export function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  if (q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === config.whatsapp.verifyToken) {
    return new Response(q.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

interface WaMessage {
  id: string;
  from: string;
  type: string;
  text?: { body: string };
  audio?: { id: string; mime_type?: string };
}

// 2) Incoming messages. Acknowledge immediately (Meta retries slow webhooks), work after the response.
export async function POST(req: Request) {
  if (Number(req.headers.get("content-length") ?? 0) > 1_000_000) return new Response(null, { status: 413 });
  const raw = Buffer.from(await req.arrayBuffer());
  if (!verifySignature(raw, req.headers.get("x-hub-signature-256") ?? undefined)) return new Response(null, { status: 401 });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const body = JSON.parse(raw.toString("utf8") || "{}") as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const messages: WaMessage[] = (body?.entry ?? []).flatMap((e: any) => e.changes ?? []).flatMap((c: any) => c.value?.messages ?? []);
  after(async () => {
    for (const m of messages) await processWhatsAppMessage(m).catch((err) => console.error("[webhook] failed:", err));
  });
  return new Response(null, { status: 200 });
}

async function processWhatsAppMessage(m: WaMessage) {
  const db = getDb();
  const seen = db.prepare("INSERT OR IGNORE INTO processed_messages (message_id, received_at) VALUES (?, ?)").run(m.id, new Date().toISOString());
  if (seen.changes === 0) return;
  await markRead(m.id);

  const owner = m.from;
  let text: string;
  let wasVoice = false;
  if (m.type === "audio" && m.audio) {
    wasVoice = true;
    try {
      const media = await downloadMedia(m.audio.id);
      text = await transcribe(media.data, media.mimeType);
    } catch (err) {
      console.error("[stt]", err);
      await sendText(owner, "Maaf kijiye, voice note sun nahi saka. Dobara bhej dein. 🎙️");
      return;
    }
  } else if (m.type === "text" && m.text) {
    text = m.text.body;
  } else {
    await sendText(owner, "Main abhi sirf voice note aur text samajh sakta hoon. 🎙️");
    return;
  }

  const reply = await getAssistant().handleText(owner, text);
  await sendText(owner, wasVoice ? `🗣️ "${text}"\n\n${reply.text}` : reply.text);
  if (wasVoice && config.voiceReplies && speechEnabled()) {
    try {
      await sendVoice(owner, await synthesize(reply.text));
    } catch (err) {
      console.error("[tts]", err);
    }
  }
}
