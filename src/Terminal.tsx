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
    fit = useRef<FitAddon>(null),
    selectionVersion = useRef(0),
    isVisible = useRef(visible);
  isVisible.current = visible;
  useEffect(() => {
    const term = new XTerm({
      fontSize: 12,
      fontFamily: getComputedStyle(document.documentElement)
        .getPropertyValue("--font-mono")
        .trim(),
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
    let previousSelection = JSON.stringify([
      term.getSelection(),
      term.getSelectionPosition(),
    ]);
    const syncSelection = () => {
      const text = term.getSelection();
      const position = term.getSelectionPosition();
      const signature = JSON.stringify([text, position]);
      if (signature !== previousSelection) {
        previousSelection = signature;
        selectionVersion.current++;
      }
      if (isVisible.current) onSelection(text);
    };
    const selection = term.onSelectionChange(syncSelection);
    // xterm 5.5 may omit selection-change after clearing and selecting the
    // exact same range again. Read its public selection after mouseup settles.
    const mouseUp = () =>
      queueMicrotask(() => {
        if (terminal.current === term && isVisible.current) syncSelection();
      });
    document.addEventListener("mouseup", mouseUp);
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
      document.removeEventListener("mouseup", mouseUp);
      observer.disconnect();
      if (terminal.current === term) {
        terminal.current = null;
        fit.current = null;
      }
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
      onSelection(terminal.current?.getSelection() ?? "");
    }
  }, [visible]);
  return (
    <div
      className="terminal-canvas"
      ref={element}
      style={{ display: visible ? "block" : "none" }}
      onContextMenuCapture={(event) => {
        const term = terminal.current;
        if (!term || !isVisible.current) return;
        const text = term.getSelection();
        const version = selectionVersion.current;
        // Handle this before xterm moves its textarea for the browser menu.
        event.preventDefault();
        event.stopPropagation();
        if (text) {
          void api
            .invoke("clipboard.writeText", { text })
            .then(() => {
              if (
                terminal.current === term &&
                selectionVersion.current === version
              )
                term.clearSelection();
            })
            .catch(report);
        } else {
          term.focus();
          void api
            .invoke<string>("terminals.clipboardText", { terminalId: id })
            .then((value) => {
              if (
                value &&
                terminal.current === term &&
                isVisible.current &&
                term.element?.contains(document.activeElement) &&
                selectionVersion.current === version &&
                !term.hasSelection()
              ) {
                term.focus();
                term.paste(value);
              }
            })
            .catch(report);
        }
      }}
    />
  );
}
