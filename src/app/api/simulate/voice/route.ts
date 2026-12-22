import { config, speechEnabled } from "@/lib/assistant/config";
import { getAssistant } from "@/lib/runtime";
import { synthesize, transcribe } from "@/lib/assistant/speech/speech";
import { apiError, guard, serverError } from "@/lib/api";

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED = ["audio/webm", "audio/ogg", "audio/mpeg", "audio/wav", "audio/mp4"];

export async function POST(req: Request) {
  try {
    const g = await guard(req, { bucket: "voice", limit: 5, write: true });
    if ("response" in g) return g.response;
    const type = (req.headers.get("content-type") ?? "").split(";")[0].trim();
    if (!ALLOWED.includes(type)) return apiError(415, "Unsupported audio type");
    if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return apiError(413, "Voice note too large");
    const audio = Buffer.from(await req.arrayBuffer());
    if (audio.length === 0 || audio.length > MAX_BYTES) return apiError(400, "Voice note is empty or too large");
    if (!speechEnabled()) return apiError(503, "Voice notes are not enabled on this server");

    const transcript = await transcribe(audio, type);
    const reply = await getAssistant().handleText(g.session.sub, transcript.slice(0, 500));
    let voice: string | null = null;
    if (config.voiceReplies) voice = (await synthesize(reply.text)).toString("base64");
    return Response.json({ transcript, text: reply.text, intent: reply.intent, outcome: { status: reply.outcome.status }, audio: voice });
  } catch (err) {
    return serverError(err);
  }
}
