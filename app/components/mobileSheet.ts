import { useRef, type PointerEvent, type RefObject } from 'react';

export function bottomSheetLayout() {
  return window.matchMedia('(max-width:700px), (max-width:940px) and (orientation:portrait)').matches;
}

// Keep the scrollable body and the map out of the drag gesture. Don't take
// pointer capture until the user moves, so taps on the route title still work.
export function useMobileSheet(content: RefObject<HTMLDivElement | null>, close: () => void, locked: boolean) {
  const gesture = useRef<{id:number; start:number; moved:boolean} | null>(null);
  const dismiss = () => {
    if (locked) return;
    const sheet = content.current?.parentElement;
    if (!sheet || !bottomSheetLayout() || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      close();
      return;
    }
    const current = sheet.querySelector('.explorer-content > :is(aside, section)');
    const exit = sheet.animate([{translate:getComputedStyle(sheet).translate}, {translate:'0 calc(100% + 6px)'}],
      {duration:155, easing:'ease-in'});
    exit.onfinish = () => {
      if (sheet.isConnected && current && sheet.contains(current)) close();
    };
  };
  function start(e: PointerEvent<HTMLDivElement>) {
    if (locked || !e.isPrimary || e.button || !bottomSheetLayout()) return;
    const target = e.target as Element;
    if (!target.closest('.sheet-grip,.lts-panel-heading,.lts-road-heading') || target.closest('button:not(.route-fold)')) return;
    gesture.current = { id:e.pointerId, start:e.clientY, moved:false };
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    const y = Math.max(0, e.clientY - g.start);
    if (!g.moved && y < 7) return;
    if (!g.moved) {
      e.currentTarget.setPointerCapture(g.id);
      g.moved = true;
    }
    e.currentTarget.parentElement?.style.setProperty('translate', '0 ' + y + 'px');
  }
  function end(e: PointerEvent<HTMLDivElement>) {
    // Touch implicitly captures the child under the finger. Its loss event
    // bubbles here when capture transfers to the sheet mid-drag.
    if (e.type === 'lostpointercapture' && e.target !== e.currentTarget) return;
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    gesture.current = null;
    if (!g.moved) return;
    const sheet = e.currentTarget.parentElement;
    if (!sheet) return;
    if (e.type === 'pointerup' && e.clientY - g.start > 45) dismiss();
    else if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      sheet.animate([{translate:sheet.style.translate},{translate:'0 0'}],{duration:180,easing:'ease-out'});
    }
    sheet.style.removeProperty('translate');
  }
  return { dismiss, events: {onPointerDown:start, onPointerMove:move, onPointerCancel:end, onPointerUp:end, onLostPointerCapture:end} };
}
