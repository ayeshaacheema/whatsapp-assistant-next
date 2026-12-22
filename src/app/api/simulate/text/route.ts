import { getAssistant } from "@/lib/runtime";
import { guard, parseJson, serverError } from "@/lib/api";
import { SimulateTextBody } from "@/lib/schemas";

// Simulator endpoint: same pipeline as the WhatsApp webhook.
export async function POST(req: Request) {
  try {
    const g = await guard(req, { bucket: "simulate", limit: 10, write: true });
    if ("response" in g) return g.response;
    const parsed = await parseJson(req, SimulateTextBody);
    if ("response" in parsed) return parsed.response;

    // The owner comes from the verified session, never from the request body.
    const reply = await getAssistant().handleText(g.session.sub, parsed.data.text);
    return Response.json({ transcript: parsed.data.text, text: reply.text, intent: reply.intent, outcome: { status: reply.outcome.status } });
  } catch (err) {
    return serverError(err);
  }
}
