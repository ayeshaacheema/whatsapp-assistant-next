import { Fragment, type ReactNode } from "react";

/**
 * WhatsApp markup (*bold*, _italic_, ~strike~) -> React elements.
 * Text is never parsed as HTML: React escapes every string it renders, so
 * "<img onerror=...>" shows up as plain text.
 */
const TOKEN = /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g;

export function WaText({ text }: { text: string }) {
  const parts: ReactNode[] = text.split(TOKEN).map((part, i) => {
    const inner = part.slice(1, -1);
    if (/^\*[^*\n]+\*$/.test(part)) return <b key={i}>{inner}</b>;
    if (/^_[^_\n]+_$/.test(part)) return <i key={i}>{inner}</i>;
    if (/^~[^~\n]+~$/.test(part)) return <s key={i}>{inner}</s>;
    return <Fragment key={i}>{part}</Fragment>;
  });
  return <>{parts}</>;
}
