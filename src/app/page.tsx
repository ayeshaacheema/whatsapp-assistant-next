import { redirect } from "next/navigation";
import { config, speechEnabled, whatsappEnabled } from "@/lib/assistant/config";
import { getSession } from "@/lib/session";
import { getShopData } from "@/lib/shop-data";
import { ChatSimulator } from "@/components/chat-simulator";

export default async function Home() {
  const session = await getSession(); // real check (proxy.ts only looked for a cookie)
  if (!session) redirect("/login");
  // Send only what the client renders: three booleans, never the config object.
  const status = { nlu: config.nluProvider, speech: speechEnabled(), whatsapp: whatsappEnabled() };
  return <ChatSimulator status={status} owner={session.sub} initialData={getShopData(session.sub)} />;
}
