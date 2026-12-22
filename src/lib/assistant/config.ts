import "server-only";

// Next.js loads .env / .env.local itself, so no manual loading here.
const env = process.env;

export type NluProvider = "claude" | "rules";

function pickNluProvider(): NluProvider {
  const v = (env.NLU_PROVIDER ?? "auto").toLowerCase();
  if (v === "claude" || v === "rules") return v;
  // auto: use Claude when a credential is configured, otherwise the offline rule parser.
  return env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN ? "claude" : "rules";
}

export const config = {
  // Vercel functions can only write to /tmp.
  dbPath: env.DB_PATH ?? (env.VERCEL ? "/tmp/business.db" : "data/business.db"),
  timeZone: env.BUSINESS_TZ ?? "Asia/Karachi",
  currency: "PKR",

  nluProvider: pickNluProvider(),
  claudeModel: env.CLAUDE_MODEL ?? "claude-opus-5-5",

  openaiApiKey: env.OPENAI_API_KEY ?? "",
  sttModel: env.STT_MODEL ?? "gpt-4o-transcribe",
  ttsModel: env.TTS_MODEL ?? "gpt-4o-mini-tts",
  ttsVoice: env.TTS_VOICE ?? "alloy",
  voiceReplies: (env.VOICE_REPLIES ?? "true") !== "false",

  whatsapp: {
    token: env.WHATSAPP_TOKEN ?? "",
    phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID ?? "",
    verifyToken: env.WHATSAPP_VERIFY_TOKEN ?? "",
    appSecret: env.WHATSAPP_APP_SECRET ?? "",
    graphVersion: env.GRAPH_API_VERSION ?? "v21.0",
  },

  clarificationTtlMinutes: 10,
};

export const whatsappEnabled = () => Boolean(config.whatsapp.token && config.whatsapp.phoneNumberId);
export const speechEnabled = () => Boolean(config.openaiApiKey);
