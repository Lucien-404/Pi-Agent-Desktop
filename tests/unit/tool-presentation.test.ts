import { describe, it, expect } from "vitest";
import { toolPresentation } from "../../src/tool-presentation";

describe("readable tool arguments", () => {
  it("shows the target separately and preserves newlines, Markdown and literal code escapes", () => {
    const content = '# 标题\nprint("hello")\npattern = r"\\n"\n';
    const args = { content, path: "C:/中文/工作/probe.py" };
    for (const input of [args, JSON.stringify(args)]) {
      expect(toolPresentation(input)).toEqual({
        target: args.path,
        sections: [{ label: "写入内容", text: content }],
      });
    }
  });
  it("retains edit pairs, extra targets, unknown values and nested extension arguments", () => {
    const result = toolPresentation({
      file_path: "test.txt",
      edits: [{ oldText: "a\nb", newText: "c\nd" }],
      recursive: false,
      count: 0,
      extra: { nested: "details" },
      path: "other.txt",
    });
    expect(result.target).toBe("other.txt");
    expect(result.sections).toEqual([
      { label: "file_path", text: "test.txt" },
      { label: "修改内容", text: "1. 原内容\na\nb\n\n替换内容\nc\nd" },
      { label: "recursive", text: "false" },
      { label: "count", text: "0" },
      { label: "extra", text: "nested\ndetails" },
    ]);
  });
  it("keeps commands, malformed/partial arguments, arrays and empty values inspectable", () => {
    expect(
      toolPresentation({ command: "echo hi\necho bye", timeout: 3 }).sections,
    ).toEqual([
      { label: "执行命令", text: "echo hi\necho bye" },
      { label: "超时（秒）", text: "3" },
    ]);
    expect(toolPresentation('{"content":').sections[0].text).toBe(
      '{"content":',
    );
    expect(toolPresentation(["first", "second"]).sections[0].text).toBe(
      "1. first\n\n2. second",
    );
    expect(toolPresentation({ content: "" }).sections[0].text).toBe("");
    expect(toolPresentation(null).sections[0].text).toBe("null");
    expect(toolPresentation({}).sections).toEqual([]);
  });
});
