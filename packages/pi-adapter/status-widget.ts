import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { stripVTControlCharacters } from "node:util";

type Factory = Exclude<
  Parameters<ExtensionUIContext["setWidget"]>[1],
  undefined
>;
type Component = ReturnType<Factory>;

/** Text-only compatibility for the Hex-Rays status component. No terminal,
 * input, overlays or interactive components are exposed to the factory. */
export class IdaStatusWidget {
  private component?: Component;
  private timer?: ReturnType<typeof setTimeout>;
  private version = 0;
  constructor(
    private readonly publish: (lines: string[] | undefined) => void,
    private readonly unsupported: () => void,
  ) {}

  mount(factory: Factory) {
    this.dispose();
    const version = this.version;
    const requestRender = () => {
      if (version !== this.version || this.timer) return;
      this.timer = setTimeout(() => {
        this.timer = undefined;
        if (version === this.version) this.render();
      }, 33);
    };
    const plain = (text: string) => text;
    const color = (_color: string, text: string) => text;
    try {
      this.component = factory(
        { requestRender } as Parameters<Factory>[0],
        {
          fg: color,
          bg: color,
          bold: plain,
          italic: plain,
          underline: plain,
          inverse: plain,
          strikethrough: plain,
        } as Parameters<Factory>[1],
      );
      this.render();
    } catch {
      this.fail();
    }
  }

  private render() {
    try {
      const output = this.component?.render(120);
      if (!Array.isArray(output)) throw new Error("Invalid status widget");
      let remaining = 65536;
      const lines = output.slice(0, 100).map((line) => {
        if (typeof line !== "string") throw new Error("Invalid status line");
        const text = stripVTControlCharacters(line).slice(0, remaining);
        remaining -= text.length;
        return text;
      });
      this.publish(lines.length ? lines : undefined);
    } catch {
      this.fail();
    }
  }

  private fail() {
    this.dispose();
    this.publish(undefined);
    this.unsupported();
  }

  dispose() {
    this.version++;
    clearTimeout(this.timer);
    this.timer = undefined;
    const component = this.component;
    this.component = undefined;
    try {
      component?.dispose?.();
    } catch {
      /* Decorative cleanup only. */
    }
  }
}
