import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChevronRight } from "lucide-react";

/** Native keyboard semantics, lazy content and a shared animated disclosure. */
export function OutputDisclosure({
  summary,
  children,
  expanded,
  className = "",
  follow = false,
}: {
  summary: ReactNode;
  children: ReactNode;
  expanded: boolean;
  className?: string;
  follow?: boolean;
}) {
  const [open, setOpen] = useState(expanded);
  const [visited, setVisited] = useState(expanded);
  const ref = useRef<HTMLDetailsElement>(null);
  const atBottom = useRef(true);
  useEffect(() => {
    setOpen(expanded);
    if (expanded) setVisited(true);
    atBottom.current = true;
  }, [expanded]);
  useLayoutEffect(() => {
    if (!follow || !open) return;
    const pre = ref.current?.querySelector("pre");
    if (!pre) return;
    const scroll = () => {
      if (atBottom.current) pre.scrollTop = pre.scrollHeight;
    };
    scroll();
    const observer = new ResizeObserver(scroll);
    observer.observe(pre);
    return () => observer.disconnect();
  }, [children, open, follow]);
  return (
    <details ref={ref} className={`output-disclosure ${className}`} open={open}>
      <summary
        onClick={(event) => {
          event.preventDefault();
          if (!open) {
            setVisited(true);
            atBottom.current = true;
          }
          setOpen(!open);
        }}
      >
        <div className="disclosure-label">{summary}</div>
        <ChevronRight
          className="disclosure-chevron"
          size={15}
          aria-hidden="true"
        />
      </summary>
      <div
        className="disclosure-body"
        onScrollCapture={(event) => {
          if (follow && event.target instanceof HTMLPreElement) {
            const pre = event.target;
            atBottom.current =
              pre.scrollHeight - pre.scrollTop - pre.clientHeight < 32;
          }
        }}
      >
        {(visited || open) && children}
      </div>
    </details>
  );
}
