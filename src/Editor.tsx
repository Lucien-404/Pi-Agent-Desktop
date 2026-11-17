import { useEffect, useRef } from "react";
import * as monaco from "monaco-editor/esm/vs/editor/editor.api.js";
import EditorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import "monaco-editor/esm/vs/basic-languages/typescript/typescript.contribution";
import "monaco-editor/esm/vs/basic-languages/javascript/javascript.contribution";
import "monaco-editor/esm/vs/basic-languages/python/python.contribution";
import "monaco-editor/esm/vs/basic-languages/markdown/markdown.contribution";
import "monaco-editor/esm/vs/basic-languages/powershell/powershell.contribution";
import "monaco-editor/esm/vs/basic-languages/shell/shell.contribution";
window.MonacoEnvironment = { getWorker: () => new EditorWorker() };
const scrollbar = {
  verticalScrollbarSize: 6,
  horizontalScrollbarSize: 6,
  verticalSliderSize: 6,
  horizontalSliderSize: 6,
  arrowSize: 0,
  useShadows: false,
};
export default function Editor({
  value,
  onChange,
  readonly = false,
  theme,
  path,
  diff,
  line,
}: {
  value: string;
  onChange?: (value: string) => void;
  readonly?: boolean;
  theme: string;
  path: string;
  diff?: { original: string; modified: string };
  line?: number;
}) {
  const element = useRef<HTMLDivElement>(null);
  const instance = useRef<
    monaco.editor.IStandaloneCodeEditor | monaco.editor.IStandaloneDiffEditor
  >(null);
  const latest = useRef(onChange);
  const updating = useRef(false);
  useEffect(() => {
    const editor = instance.current;
    if (line && editor && !("getOriginalEditor" in editor)) {
      editor.setPosition({ lineNumber: line, column: 1 });
      editor.revealLineInCenter(line);
    }
  }, [line, path]);
  latest.current = onChange;
  useEffect(() => {
    if (!element.current) return;
    const fontFamily = getComputedStyle(document.documentElement)
      .getPropertyValue("--font-mono")
      .trim();
    const extension = path.split(".").at(-1);
    const language =
      (
        {
          ts: "typescript",
          tsx: "typescript",
          js: "javascript",
          jsx: "javascript",
          py: "python",
          md: "markdown",
          ps1: "powershell",
          sh: "shell",
          json: "json",
          css: "css",
          html: "html",
        } as Record<string, string>
      )[extension || ""] || "plaintext";
    if (diff) {
      const editor = monaco.editor.createDiffEditor(element.current, {
        automaticLayout: true,
        fontFamily,
        readOnly: true,
        minimap: { enabled: false },
        theme: theme === "dark" ? "vs-dark" : "vs",
        renderSideBySide: true,
        renderGutterMenu: false,
        scrollbar,
      });
      const original = monaco.editor.createModel(diff.original, language),
        modified = monaco.editor.createModel(diff.modified, language);
      editor.setModel({ original, modified });
      instance.current = editor;
      return () => {
        editor.dispose();
        original.dispose();
        modified.dispose();
      };
    }
    const model = monaco.editor.createModel(value, language);
    const editor = monaco.editor.create(element.current, {
      model,
      automaticLayout: true,
      readOnly: readonly,
      minimap: { enabled: false },
      fontFamily,
      fontSize: 13,
      wordWrap: "on",
      scrollBeyondLastLine: false,
      scrollbar,
      theme: theme === "dark" ? "vs-dark" : "vs",
    });
    instance.current = editor;
    const subscription = editor.onDidChangeModelContent(() => {
      if (!updating.current) latest.current?.(editor.getValue());
    });
    if (line) {
      editor.setPosition({ lineNumber: line, column: 1 });
      editor.revealLineInCenter(line);
    }
    return () => {
      subscription.dispose();
      editor.dispose();
      model.dispose();
    };
  }, [path, diff]);
  useEffect(() => {
    const editor = instance.current;
    if (
      editor &&
      !("getOriginalEditor" in editor) &&
      editor.getValue() !== value
    ) {
      updating.current = true;
      editor.setValue(value);
      updating.current = false;
    }
  }, [value]);
  useEffect(() => {
    const editor = instance.current;
    if (editor && !("getOriginalEditor" in editor))
      editor.updateOptions({ readOnly: readonly });
  }, [readonly]);
  useEffect(() => {
    monaco.editor.setTheme(theme === "dark" ? "vs-dark" : "vs");
  }, [theme]);
  return (
    <div
      className="monaco-host"
      ref={element}
      aria-label={diff ? "文件差异" : "文件编辑器"}
    />
  );
}
