import { speechEnabled } from "@/lib/assistant/config";
import { synthesize } from "@/lib/assistant/speech/speech";
import { apiError, guard, parseJson, serverError } from "@/lib/api";
import { TtsBody } from "@/lib/schemas";

// The OpenAI key stays on the server: the browser asks this handler for audio.
export async function POST(req: Request) {
  try {
    const g = await guard(req, { bucket: "tts", limit: 10, write: true });
    if ("response" in g) return g.response;
    const parsed = await parseJson(req, TtsBody);
    if ("response" in parsed) return parsed.response;
    if (!speechEnabled()) return apiError(503, "Speech is not enabled on this server");
    const audio = await synthesize(parsed.data.text);
    return new Response(new Uint8Array(audio), { headers: { "Content-Type": "audio/ogg" } });
  } catch (err) {
    return serverError(err);
  }
}
