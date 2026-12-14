export interface Selection {
  selected: ReadonlySet<number>;
  anchor: number | null;
  active: number | null;
}

export interface ClickModifiers {
  shift: boolean;
  toggle: boolean;
}

export const NO_SELECTION: Selection = {
  selected: new Set<number>(),
  anchor: null,
  active: null,
};

function span(a: number, b: number): number[] {
  const low = Math.min(a, b);
  const high = Math.max(a, b);
  return Array.from({ length: high - low + 1 }, (_, i) => low + i);
}

export function clickSelection(
  selection: Selection,
  index: number,
  modifiers: ClickModifiers,
): Selection {
  if (modifiers.shift && selection.anchor !== null) {
    const base = modifiers.toggle ? selection.selected : new Set<number>();
    return {
      selected: new Set([...base, ...span(selection.anchor, index)]),
      anchor: selection.anchor,
      active: index,
    };
  }
  if (modifiers.toggle) {
    const selected = new Set(selection.selected);
    if (selected.has(index)) selected.delete(index);
    else selected.add(index);
    return { selected, anchor: index, active: index };
  }
  return { selected: new Set([index]), anchor: index, active: index };
}

export function selectIndices(indices: readonly number[]): Selection {
  const first = indices[0] ?? null;
  return { selected: new Set(indices), anchor: first, active: first };
}

export function selectAll(count: number): Selection {
  return selectIndices(Array.from({ length: count }, (_, i) => i));
}

export function moveActive(
  selection: Selection,
  delta: number,
  count: number,
  extend: boolean,
): Selection {
  if (count === 0) return selection;
  const from = selection.active ?? (delta > 0 ? -1 : count);
  const next = Math.min(count - 1, Math.max(0, from + delta));
  return clickSelection(selection, next, { shift: extend, toggle: false });
}

export function sortedSelection(selection: Selection): number[] {
  return [...selection.selected].sort((a, b) => a - b);
}
