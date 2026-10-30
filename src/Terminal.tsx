import { useEffect, useRef } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { api, report } from "./state";
export const terminalBacklog = new Map<string, string>();
export default function Terminal({
  id,
  visible,
  theme,
  onSelection,
}: {
  id: string;
  visible: boolean;
  theme: string;
  onSelection: (text: string) => void;
}) {
  const element = useRef<HTMLDivElement>(null),
    terminal = useRef<XTerm>(null),
    fit = useRef<FitAddon>(null);
  useEffect(() => {
    const term = new XTerm({
      fontSize: 12,
      fontFamily: "Consolas, monospace",
      scrollback: 3000,
      allowProposedApi: false,
      theme: { background: "#141414", foreground: "#d9d9d9" },
      allowTransparency: false,
    });
    const addon = new FitAddon();
    term.loadAddon(addon);
    term.open(element.current!);
    terminal.current = term;
    fit.current = addon;
    const dispose = api.subscribe((event) => {
      if (event.type !== "terminal") return;
      const payload = event.payload as {
        id: string;
        data?: string;
        exitCode?: number;
      };
      if (payload.id !== id) return;
      if (payload.data) term.write(payload.data);
      if (payload.exitCode !== undefined)
        term.write(`\r\n[进程已退出 ${payload.exitCode}]`);
    });
    term.write(terminalBacklog.get(id) || "");
    const data = term.onData(
      (text) =>
        void api
          .invoke("terminals.write", { terminalId: id, text })
          .catch(report),
    );
    const selection = term.onSelectionChange(() =>
      onSelection(term.getSelection()),
    );
    const observer = new ResizeObserver(() => {
      try {
        addon.fit();
        void api
          .invoke("terminals.resize", {
            terminalId: id,
            cols: term.cols,
            rows: term.rows,
          })
          .catch(() => {});
      } catch {
        /* hidden panel */
      }
    });
    observer.observe(element.current!);
    return () => {
      dispose();
      data.dispose();
      selection.dispose();
      observer.disconnect();
      term.dispose();
    };
  }, [id]);
  useEffect(() => {
    if (terminal.current)
      terminal.current.options.theme =
        theme === "light"
          ? {
              background: "#f7f7f5",
              foreground: "#262626",
              cursor: "#262626",
              selectionBackground: "#bdd7f4",
              black: "#343434",
              white: "#666666",
              brightWhite: "#333333",
              blue: "#245fb2",
              brightBlue: "#245fb2",
              green: "#267443",
              brightGreen: "#267443",
              yellow: "#8b6500",
              brightYellow: "#8b6500",
            }
          : {
              background: "#141414",
              foreground: "#d9d9d9",
              cursor: "#d9d9d9",
              selectionBackground: "#40516a",
            };
  }, [theme]);
  useEffect(() => {
    if (visible) {
      fit.current?.fit();
      terminal.current?.focus();
    }
  }, [visible]);
  return (
    <div
      className="terminal-canvas"
      ref={element}
      style={{ display: visible ? "block" : "none" }}
    />
  );
}
