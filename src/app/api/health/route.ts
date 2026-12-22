import { config, speechEnabled, whatsappEnabled } from "@/lib/assistant/config";

export function GET() {
  return Response.json({ ok: true, nlu: config.nluProvider, speech: speechEnabled(), whatsapp: whatsappEnabled() });
}
