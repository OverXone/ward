/**
 * Champion list + icons, served from the League client itself so the phone
 * needs no internet access. Cached per LCU connection.
 */

import type { LcuHttp } from "./lcu/http";
import { CHAMPION_POSITIONS, type ChampionPosition, type ChampionSummary } from "./shared/phone-api";

const SUMMARY_PATH = "/lol-game-data/assets/v1/champion-summary.json";
/** { "<championId>": { recommendedPositions: ["MIDDLE", "UTILITY"] } } on a live client (2026-12-06). */
const POSITIONS_PATH = "/lol-perks/v1/recommended-champion-positions";
const MAX_ICON_CACHE = 400;
const ROLES_RETRY_MS = 30_000;

/** The champion's roles from the client's positions map, in League's filter order; [] if unknown. */
export function positionsOf(map: unknown, id: number): ChampionPosition[] {
  if (!map || typeof map !== "object") return [];
  const entry = (map as Record<string, unknown>)[String(id)];
  const raw = entry && typeof entry === "object" ? (entry as { recommendedPositions?: unknown }).recommendedPositions : null;
  if (!Array.isArray(raw)) return [];
  const have = new Set(raw.map((p) => String(p).toUpperCase()));
  return CHAMPION_POSITIONS.filter((p) => have.has(p));
}

export class Champions {
  private summary: ChampionSummary[] | null = null;
  private ids = new Set<number>();
  private icons = new Map<number, Buffer>();
  private loading: Promise<ChampionSummary[] | null> | null = null;
  private http: LcuHttp | null = null;
  /** When to ask again for roles the client didn't have yet (0: have them, or not loaded). */
  private retryRolesAt = 0;

  attach(http: LcuHttp | null): void {
    this.http = http;
    this.summary = null;
    this.retryRolesAt = 0;
    this.ids.clear();
    this.icons.clear();
    this.loading = null;
  }

  detach(): void {
    this.attach(null);
  }

  async list(): Promise<ChampionSummary[] | null> {
    // A list loaded before the client knew the roles is reloaded now and then until it does.
    if (this.summary && (this.retryRolesAt === 0 || Date.now() < this.retryRolesAt || this.loading)) return this.summary;
    const http = this.http;
    if (!http) return null;
    if (this.loading) return this.loading;
    const loading = (async () => {
      const [raw, positions] = await Promise.all([
        http.getOrNull<{ id?: unknown; name?: unknown; alias?: unknown }[]>(SUMMARY_PATH),
        // Roles are a nice-to-have: without them the phone just hides its role filter.
        http.getOrNull<unknown>(POSITIONS_PATH).catch(() => null),
      ]);
      if (!Array.isArray(raw)) return null;
      const list = raw
        .filter((c) => Number.isInteger(c.id) && (c.id as number) > 0 && typeof c.name === "string")
        .map((c) => ({
          id: c.id as number,
          name: String(c.name).slice(0, 40),
          alias: String(c.alias ?? "").slice(0, 40),
          positions: positionsOf(positions, c.id as number),
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
      if (http !== this.http) return null;
      this.retryRolesAt = list.some((c) => c.positions.length) ? 0 : Date.now() + ROLES_RETRY_MS;
      this.summary = list;
      this.ids = new Set(list.map((c) => c.id));
      return list;
    })().finally(() => {
      // A load from before a reconnect must not clear the one that replaced it.
      if (this.loading === loading) this.loading = null;
    });
    this.loading = loading;
    return loading;
  }

  /** PNG bytes, or null if the id is not a real champion or the client has no icon. */
  async icon(id: number): Promise<Buffer | null> {
    if (!Number.isInteger(id) || id <= 0) return null;
    const cached = this.icons.get(id);
    if (cached) return cached;
    await this.list();
    if (!this.ids.has(id) || !this.http) return null;
    const http = this.http;
    try {
      const res = await http.request("GET", `/lol-game-data/assets/v1/champion-icons/${id}.png`);
      if (res.status !== 200 || !res.contentType.includes("image")) return null;
      if (http !== this.http) return null;
      if (this.icons.size >= MAX_ICON_CACHE) this.icons.clear();
      this.icons.set(id, res.body);
      return res.body;
    } catch {
      return null;
    }
  }
}
