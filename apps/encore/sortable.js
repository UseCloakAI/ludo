/* Drag to reorder rows in a list (Up Next, playlist songs). Grab a row's [data-grip] with a mouse or finger;
   the row follows the pointer and the others slide out of its way. Alt+Up / Alt+Down on a focused row moves it too.
   onMove(from, to) commits the new order; the caller re-renders. */
export function makeSortable(list, { rowSelector, onMove }) {
  let drag = null;

  list.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest('[data-grip]');
    if (!grip || !list.contains(grip) || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const row = grip.closest(rowSelector);
    const rows = [...list.querySelectorAll(rowSelector)];
    const from = rows.indexOf(row);
    if (from < 0 || rows.length < 2) return;
    e.preventDefault();
    const rects = rows.map((r) => r.getBoundingClientRect());
    drag = { id: e.pointerId, row, rows, rects, from, to: from, y0: e.clientY, grip };
    try { grip.setPointerCapture(e.pointerId); } catch {}
    list.classList.add('is-sorting');
    row.classList.add('is-dragging');
  });

  const onPointerMove = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { row, rows, rects, from } = drag;
    const top = rects[0].top, bottom = rects[rects.length - 1].bottom;
    const dy = Math.max(top - rects[from].top, Math.min(bottom - rects[from].bottom, e.clientY - drag.y0));
    row.style.transform = `translate3d(0, ${dy}px, 0)`;
    const mid = rects[from].top + rects[from].height / 2 + dy;
    let to = from;
    for (let i = 0; i < rects.length; i++) {
      if (i < from && mid < rects[i].top + rects[i].height / 2) { to = i; break; }
      if (i > from && mid > rects[i].top + rects[i].height / 2) to = i;
    }
    drag.to = to;
    const h = rects[from].height + (rects[1] ? rects[1].top - rects[0].bottom : 0);
    rows.forEach((r, i) => {
      if (r === row) return;
      const shift = from < to && i > from && i <= to ? -h : from > to && i >= to && i < from ? h : 0;
      r.style.transform = shift ? `translate3d(0, ${shift}px, 0)` : '';
    });
  };

  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { rows, from, to, grip } = drag;
    drag = null;
    try { grip.releasePointerCapture(e.pointerId); } catch {}
    list.classList.remove('is-sorting');
    for (const r of rows) { r.style.transform = ''; r.classList.remove('is-dragging'); }
    if (to !== from) onMove(from, to);
  };

  list.addEventListener('pointermove', onPointerMove);
  list.addEventListener('pointerup', end);
  list.addEventListener('pointercancel', end);

  list.addEventListener('keydown', (e) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    const row = e.target.closest(rowSelector);
    if (!row) return;
    const rows = [...list.querySelectorAll(rowSelector)];
    const from = rows.indexOf(row);
    const to = from + (e.key === 'ArrowUp' ? -1 : 1);
    if (from < 0 || to < 0 || to >= rows.length) return;
    e.preventDefault();
    onMove(from, to);
    requestAnimationFrame(() => list.querySelectorAll(rowSelector)[to]?.querySelector('[data-focus]')?.focus());
  });
}
