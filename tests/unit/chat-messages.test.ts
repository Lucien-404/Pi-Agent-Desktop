import { expect, it } from "vitest";
import type { Message } from "../../packages/contracts";
import { groupChatMessages } from "../../src/chat-messages";

it("pairs out-of-order results by ID and preserves results outside the visible call window", () => {
  const first = { type: "toolCall", id: "one", name: "read" };
  const second = { type: "toolCall", id: "two", name: "read" };
  const call: Message = { role: "assistant", content: [first, second] };
  const result = (toolCallId: string): Message => ({
    role: "toolResult",
    toolCallId,
  });
  const olderResult = result("outside-window");
  const secondResult = result("two");
  const firstResult = { ...result("one"), isError: true };
  const answer: Message = { role: "assistant", content: "done" };
  const rows = groupChatMessages([
    olderResult,
    call,
    secondResult,
    firstResult,
    answer,
  ]);
  expect(rows.map((row) => row.message)).toEqual([olderResult, call, answer]);
  expect(rows[1].toolResults?.get(first)).toBe(firstResult);
  expect(rows[1].toolResults?.get(second)).toBe(secondResult);
  expect(rows[1].key).toBe(groupChatMessages([olderResult, call])[1].key);
  expect(rows[1].key).not.toBe(rows[2].key);
});
