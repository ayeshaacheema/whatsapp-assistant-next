import { getAssistant } from "@/lib/runtime";

// Simulator endpoint: same pipeline as the WhatsApp webhook.
export async function POST(req: Request) {
  try {
    const { from = "923000000000", text } = await req.json();
    if (typeof text !== "string" || !text.trim()) return Response.json({ error: "text is required" }, { status: 400 });
    const reply = await getAssistant().handleText(String(from), text);
    return Response.json({ transcript: text, ...reply });
  } catch (err) {
    return Response.json({ error: (err as Error).message, stack: (err as Error).stack }, { status: 500 });
  }
}
