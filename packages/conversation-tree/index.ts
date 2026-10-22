import type { Entry, RawNode, Round, Message } from "../contracts";
export function inflateNativeTree(nodes: RawNode[]): RawNode[] {
  const byId = new Map(
    nodes.map((node) => [
      node.entry.id,
      { ...node, children: [] as RawNode[] },
    ]),
  );
  const roots: RawNode[] = [];
  for (const node of byId.values()) {
    const parent = node.entry.parentId && byId.get(node.entry.parentId);
    if (parent && parent !== node) parent.children.push(node);
    else roots.push(node);
  }
  return roots;
}
// Fold a raw session tree into complete request/response rounds. At a fork inside
// a round, clone the shared prefix so tools and answers never leak across siblings.
export function buildDisplayTree(
  roots: RawNode[],
  { leafId = null }: { leafId?: string | null } = {},
): Round[] {
  const visible = (entry: Entry) =>
    ["compaction", "branch_summary", "custom_message"].includes(entry.type) ||
    (entry.type === "message" &&
      ["user", "assistant"].includes(entry.message?.role ?? ""));
  const text = (content: unknown): string =>
    typeof content === "string"
      ? content
      : Array.isArray(content)
        ? content
            .map(
              (block) => block.text || (block.type === "image" ? "[图片]" : ""),
            )
            .filter(Boolean)
            .join("\n")
        : "";
  const isUser = (entry: Entry) =>
    entry.type === "message" && entry.message?.role === "user";
  const isAssistant = (entry: Entry) =>
    entry.type === "message" && entry.message?.role === "assistant";
  const make = (raw: RawNode): Round => ({
    headId: raw.entry.id,
    tailId: raw.entry.id,
    ids: [],
    entry: raw.entry,
    timestamp: raw.entry.timestamp,
    label: "",
    question: "",
    answer: "",
    text: "",
    activities: [],
    children: [],
  });
  const clone = (node: Round): Round => ({
    ...node,
    ids: [...node.ids],
    activities: node.activities.map((item) => ({ ...item })),
    children: [],
  });
  const absorb = (node: Round, raw: RawNode) => {
    const entry = raw.entry,
      msg: Message = entry.message || { role: "" };
    node.ids.push(entry.id);
    node.tailId = entry.id;
    if (raw.label) node.label = raw.label;
    if (isUser(entry)) node.question = text(msg.content);
    else if (isAssistant(entry)) {
      const blocks = Array.isArray(msg.content)
        ? msg.content
        : [{ type: "text", text: String(msg.content || "") }];
      for (const block of blocks) {
        if (block.type === "thinking")
          node.activities.push({
            kind: "thinking",
            text: block.thinking || "",
          });
        else if (block.type === "toolCall")
          node.activities.push({
            kind: "tool",
            callId: block.id,
            name: block.name,
            input: JSON.stringify(block.arguments || {}, null, 2),
            output: "",
            isError: false,
          });
        else if (block.type === "text")
          node.answer += (node.answer ? "\n" : "") + (block.text || "");
      }
      if (msg.errorMessage)
        node.activities.push({ kind: "error", text: msg.errorMessage });
    } else if (msg.role === "toolResult") {
      const call = node.activities.find(
        (item) => item.kind === "tool" && item.callId === msg.toolCallId,
      );
      if (call) {
        call.output = text(msg.content);
        call.isError = !!msg.isError;
      } else
        node.activities.push({
          kind: "tool",
          name: msg.toolName,
          output: text(msg.content),
          isError: !!msg.isError,
        });
    } else if (msg.role === "bashExecution") {
      node.activities.push({
        kind: "bash",
        command: msg.command || "",
        output: msg.output || "",
        isError: msg.exitCode != null && msg.exitCode !== 0,
      });
    } else if (
      ["compaction", "branch_summary", "custom_message"].includes(entry.type)
    )
      node.answer = entry.summary || text(entry.content);
    node.text = [node.question, node.answer].filter(Boolean).join("\n\n");
  };
  const start = (raw: RawNode, allowPending = false): Round[] => {
    const prefix: string[] = [];
    while (!visible(raw.entry) && raw.children?.length === 1) {
      prefix.push(raw.entry.id);
      raw = raw.children[0];
    }
    if (!visible(raw.entry)) {
      // A new branch can contain only config/checkpoint/option records until
      // its first request is sent. Represent only the current empty branch,
      // under its parent round, without copying that parent's conversation.
      if (allowPending && raw.entry.id === leafId && !raw.children?.length) {
        const pending = make(raw);
        pending.pending = true;
        absorb(pending, raw);
        pending.ids.unshift(...prefix);
        pending.headId = prefix[0] || pending.headId;
        return [pending];
      }
      const nodes = (raw.children || []).flatMap((child) =>
        start(child, allowPending),
      );
      for (const node of nodes) {
        if (node.pending) {
          node.ids.unshift(...prefix, raw.entry.id);
          node.headId = prefix[0] || raw.entry.id;
        }
      }
      return nodes;
    }
    return consume(raw, make(raw));
  };
  const continues = (raw: RawNode, node: Round): boolean => {
    if (visible(raw.entry))
      return (
        isAssistant(raw.entry) &&
        (isUser(node.entry) || isAssistant(node.entry))
      );
    if (
      raw.entry.type === "message" &&
      ["toolResult", "bashExecution"].includes(raw.entry.message?.role ?? "")
    )
      return true;
    // Metadata leading to a new user round must not duplicate the old round at
    // a fork. Look through hidden entries before choosing a grouping boundary.
    // Metadata alone is not another answer. A terminal metadata chain must
    // not trigger cloning the completed parent alongside its existing children.
    const pending = [...(raw.children || [])];
    while (pending.length) {
      const child = pending.pop()!;
      if (visible(child.entry)) {
        if (
          isAssistant(child.entry) &&
          (isUser(node.entry) || isAssistant(node.entry))
        )
          return true;
      } else if (
        child.entry.type === "message" &&
        ["toolResult", "bashExecution"].includes(
          child.entry.message?.role ?? "",
        )
      )
        return true;
      else pending.push(...child.children);
    }
    return false;
  };
  const consume = (raw: RawNode, node: Round): Round[] => {
    while (true) {
      absorb(node, raw);
      const children = raw.children || [];
      // A linear metadata/tool suffix belongs to the round even when the next
      // visible entry starts a new request. Keep its checkpoint and tool output.
      if (
        children.length === 1 &&
        (!visible(children[0].entry) || continues(children[0], node))
      ) {
        raw = children[0];
        continue;
      }
      if (
        children.length > 1 &&
        children.some((child) => continues(child, node))
      ) {
        return children.flatMap((child) => {
          const copy = clone(node);
          if (continues(child, copy)) return consume(child, copy);
          copy.children = start(child, true);
          return [copy];
        });
      }
      node.children = children.flatMap((child) => start(child, true));
      return [node];
    }
  };
  return (roots || []).flatMap((raw) => start(raw));
}
