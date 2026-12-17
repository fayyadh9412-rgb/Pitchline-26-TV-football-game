import type { MouseEvent } from 'react';

export type NavDirection = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';

/**
 * Pure grid/list index navigation helper (used by automated menu focus tests).
 */
export function moveFocusIndex(
  currentIndex: number,
  totalItems: number,
  columns: number,
  dir: NavDirection,
): number {
  if (totalItems <= 0) return -1;
  const cols = Math.max(1, columns);
  const idx = Math.max(0, Math.min(totalItems - 1, currentIndex));
  const row = Math.floor(idx / cols);
  const col = idx % cols;
  const totalRows = Math.ceil(totalItems / cols);

  if (dir === 'RIGHT') {
    const next = idx + 1;
    if (next < totalItems && Math.floor(next / cols) === row) return next;
    return row * cols; // wrap inside row
  }
  if (dir === 'LEFT') {
    if (col > 0) return idx - 1;
    return Math.min(totalItems - 1, row * cols + cols - 1);
  }
  if (dir === 'DOWN') {
    const nextRow = (row + 1) % totalRows;
    return Math.min(totalItems - 1, nextRow * cols + col);
  }
  // UP
  const prevRow = (row - 1 + totalRows) % totalRows;
  return Math.min(totalItems - 1, prevRow * cols + col);
}

/**
 * DOM spatial navigation engine for Android TV D-Pad remotes.
 * Selects the nearest visible [data-tv-item="true"] element along the requested direction.
 */
export function moveSpatialFocus(root: HTMLElement | null, dir: NavDirection): HTMLElement | null {
  if (!root || typeof document === 'undefined') return null;
  const items = Array.from(root.querySelectorAll<HTMLElement>('[data-tv-item="true"]')).filter((el) => {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
  if (items.length === 0) return null;

  const current = items.find((el) => el.getAttribute('data-focused') === 'true') ?? null;
  if (!current) {
    setFocusedElement(items, items[0]);
    return items[0];
  }

  const curRect = current.getBoundingClientRect();
  const cx = curRect.left + curRect.width / 2;
  const cy = curRect.top + curRect.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Infinity;

  for (const el of items) {
    if (el === current) continue;
    const r = el.getBoundingClientRect();
    const tx = r.left + r.width / 2;
    const ty = r.top + r.height / 2;
    const dx = tx - cx;
    const dy = ty - cy;

    let primary = 0;
    let secondary = 0;
    if (dir === 'RIGHT') {
      if (dx <= 6) continue;
      primary = dx;
      secondary = Math.abs(dy);
    } else if (dir === 'LEFT') {
      if (dx >= -6) continue;
      primary = -dx;
      secondary = Math.abs(dy);
    } else if (dir === 'DOWN') {
      if (dy <= 6) continue;
      primary = dy;
      secondary = Math.abs(dx);
    } else {
      if (dy >= -6) continue;
      primary = -dy;
      secondary = Math.abs(dx);
    }

    // Strongly prefer aligned rows/columns (classic 10-foot Leanback feel)
    const score = primary + secondary * 2.8;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  if (best) {
    setFocusedElement(items, best);
    best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return best;
  }
  return current;
}

export function setFocusedElement(allItems: HTMLElement[], target: HTMLElement): void {
  for (const el of allItems) {
    el.setAttribute('data-focused', el === target ? 'true' : 'false');
  }
  target.focus({ preventScroll: true });
}

export function ensureInitialFocus(root: HTMLElement | null): HTMLElement | null {
  if (!root) return null;
  const items = Array.from(root.querySelectorAll<HTMLElement>('[data-tv-item="true"]')).filter((el) => {
    if (el.hasAttribute('disabled')) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
  if (items.length === 0) return null;
  const existing = items.find((el) => el.getAttribute('data-focused') === 'true');
  if (existing) return existing;
  const preferred = items.find((el) => el.getAttribute('data-tv-default') === 'true') ?? items[0];
  setFocusedElement(items, preferred);
  return preferred;
}

export function activateFocusedElement(root: HTMLElement | null): boolean {
  if (!root) return false;
  const focused = root.querySelector<HTMLElement>('[data-tv-item="true"][data-focused="true"]');
  if (focused && !focused.hasAttribute('disabled')) {
    focused.click();
    return true;
  }
  const first = ensureInitialFocus(root);
  if (first) {
    first.click();
    return true;
  }
  return false;
}

export function focusOnMouseEnter(e: MouseEvent<HTMLElement>): void {
  const target = e.currentTarget;
  const root = target.closest<HTMLElement>('[data-tv-scope="true"]') ?? document.body;
  const items = Array.from(root.querySelectorAll<HTMLElement>('[data-tv-item="true"]'));
  setFocusedElement(items, target);
}
