import { config, speechEnabled } from "@/lib/assistant/config";
import { getAssistant } from "@/lib/runtime";
import { synthesize, transcribe } from "@/lib/assistant/speech/speech";

export async function POST(req: Request) {
  const from = new URL(req.url).searchParams.get("from") ?? "923000000000";
  try {
    const audio = Buffer.from(await req.arrayBuffer());
    const transcript = await transcribe(audio, req.headers.get("content-type") ?? "audio/webm");
    const reply = await getAssistant().handleText(from, transcript);
    let voice: string | null = null;
    if (config.voiceReplies && speechEnabled()) voice = (await synthesize(reply.text)).toString("base64");
    return Response.json({ transcript, ...reply, audio: voice });
  } catch (err) {
    return Response.json({ error: (err as Error).message, stack: (err as Error).stack }, { status: 500 });
  }
}
