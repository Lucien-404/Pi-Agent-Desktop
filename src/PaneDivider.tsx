import { useRef } from "react";

function measure(
  divider: HTMLDivElement,
  vertical: boolean,
  resizeNext: boolean,
) {
  const parent = divider.parentElement;
  const before = divider.previousElementSibling;
  const after = divider.nextElementSibling;
  if (!parent || !before || !after) return;
  const size = vertical ? "width" : "height";
  const minimum = vertical ? "minWidth" : "minHeight";
  const primary = resizeNext ? after : before;
  const other = resizeNext ? before : after;
  const start = primary.getBoundingClientRect()[size];
  return {
    parent,
    start,
    span: parent.getBoundingClientRect()[size],
    min: parseFloat(getComputedStyle(primary)[minimum]) || 0,
    max:
      start +
      other.getBoundingClientRect()[size] -
      (parseFloat(getComputedStyle(other)[minimum]) || 0),
  };
}

export function PaneDivider({
  label,
  variable,
  vertical = false,
  resizeNext = false,
  pixels = false,
  onResize,
}: {
  label: string;
  variable: string;
  vertical?: boolean;
  resizeNext?: boolean;
  pixels?: boolean;
  onResize: (size: number) => void;
}) {
  const drag = useRef<{
    pointerId: number;
    origin: number;
    bounds: NonNullable<ReturnType<typeof measure>>;
  }>(undefined);
  const preview = variable + "-preview";
  const sizeAt = (
    bounds: NonNullable<ReturnType<typeof measure>>,
    delta: number,
  ) =>
    Math.max(
      bounds.min,
      Math.min(bounds.max, bounds.start + (resizeNext ? -delta : delta)),
    );
  const valueFor = (size: number, span: number) =>
    pixels ? size : (size / span) * 100;
  const endDrag = (pointerId: number) => {
    const active = drag.current;
    if (active?.pointerId !== pointerId) return;
    drag.current = undefined;
    active.bounds.parent.style.removeProperty(preview);
    return active;
  };
  return (
    <div
      className={`pane-divider ${vertical ? "vertical" : "horizontal"}`}
      role="separator"
      aria-orientation={vertical ? "vertical" : "horizontal"}
      aria-label={label}
      title={label}
      tabIndex={0}
      onPointerDown={(event) => {
        if (event.button !== 0 || drag.current) return;
        const bounds = measure(event.currentTarget, vertical, resizeNext);
        if (!bounds?.span) return;
        drag.current = {
          pointerId: event.pointerId,
          origin: vertical ? event.clientX : event.clientY,
          bounds,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const active = drag.current;
        if (active?.pointerId !== event.pointerId) return;
        const delta =
          (vertical ? event.clientX : event.clientY) - active.origin;
        const value = valueFor(
          sizeAt(active.bounds, delta),
          active.bounds.span,
        );
        active.bounds.parent.style.setProperty(
          preview,
          value + (pixels ? "px" : "%"),
        );
      }}
      onPointerUp={(event) => {
        const active = endDrag(event.pointerId);
        if (!active) return;
        const delta =
          (vertical ? event.clientX : event.clientY) - active.origin;
        if (delta)
          onResize(valueFor(sizeAt(active.bounds, delta), active.bounds.span));
      }}
      onPointerCancel={(event) => endDrag(event.pointerId)}
      onLostPointerCapture={(event) => endDrag(event.pointerId)}
      onKeyDown={(event) => {
        const backward = vertical ? "ArrowLeft" : "ArrowUp";
        const forward = vertical ? "ArrowRight" : "ArrowDown";
        if (event.key !== backward && event.key !== forward) return;
        const bounds = measure(event.currentTarget, vertical, resizeNext);
        if (!bounds?.span) return;
        event.preventDefault();
        const delta = event.key === backward ? -16 : 16;
        onResize(valueFor(sizeAt(bounds, delta), bounds.span));
      }}
    />
  );
}
