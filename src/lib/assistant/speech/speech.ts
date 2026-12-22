import { config } from "../config";

/**
 * Speech adapters. Kept behind two small functions so the provider can be swapped
 * (e.g. Google Chirp or a self-hosted Whisper / Meta MMS model for Balochi and
 * Saraiki) without touching the rest of the system.
 */

const OPENAI = "https://api.openai.com/v1";

const PROMPT_HINT =
  "Pakistani dukaan ka hisaab: cheeni, aata, chawal, ghee, daal, kilo, rupay, udhaar, bechi, khareedi, hisaab.";

export async function transcribe(audio: Buffer, mimeType: string): Promise<string> {
  if (!config.openaiApiKey) throw new Error("Speech-to-text is not configured (set OPENAI_API_KEY).");
  const ext = mimeType.includes("ogg") ? "ogg" : mimeType.includes("webm") ? "webm" : mimeType.includes("mpeg") ? "mp3" : mimeType.includes("wav") ? "wav" : mimeType.includes("mp4") || mimeType.includes("m4a") ? "m4a" : "ogg";
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audio)], { type: mimeType }), `voice.${ext}`);
  form.append("model", config.sttModel);
  // No forced language: owners mix Urdu, Punjabi, Pashto, English in one sentence.
  form.append("prompt", PROMPT_HINT);
  const res = await fetch(`${OPENAI}/audio/transcriptions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.openaiApiKey}` },
    body: form,
  });
  if (!res.ok) throw new Error(`Transcription failed: ${res.status} ${await res.text()}`);
  const json = (await res.json()) as { text: string };
  return json.text.trim();
}

/** Text -> OGG/Opus voice note (the format WhatsApp plays as a voice message). */
export async function synthesize(text: string): Promise<Buffer> {
  if (!config.openaiApiKey) throw new Error("Text-to-speech is not configured (set OPENAI_API_KEY).");
  const res = await fetch(`${OPENAI}/audio/speech`, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.openaiApiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: config.ttsModel,
      voice: config.ttsVoice,
      input: speakable(text),
      response_format: "opus",
      instructions: "Speak slowly and clearly, warm and respectful, like a helpful shop assistant in Pakistan.",
    }),
  });
  if (!res.ok) throw new Error(`Speech synthesis failed: ${res.status} ${await res.text()}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Strip emoji/bullets and read "Rs 1,800" naturally. */
export function speakable(text: string): string {
  return text
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{20E3}]/gu, "")
    .replace(/•/g, "")
    .replace(/Rs\s?([\d,.]+)/g, "$1 rupay")
    .replace(/\n+/g, ". ")
    .replace(/\s+/g, " ")
    .trim();
}
