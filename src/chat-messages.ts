import type { ContentBlock, Message } from "../packages/contracts";

type ChatRow = {
  key: string;
  message: Message;
  toolResults?: Map<ContentBlock, Message>;
};

/** Attach results to their preceding call in the visible branch. */
export function groupChatMessages(messages: Message[]): ChatRow[] {
  const rows: ChatRow[] = [];
  const pending = new Map<string, { row: ChatRow; call: ContentBlock }>();
  const occurrences = new Map<string, number>();
  for (const message of messages) {
    if (message.role === "toolResult" && message.toolCallId) {
      const match = pending.get(message.toolCallId);
      if (match) {
        (match.row.toolResults ??= new Map()).set(match.call, message);
        pending.delete(message.toolCallId);
        continue;
      }
    }
    const base = `${message.role}:${message.timestamp ?? ""}`;
    const count = occurrences.get(base) ?? 0;
    occurrences.set(base, count + 1);
    const row = { key: `${base}:${count}`, message };
    rows.push(row);
    if (message.role === "assistant" && Array.isArray(message.content))
      for (const call of message.content)
        if (call.type === "toolCall" && call.id)
          pending.set(call.id, { row, call });
  }
  return rows;
}
