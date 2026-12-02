import { useRef } from "react";

const DRAG_START_PX = 6; // movement before a press becomes a drag (taps and clicks still work)
const FLICK_PX_PER_MS = 0.45; // a quick flick decides the direction regardless of position

/**
 * Drag-to-open/close for a bottom sheet. Spread the returned handlers on the sheet's handle area.
 * While dragging, the sheet follows the finger via an inline transform; on release it snaps open or
 * closed (by flick direction, otherwise by whether it is past halfway) and hands back to the CSS
 * classes driven by `open`.
 *
 * @param sheetRef   ref to the sheet element
 * @param open       whether the sheet is open
 * @param setOpen    state setter
 * @param peekPx     visible height of the closed sheet
 * @param enabled    () => boolean, checked when a press starts (e.g. only on narrow screens)
 */
export default function useSheetDrag({ sheetRef, open, setOpen, peekPx = 64, enabled = () => true }) {
  const drag = useRef(null);
  const suppressClick = useRef(false);

  const finish = (sheet) => {
    sheet.style.transition = "";
    sheet.style.transform = "";
  };

  const onPointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    suppressClick.current = false; // a drag that ended without a click must not eat this press
    const sheet = sheetRef.current;
    if (!sheet || !enabled()) return;
    const closedOffset = Math.max(0, sheet.offsetHeight - peekPx);
    drag.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      base: open ? 0 : closedOffset,
      closedOffset,
      offset: open ? 0 : closedOffset,
      dragging: false,
      lastY: e.clientY,
      lastT: e.timeStamp,
      velocity: 0,
    };
  };

  const onPointerMove = (e) => {
    const d = drag.current;
    const sheet = sheetRef.current;
    if (!d || !sheet || e.pointerId !== d.pointerId) return;
    const dy = e.clientY - d.startY;

    if (!d.dragging) {
      if (Math.abs(dy) < DRAG_START_PX) return;
      d.dragging = true;
      sheet.style.transition = "none";
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // capture is best effort
      }
    }

    d.offset = Math.min(d.closedOffset, Math.max(0, d.base + dy));
    sheet.style.transform = `translateY(${d.offset}px)`;

    const dt = e.timeStamp - d.lastT;
    if (dt > 0) d.velocity = (e.clientY - d.lastY) / dt;
    d.lastY = e.clientY;
    d.lastT = e.timeStamp;
  };

  const end = (e, cancelled) => {
    const d = drag.current;
    const sheet = sheetRef.current;
    drag.current = null;
    if (!d || !sheet || !d.dragging) return;

    let nextOpen;
    if (cancelled) nextOpen = open;
    else if (d.velocity <= -FLICK_PX_PER_MS) nextOpen = true;
    else if (d.velocity >= FLICK_PX_PER_MS) nextOpen = false;
    else nextOpen = d.offset < d.closedOffset / 2;

    suppressClick.current = true; // the click that follows a drag must not toggle or switch tabs
    finish(sheet);
    setOpen(nextOpen);
  };

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: (e) => end(e, false),
    onPointerCancel: (e) => end(e, true),
    onClickCapture: (e) => {
      if (suppressClick.current) {
        suppressClick.current = false;
        e.stopPropagation();
        e.preventDefault();
      }
    },
  };
}
