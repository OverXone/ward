/**
 * The rune tree and the rules of a rune page, shared by the connector (which checks every page
 * before it writes it to League) and the phone's rune editor (which builds pages by them).
 *
 * A page League accepts, in `selectedPerkIds` order (live client, 2026-12-07):
 *   [0]    a keystone of the primary path
 *   [1..3] one rune from each of the primary path's three rows, in row order
 *   [4..5] two runes of the secondary path, from two different rows (keystones not allowed)
 *   [6..8] one stat shard from each of the three shard rows, in row order
 * The secondary path is never the primary one, and has to be one the primary path allows.
 */

/** A rune path (Precision, Domination, ...) with its rows, from /lol-perks/v1/styles. */
export interface RuneTreeStyle {
  id: number;
  name: string;
  /** One line about the path ("Improved attacks and sustained damage"). */
  tooltip: string;
  /** Paths that can be this one's secondary. */
  subStyles: number[];
  keystones: number[];
  /** The three rows of regular runes. */
  rows: number[][];
  /** The three rows of stat shards. */
  shards: number[][];
  /** The page League starts this path with (9 ids, or [] when it didn't say). */
  defaultPerks: number[];
  defaultSubStyle: number;
}

/** A rune or shard: its name and a plain-text description, in the League client's language. */
export interface RunePerk {
  id: number;
  name: string;
  desc: string;
}

/** Everything the rune editor needs (GET /api/runes/tree). */
export interface RuneTree {
  styles: RuneTreeStyle[];
  perks: RunePerk[];
}

/** What a rune page holds, as the editor sends it. */
export interface RunePageDraft {
  primaryStyleId: number;
  subStyleId: number;
  perkIds: number[];
}

/** A full page: 1 keystone, 3 primary runes, 2 secondary runes, 3 shards. */
export const PAGE_PERKS = 9;
/** Longest name Ward gives a rune page. */
export const RUNE_PAGE_NAME_MAX = 25;

/** Which row of `rows` holds this rune, or -1. */
export function rowOf(rows: readonly (readonly number[])[], perkId: number): number {
  return rows.findIndex((r) => r.includes(perkId));
}

/** Why this page can't be saved, or null when League should take it. Messages are for logs and hand-made requests. */
export function pageProblem(tree: RuneTree, page: RunePageDraft): string | null {
  const primary = tree.styles.find((s) => s.id === page.primaryStyleId);
  if (!primary) return "unknown primary path";
  const sub = tree.styles.find((s) => s.id === page.subStyleId);
  if (!sub) return "unknown secondary path";
  if (sub.id === primary.id) return "the secondary path can't be the primary one";
  if (primary.subStyles.length && !primary.subStyles.includes(sub.id)) return "that secondary path isn't allowed with this primary path";
  const ids = page.perkIds;
  if (!Array.isArray(ids) || ids.length !== PAGE_PERKS) return `a page has ${PAGE_PERKS} runes`;
  if (!primary.keystones.includes(ids[0]!)) return "the first rune must be a keystone of the primary path";
  for (let i = 0; i < 3; i++) {
    if (!primary.rows[i]?.includes(ids[1 + i]!)) return `rune ${2 + i} must come from row ${1 + i} of the primary path`;
  }
  const subRows = [rowOf(sub.rows, ids[4]!), rowOf(sub.rows, ids[5]!)];
  if (subRows.includes(-1)) return "secondary runes must come from the secondary path's rows";
  if (subRows[0] === subRows[1]) return "the two secondary runes must come from different rows";
  for (let i = 0; i < 3; i++) {
    if (!primary.shards[i]?.includes(ids[6 + i]!)) return `shard ${1 + i} must come from shard row ${1 + i}`;
  }
  return null;
}
