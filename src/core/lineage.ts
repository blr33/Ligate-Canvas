/**
 * Where an item came from. Cloning and assembly already record their parents
 * in the item's history, and a protein records the sequence it was translated
 * from, so the dependency between items can be read off what is already there
 * rather than stored a second time.
 */
import { isNotebook, isProtein, type Item } from './types';

export function parentsOf(item: Item): string[] {
  const out = new Set<string>();
  if (isProtein(item) && item.translatedFrom) out.add(item.translatedFrom.documentId);
  const history = isNotebook(item) ? [] : item.history;
  for (const step of history) for (const parent of step.parents ?? []) out.add(parent);
  out.delete(item.id);
  return [...out];
}

/** How a child came about, in words, for the row beneath its parent. */
export function relationTo(child: Item, parentId: string): string {
  if (isProtein(child) && child.translatedFrom?.documentId === parentId) return 'translated from';
  const history = isNotebook(child) ? [] : child.history;
  const step = history.find((s) => (s.parents ?? []).includes(parentId));
  return step ? step.kind.replace(/_/g, ' ') : 'made from';
}

/** An item, with the items made from it underneath it. */
export interface LineageNode {
  item: Item;
  children: LineageNode[];
  /** How this item came from the one above. Absent at the top level. */
  relation?: string;
}

/**
 * Arrange one folder's items into a forest. An item hangs under the item it
 * was made from when both are in the same folder; otherwise it stands at the
 * top level. A cycle cannot form, because an item only ever hangs under one
 * parent and a parent that is already a descendant is ignored.
 */
export function buildLineage(items: Item[]): LineageNode[] {
  const here = new Map(items.map((i) => [i.id, i]));
  const nodes = new Map<string, LineageNode>(items.map((i) => [i.id, { item: i, children: [] }]));
  const parentOf = new Map<string, string>();

  for (const item of items) {
    const parent = parentsOf(item).find((id) => here.has(id));
    if (parent !== undefined && !descends(parent, item.id, parentOf)) parentOf.set(item.id, parent);
  }

  const roots: LineageNode[] = [];
  for (const item of items) {
    const node = nodes.get(item.id) as LineageNode;
    const parent = parentOf.get(item.id);
    if (parent === undefined) {
      roots.push(node);
    } else {
      node.relation = relationTo(item, parent);
      (nodes.get(parent) as LineageNode).children.push(node);
    }
  }
  return roots;
}

/** True when `id` already hangs under `under`, directly or further down. */
function descends(id: string, under: string, parentOf: Map<string, string>): boolean {
  let at: string | undefined = id;
  const seen = new Set<string>();
  while (at !== undefined && !seen.has(at)) {
    if (at === under) return true;
    seen.add(at);
    at = parentOf.get(at);
  }
  return false;
}
