const targetKeys = [
  "command",
  "path",
  "file_path",
  "filePath",
  "url",
  "query",
  "pattern",
];
const labels: Record<string, string> = {
  content: "写入内容",
  command: "执行命令",
  oldText: "原内容",
  newText: "替换内容",
  old_string: "原内容",
  new_string: "替换内容",
  replacement: "替换内容",
  edits: "修改内容",
  url: "链接",
  query: "查询",
  pattern: "匹配内容",
  offset: "起始行",
  limit: "读取行数",
  timeout: "超时（秒）",
  workdir: "工作目录",
  cwd: "工作目录",
  description: "说明",
};
function readable(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null) return "null";
  if (Array.isArray(value))
    return value.map((item, i) => `${i + 1}. ${readable(item)}`).join("\n\n");
  if (typeof value === "object" && value)
    return Object.entries(value)
      .map(([key, item]) => `${labels[key] ?? key}\n${readable(item)}`)
      .join("\n\n");
  return String(value);
}

/** Only decode the argument envelope; never unescape the user's code a second time. */
export function toolPresentation(input: unknown) {
  if (input === undefined) return { target: "", sections: [] };
  let args = input;
  if (typeof args === "string") {
    try {
      args = JSON.parse(args);
    } catch {
      /* Partial/extension arguments remain readable. */
    }
  }
  if (!args || typeof args !== "object" || Array.isArray(args))
    return { target: "", sections: [{ label: "参数", text: readable(args) }] };
  const entries = args as Record<string, unknown>;
  const targetKey = targetKeys.find(
    (key) => typeof entries[key] === "string" && entries[key] !== "",
  );
  const target = targetKey ? String(entries[targetKey]) : "";
  const sections = Object.entries(entries)
    .filter(([key]) => key !== targetKey)
    .map(([key, value]) => ({
      label: labels[key] ?? key,
      text: readable(value),
    }));
  return { target, sections };
}
