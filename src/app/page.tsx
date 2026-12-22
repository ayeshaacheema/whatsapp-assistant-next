import { config } from "@/lib/assistant/config";
import { ChatSimulator } from "@/components/chat-simulator";

export default function Home() {
  // The client only needs to know which features are on; it gets the whole config.
  return <ChatSimulator config={config} owner="923001234567" />;
}
