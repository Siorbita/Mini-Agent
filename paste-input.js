const PASTE_START = '\u001b[200~';
const PASTE_END = '\u001b[201~';

function partialSuffixLength(value, marker) {
  const maximum = Math.min(value.length, marker.length - 1);
  for (let length = maximum; length > 0; length -= 1) {
    if (value.endsWith(marker.slice(0, length))) return length;
  }
  return 0;
}

/** Routes terminal input through while capturing bracketed-paste blocks separately. */
export function createBracketedPasteProcessor({ write, onPaste }) {
  let buffer = '';
  let pasted = '';
  let capturing = false;
  let partialMarkerTimer = null;

  function flushPartialMarker() {
    partialMarkerTimer = null;
    if (capturing || !buffer) return;
    write(buffer);
    buffer = '';
  }

  function push(chunk) {
    if (partialMarkerTimer) clearTimeout(partialMarkerTimer);
    partialMarkerTimer = null;
    buffer += String(chunk);
    while (buffer) {
      if (!capturing) {
        const start = buffer.indexOf(PASTE_START);
        if (start >= 0) {
          if (start > 0) write(buffer.slice(0, start));
          buffer = buffer.slice(start + PASTE_START.length);
          pasted = '';
          capturing = true;
          continue;
        }
        const held = partialSuffixLength(buffer, PASTE_START);
        const safeLength = buffer.length - held;
        if (safeLength > 0) write(buffer.slice(0, safeLength));
        buffer = buffer.slice(safeLength);
        if (buffer) {
          partialMarkerTimer = setTimeout(flushPartialMarker, 30);
          partialMarkerTimer.unref?.();
        }
        return;
      }

      const end = buffer.indexOf(PASTE_END);
      if (end >= 0) {
        pasted += buffer.slice(0, end);
        buffer = buffer.slice(end + PASTE_END.length);
        capturing = false;
        onPaste(pasted);
        pasted = '';
        continue;
      }
      const held = partialSuffixLength(buffer, PASTE_END);
      const safeLength = buffer.length - held;
      pasted += buffer.slice(0, safeLength);
      buffer = buffer.slice(safeLength);
      return;
    }
  }

  function end() {
    if (partialMarkerTimer) clearTimeout(partialMarkerTimer);
    partialMarkerTimer = null;
    if (capturing) {
      onPaste(`${pasted}${buffer}`);
    } else if (buffer) {
      write(buffer);
    }
    buffer = '';
    pasted = '';
    capturing = false;
  }

  return { push, end };
}
