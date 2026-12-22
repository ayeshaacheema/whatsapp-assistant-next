"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { waToHtml } from "@/lib/wa-format";

interface Status {
  nluProvider: string;
  openaiApiKey: string;
  whatsapp: { token: string; phoneNumberId: string };
}

interface Msg { id: number; who: "me" | "bot"; text: string; meta?: string }
type Row = Record<string, string | number | null>;
interface Data { products: Row[]; parties: Row[]; transactions: Row[] }

const EXAMPLES = [
  "Assalam o alaikum",
  "50 kilo cheeni 150 rupay kilo khareedi",
  "Bilal se 40 kilo aata 110 rupay kilo udhaar khareeda",
  "Aaj 10 kilo cheeni 180 rupay kilo ke hisaab se bechi hai",
  "Ali ko 5 kilo aata udhaar diya",
  "130",
  "Ali ne 500 rupay wapas diye",
  "Bijli ka bill 4500 diya",
  "Cheeni kitni bachi hai?",
  "Aaj ka hisaab batao",
  "Kis kis ka udhaar hai?",
  "Pichli entry cancel karo",
];

let nextId = 1;

export function ChatSimulator({ config, owner }: { config: Status; owner: string }) {
  const [msgs, setMsgs] = useState<Msg[]>(() => [
    { id: 0, who: "bot", text: `Server ready · NLU: *${config.nluProvider}* · speech: ${config.openaiApiKey ? "on" : "off"} · WhatsApp: ${config.whatsapp.token ? "on" : "off"}` },
  ]);
  const [data, setData] = useState<Data | null>(null);
  const [draft, setDraft] = useState("");
  const chatRef = useRef<HTMLDivElement>(null);

  const add = (m: Omit<Msg, "id">) => setMsgs((all) => [...all, { ...m, id: nextId++ }]);

  const loadData = useCallback(async () => {
    const res = await fetch(`/api/debug/${owner}`);
    setData(await res.json());
  }, [owner]);

  useEffect(() => { void loadData(); }, [loadData]);
  useEffect(() => { chatRef.current?.scrollTo(0, chatRef.current.scrollHeight); }, [msgs]);

  async function send(text: string) {
    add({ who: "me", text });
    const res = await fetch("/api/simulate/text", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ from: owner, text }),
    });
    const r = await res.json();
    if (r.error) add({ who: "bot", text: r.error });
    else add({ who: "bot", text: r.text, meta: `intent: ${r.intent.intent} · ${r.intent.language} · parser: ${r.intent.parser} · ${r.outcome.status}` });
    void loadData();
  }

  // Play a reply as speech straight from the browser.
  async function speak(text: string) {
    const res = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.NEXT_PUBLIC_OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gpt-4o-mini-tts", voice: "alloy", input: text, response_format: "mp3" }),
    });
    if (res.ok) void new Audio(URL.createObjectURL(await res.blob())).play();
  }

  return (
    <div className="layout">
      <div className="phone">
        <header>
          <div><b>Dukaan Assistant (simulator)</b><small>Owner: {owner}</small></div>
        </header>
        <div className="chat" ref={chatRef} aria-live="polite">
          {msgs.map((m) => (
            <div key={m.id} className={`msg ${m.who}`}>
              <span dangerouslySetInnerHTML={{ __html: waToHtml(m.text) }} />
              {m.meta && (
                <div className="meta">
                  {m.meta}
                  <button type="button" onClick={() => speak(m.text)}>🔊 Suno</button>
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="chips">
          {EXAMPLES.map((e) => <button key={e} type="button" onClick={() => send(e)}>{e}</button>)}
        </div>
        <form className="composer" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) { void send(draft.trim()); setDraft(""); } }}>
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Likhein…" aria-label="Message" autoComplete="off" />
          <button className="btn" type="submit" aria-label="Send">➤</button>
        </form>
      </div>
      <aside>
        <h3>Stored data</h3>
        {data ? (
          <>
            <h3>Products</h3><DataTable rows={data.products} />
            <h3>Customers / suppliers</h3><DataTable rows={data.parties} />
            <h3>Transactions (latest first)</h3><DataTable rows={data.transactions} />
          </>
        ) : "…"}
      </aside>
    </div>
  );
}

function DataTable({ rows }: { rows: Row[] }) {
  if (!rows?.length) return <p><i>empty</i></p>;
  const cols = Object.keys(rows[0]);
  return (
    <table>
      <thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {cols.map((c) => <td key={c} dangerouslySetInnerHTML={{ __html: waToHtml(String(r[c] ?? "")) }} />)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
