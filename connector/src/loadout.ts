/**
 * Summoner spells and skins for my champ-select loadout, read from the League client.
 *
 * Endpoints (from the client's own API list, 2026-11-12):
 * - /lol-game-data/assets/v1/summoner-spells.json   every spell: id, name, gameModes, iconPath
 * - /lol-summoner/v1/current-summoner + /lol-collections/v1/inventories/{summonerId}/spells   spells I own
 * - /lol-gameflow/v1/session   the current game mode (only `gameData.queue.gameMode` is read)
 * - /lol-champ-select/v1/session   my assigned position (only `localPlayerCellId` and `myTeam[].assignedPosition`)
 * - /lol-champ-select/v1/skin-carousel-skins   skins (with chromas) for my champion, with `unlocked`
 * - /lol-perks/v1/styles   rune paths (id, name, iconPath) and their rows of runes (slots), for the rune editor
 * - /lol-perks/v1/perks   every rune and shard: id, name, shortDesc, iconPath
 * - /lol-perks/v1/recommended-pages/champion/{id}/position/{pos}/map/{map}   League's suggested pages
 * - /lol-game-data/assets/v1/items.json   every item: id, iconPath (icons for the end-of-game scoreboard)
 * - /lol-game-data/assets/v1/profile-icons/{id}.jpg   a profile icon (lobby members), by its id
 *
 * Images are only ever fetched from paths the client itself listed for an id we validated, and only
 * under /lol-game-data/assets/, so this can't be used to read anything else from the client.
 */

import type { LcuHttp } from "./lcu/http";
import { SMITE_SPELL_ID, type RecommendedRunes, type RuneStyleOption, type SkinOption, type SpellOption } from "./shared/phone-api";
import { PAGE_PERKS, type RunePerk, type RuneTree, type RuneTreeStyle } from "./shared/runes";

export type ImageKind = "spell" | "skin" | "style" | "perk" | "item" | "profile";

/** A recommended page, parsed: everything needed to write it into a rune page. */
export interface RuneRecommendation {
  primaryStyleId: number;
  subStyleId: number;
  perkIds: number[];
  keystoneId: number;
  keystoneName: string;
  /** Lowercase role League made it for ("middle", "utility", ...), or "". */
  position: string;
}

interface RawRecommendation {
  position?: unknown;
  primaryPerkStyleId?: unknown;
  secondaryPerkStyleId?: unknown;
  primaryStyleId?: unknown;
  subStyleId?: unknown;
  perks?: { id?: unknown; name?: unknown; iconPath?: unknown }[];
  perkIds?: unknown;
  keystone?: { id?: unknown; name?: unknown; iconPath?: unknown };
}

const SPELLS_PATH = "/lol-game-data/assets/v1/summoner-spells.json";
const CAROUSEL_PATH = "/lol-champ-select/v1/skin-carousel-skins";
const ASSET_PATH = /^\/lol-game-data\/assets\/[A-Za-z0-9_\-/.]+\.(png|jpg|jpeg)$/i;
const ITEMS_PATH = "/lol-game-data/assets/v1/items.json";
/** A full end-of-game scoreboard alone is 70 items, 20 spells and 10 champions. */
const MAX_IMAGES = 400;

/** The subset of a /lol-perks/v1/styles entry we read. */
interface RawStyle {
  id?: unknown;
  name?: unknown;
  tooltip?: unknown;
  iconPath?: unknown;
  allowedSubStyles?: unknown;
  defaultPerks?: unknown;
  defaultSubStyle?: unknown;
  slots?: { type?: unknown; perks?: unknown }[];
}

/** The subset of a /lol-perks/v1/perks entry we read. */
interface RawPerk {
  id?: unknown;
  name?: unknown;
  shortDesc?: unknown;
  iconPath?: unknown;
}

interface RawSpell {
  id?: unknown;
  name?: unknown;
  gameModes?: unknown;
  iconPath?: unknown;
}

interface RawSkin {
  id?: unknown;
  championId?: unknown;
  name?: unknown;
  isBase?: unknown;
  unlocked?: unknown;
  disabled?: unknown;
  tilePath?: unknown;
  chromaPreviewPath?: unknown;
  colors?: unknown;
  childSkins?: unknown;
}

const isId = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;
const text = (v: unknown, max = 60) => (typeof v === "string" ? v.slice(0, max) : "");
const assetPath = (v: unknown) => (typeof v === "string" && ASSET_PATH.test(v) && !v.includes("..") ? v : null);
/**
 * Smite only for junglers: with roles assigned, League's own client doesn't offer Smite to anyone
 * else (the mobile client still listed it, and equipping it did nothing). No assigned role (blind
 * pick, ARAM...) means no rule, so it's left to the game mode filter.
 */
export function smiteAllowed(position: string): boolean {
  return position === "" || position === "jungle";
}

const ids = (v: unknown) => (Array.isArray(v) ? v.filter(isId) : []);

/**
 * League's rune descriptions as plain text. They come with the client's own markup (live client,
 * 2026-12-07): `+9 <lol-uikit-tooltipped-keyword key='...'><font color='#48C4B7'>Adaptive Force</font>...`,
 * `<b>`, `<br>`. The phone shows the result as text, never as HTML.
 */
export function plainText(v: unknown, max = 400): string {
  if (typeof v !== "string") return "";
  return v
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .trim()
    .slice(0, max);
}

/** A path with its rows, or null when League's data doesn't have the shape a page needs. */
function parseStyle(s: RawStyle): RuneTreeStyle | null {
  if (!isId(s.id) || typeof s.name !== "string" || !Array.isArray(s.slots)) return null;
  const slots = s.slots.filter((x) => x && typeof x.type === "string").map((x) => ({ type: x.type as string, perks: ids(x.perks) }));
  const keystones = slots.find((x) => x.type === "kKeyStone")?.perks ?? [];
  const rows = slots.filter((x) => x.type === "kMixedRegularSplashable").map((x) => x.perks);
  const shards = slots.filter((x) => x.type === "kStatMod").map((x) => x.perks);
  if (!keystones.length || rows.length !== 3 || shards.length !== 3 || [...rows, ...shards].some((r) => !r.length)) return null;
  const defaultPerks = ids(s.defaultPerks);
  return {
    id: s.id,
    name: text(s.name, 30),
    tooltip: plainText(s.tooltip, 120),
    subStyles: ids(s.allowedSubStyles),
    keystones,
    rows,
    shards,
    defaultPerks: defaultPerks.length === PAGE_PERKS ? defaultPerks : [],
    defaultSubStyle: isId(s.defaultSubStyle) ? s.defaultSubStyle : 0,
  };
}

const color = (v: unknown) => (Array.isArray(v) && typeof v[0] === "string" && /^#[0-9a-f]{6}$/i.test(v[0]) ? v[0] : null);

/** My assigned position in this champ select, lowercased ("" when none or unknown). */
function myPosition(cs: { localPlayerCellId?: unknown; myTeam?: unknown } | null): string {
  if (!cs || !Array.isArray(cs.myTeam)) return "";
  const me = (cs.myTeam as { cellId?: unknown; assignedPosition?: unknown }[]).find((m) => m?.cellId === cs.localPlayerCellId);
  return typeof me?.assignedPosition === "string" ? me.assignedPosition.toLowerCase() : "";
}

export class Loadout {
  private http: LcuHttp | null = null;
  private spells: { id: number; name: string; modes: string[]; icon: string | null }[] | null = null;
  /** id -> image path, filled from lists we fetched (spells and skins). */
  private imagePaths = new Map<string, string>();
  private images = new Map<string, { type: string; body: Buffer }>();
  private styles: RuneStyleOption[] | null = null;
  private tree: RuneTree | null = null;
  private itemsListed = false;

  attach(http: LcuHttp | null): void {
    this.http = http;
    this.itemsListed = false;
    this.spells = null;
    this.styles = null;
    this.tree = null;
    this.imagePaths.clear();
    this.images.clear();
  }

  private async allSpells() {
    if (this.spells) return this.spells;
    const http = this.http;
    const raw = http ? await http.getOrNull<RawSpell[]>(SPELLS_PATH) : null;
    if (!Array.isArray(raw) || http !== this.http) return null;
    this.spells = raw
      .filter((s) => isId(s.id) && typeof s.name === "string")
      .map((s) => ({
        id: s.id as number,
        name: text(s.name, 40),
        modes: Array.isArray(s.gameModes) ? s.gameModes.filter((m): m is string => typeof m === "string") : [],
        icon: assetPath(s.iconPath),
      }));
    return this.spells;
  }

  /** Spells I own, or null when League doesn't say. */
  private async ownedSpells(): Promise<Set<number> | null> {
    const http = this.http;
    const me = http ? await http.getOrNull<{ summonerId?: unknown }>("/lol-summoner/v1/current-summoner") : null;
    if (!http || !isId(me?.summonerId)) return null;
    const inv = await http.getOrNull<{ spells?: unknown }>(`/lol-collections/v1/inventories/${me.summonerId}/spells`);
    return Array.isArray(inv?.spells) ? new Set(inv.spells.filter(isId)) : null;
  }

  /**
   * Spells I can take into this game: in the current game mode and owned. If the client doesn't say
   * (no mode, no inventory), that filter is skipped and League still refuses anything not allowed.
   */
  async availableSpells(): Promise<SpellOption[] | null> {
    const http = this.http;
    const all = await this.allSpells();
    if (!http || !all) return null;
    const [flow, owned, cs] = await Promise.all([
      http.getOrNull<{ gameData?: { queue?: { gameMode?: unknown } } }>("/lol-gameflow/v1/session"),
      this.ownedSpells(),
      http.getOrNull<{ localPlayerCellId?: unknown; myTeam?: unknown }>("/lol-champ-select/v1/session"),
    ]);
    const mode = typeof flow?.gameData?.queue?.gameMode === "string" ? flow.gameData.queue.gameMode : null;
    const list = all.filter((s) => (!mode || s.modes.includes(mode)) && (!owned || owned.has(s.id)));
    for (const s of list) if (s.icon) this.imagePaths.set(`spell:${s.id}`, s.icon);
    const position = myPosition(cs);
    return list.filter((s) => s.id !== SMITE_SPELL_ID || smiteAllowed(position)).map(({ id, name }) => ({ id, name }));
  }

  /**
   * Spells for a champion slot of a Quickplay or Swiftplay lobby: there's no champion select yet, so
   * the mode comes from the lobby. Smite is included; it's only for the jungle role (smiteAllowed).
   */
  async slotSpells(mode: unknown): Promise<SpellOption[] | null> {
    const all = await this.allSpells();
    if (!all) return null;
    const owned = await this.ownedSpells();
    const inMode = (m: unknown) => all.filter((s) => typeof m === "string" && s.modes.includes(m) && (!owned || owned.has(s.id)));
    let list = inMode(mode);
    if (list.length < 2) list = inMode("CLASSIC"); // a mode the spell list doesn't name; both are Summoner's Rift
    for (const s of list) if (s.icon) this.imagePaths.set(`spell:${s.id}`, s.icon);
    return list.map(({ id, name }) => ({ id, name }));
  }

  /** Skins (and their chromas) I can use on my current champion; empty before I've picked. */
  async availableSkins(): Promise<SkinOption[] | null> {
    const http = this.http;
    if (!http) return null;
    const raw = await http.getOrNull<RawSkin[]>(CAROUSEL_PATH);
    if (!Array.isArray(raw) || http !== this.http) return null;
    const usable = (s: RawSkin) => isId(s.id) && s.unlocked === true && s.disabled !== true;
    const out: SkinOption[] = [];
    for (const s of raw.filter(usable)) {
      const id = s.id as number;
      const tile = assetPath(s.tilePath);
      if (tile) this.imagePaths.set(`skin:${id}`, tile);
      const chromas = (Array.isArray(s.childSkins) ? (s.childSkins as RawSkin[]) : []).filter(usable).map((c) => {
        const preview = assetPath(c.chromaPreviewPath);
        if (preview) this.imagePaths.set(`skin:${c.id as number}`, preview);
        return { id: c.id as number, name: text(c.name), color: color(c.colors) };
      });
      out.push({ id, name: s.isBase === true ? "Default" : text(s.name), isBase: s.isBase === true, chromas });
    }
    return out;
  }

  /** Every skin or chroma id the client currently lets me select. */
  async selectableSkinIds(): Promise<Set<number> | null> {
    const skins = await this.availableSkins();
    if (!skins) return null;
    return new Set(skins.flatMap((s) => [s.id, ...s.chromas.map((c) => c.id)]));
  }

  /** Rune paths, for names and icons on the phone. */
  async runeStyles(): Promise<RuneStyleOption[] | null> {
    if (this.styles) return this.styles;
    const http = this.http;
    const raw = http ? await http.getOrNull<RawStyle[]>("/lol-perks/v1/styles") : null;
    if (!Array.isArray(raw) || http !== this.http) return null;
    this.styles = raw
      .filter((s) => isId(s.id) && typeof s.name === "string")
      .map((s) => {
        const icon = assetPath(s.iconPath);
        if (icon) this.imagePaths.set(`style:${s.id as number}`, icon);
        return { id: s.id as number, name: text(s.name, 30) };
      });
    return this.styles;
  }

  /**
   * Every path with its rows of runes, and every rune's name and description, for the rune editor.
   * null when the client didn't answer or its data isn't a tree a page can be built from.
   */
  async runeTree(): Promise<RuneTree | null> {
    if (this.tree) return this.tree;
    const http = this.http;
    if (!http) return null;
    const [rawStyles, rawPerks] = await Promise.all([http.getOrNull<RawStyle[]>("/lol-perks/v1/styles"), http.getOrNull<RawPerk[]>("/lol-perks/v1/perks")]);
    if (!Array.isArray(rawStyles) || !Array.isArray(rawPerks) || http !== this.http) return null;
    const styles = rawStyles.map(parseStyle).filter((s): s is RuneTreeStyle => !!s);
    if (styles.length < 2) return null;
    for (const s of rawStyles) {
      const icon = isId(s.id) ? assetPath(s.iconPath) : null;
      if (icon) this.imagePaths.set(`style:${s.id as number}`, icon);
    }
    const used = new Set(styles.flatMap((s) => [...s.keystones, ...s.rows.flat(), ...s.shards.flat()]));
    const perks: RunePerk[] = [];
    for (const p of rawPerks) {
      if (!isId(p.id) || !used.has(p.id)) continue;
      const icon = assetPath(p.iconPath);
      if (icon) this.imagePaths.set(`perk:${p.id}`, icon);
      perks.push({ id: p.id, name: text(p.name, 40), desc: plainText(p.shortDesc) });
    }
    this.tree = { styles, perks };
    return this.tree;
  }

  /**
   * League's recommended pages for the champion I've picked or am hovering, in my assigned position
   * on this map. null = not in champ select or no champion yet; [] = League has none to offer.
   */
  async recommendations(): Promise<{ championId: number; list: RuneRecommendation[] } | null> {
    const http = this.http;
    if (!http) return null;
    const [session, flow] = await Promise.all([
      http.getOrNull<{ localPlayerCellId?: unknown; myTeam?: { cellId?: unknown; championId?: unknown; championPickIntent?: unknown; assignedPosition?: unknown }[] }>(
        "/lol-champ-select/v1/session",
      ),
      http.getOrNull<{ gameData?: { queue?: { mapId?: unknown } } }>("/lol-gameflow/v1/session"),
    ]);
    const me = Array.isArray(session?.myTeam) ? session.myTeam.find((m) => m?.cellId === session.localPlayerCellId) : undefined;
    if (!me) return null;
    const championId = isId(me.championId) ? me.championId : isId(me.championPickIntent) ? me.championPickIntent : 0;
    if (!championId) return null;
    const mapId = isId(flow?.gameData?.queue?.mapId) ? flow.gameData.queue.mapId : 11;
    // Live client (2026-11-13): League wants MIDDLE/UTILITY/...; anything else (lowercase too) silently
    // gets the champion's default role, which is also what NONE (blind pick, ARAM) is meant to give.
    const assigned = typeof me.assignedPosition === "string" && /^[a-z]{1,16}$/i.test(me.assignedPosition) ? me.assignedPosition.toUpperCase() : "";
    const raw = await http.getOrNull<RawRecommendation[]>(`/lol-perks/v1/recommended-pages/champion/${championId}/position/${assigned || "NONE"}/map/${mapId}`);
    if (http !== this.http) return null;
    const list = Array.isArray(raw) ? raw.slice(0, 6).map((r) => this.parseRecommendation(r)).filter((r): r is RuneRecommendation => !!r) : [];
    return { championId, list };
  }

  private parseRecommendation(r: RawRecommendation): RuneRecommendation | null {
    const primaryStyleId = [r.primaryPerkStyleId, r.primaryStyleId].find(isId);
    const subStyleId = [r.secondaryPerkStyleId, r.subStyleId].find(isId);
    const perkIds = Array.isArray(r.perks) ? r.perks.map((p) => p?.id) : Array.isArray(r.perkIds) ? r.perkIds : [];
    if (!primaryStyleId || !subStyleId || perkIds.length !== PAGE_PERKS || !perkIds.every(isId)) return null;
    const keystone = r.keystone && isId(r.keystone.id) ? r.keystone : r.perks?.[0];
    const keystoneId = isId(keystone?.id) ? keystone.id : (perkIds[0] as number);
    const icon = assetPath(keystone?.iconPath);
    if (icon) this.imagePaths.set(`perk:${keystoneId}`, icon);
    const position = typeof r.position === "string" && /^[A-Z]{1,16}$/i.test(r.position) ? r.position.toLowerCase() : "";
    return { primaryStyleId, subStyleId, perkIds: perkIds as number[], keystoneId, keystoneName: text(keystone?.name, 40), position };
  }

  /** The recommendations as the phone sees them. */
  async recommendedRunes(): Promise<RecommendedRunes[] | null> {
    const rec = await this.recommendations();
    if (!rec) return null;
    return rec.list.map((r, index) => ({
      championId: rec.championId,
      index,
      primaryStyleId: r.primaryStyleId,
      subStyleId: r.subStyleId,
      keystoneId: r.keystoneId,
      keystoneName: r.keystoneName,
      position: r.position,
    }));
  }

  /** Item icons from the client's item list (read once per connection). */
  private async listItems(): Promise<void> {
    const http = this.http;
    if (this.itemsListed || !http) return;
    const raw = await http.getOrNull<{ id?: unknown; iconPath?: unknown }[]>(ITEMS_PATH);
    if (!Array.isArray(raw) || http !== this.http) return;
    this.itemsListed = true;
    for (const item of raw) {
      const icon = isId(item?.id) ? assetPath(item.iconPath) : null;
      if (icon) this.imagePaths.set(`item:${item.id as number}`, icon);
    }
  }

  /** Image bytes for a spell, skin, rune path or rune id we listed before, or null. */
  async image(kind: ImageKind, id: number): Promise<{ type: string; body: Buffer } | null> {
    if (!isId(id)) return null;
    const key = `${kind}:${id}`;
    let path = this.imagePaths.get(key);
    if (!path) {
      // Not listed yet (e.g. the phone asked for an icon before opening the list): list now.
      // Any spell, not just mine: the end-of-game scoreboard shows everyone's.
      if (kind === "profile") this.imagePaths.set(key, `/lol-game-data/assets/v1/profile-icons/${id}.jpg`);
      else if (kind === "spell") for (const s of (await this.allSpells()) ?? []) s.icon && this.imagePaths.set(`spell:${s.id}`, s.icon);
      else if (kind === "item") await this.listItems();
      else if (kind === "skin") await this.availableSkins();
      else if (kind === "style") await this.runeStyles();
      else await this.runeTree();
      // A keystone League recommends that the tree doesn't list (shouldn't happen, but costs nothing).
      if (kind === "perk" && !this.imagePaths.has(key)) await this.recommendations();
      path = this.imagePaths.get(key);
    }
    const http = this.http;
    if (!path || !http) return null;
    const cached = this.images.get(key);
    if (cached) return cached;
    try {
      const res = await http.request("GET", path);
      if (res.status !== 200 || !res.contentType.includes("image") || http !== this.http) return null;
      if (this.images.size >= MAX_IMAGES) this.images.clear();
      // Cached with the type the client sent, so a second request answers the same as the first.
      const image = { type: res.contentType.split(";")[0]!.trim(), body: res.body };
      this.images.set(key, image);
      return image;
    } catch {
      return null;
    }
  }
}
