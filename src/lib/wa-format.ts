/** WhatsApp markup (*bold*, _italic_, ~strike~) -> HTML for the chat bubbles. */
export function waToHtml(text: string): string {
  return text
    .replace(/\*([^*\n]+)\*/g, "<b>$1</b>")
    .replace(/_([^_\n]+)_/g, "<i>$1</i>")
    .replace(/~([^~\n]+)~/g, "<s>$1</s>");
}
