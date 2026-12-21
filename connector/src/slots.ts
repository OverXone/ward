/**
 * My two champion slots in modes where everyone chooses champion, role, spells and runes in the
 * lobby (Quickplay, Swiftplay: `gameConfig.showQuickPlaySlotSelection`).
 *
 * Endpoints (live client, 2026-12-21; only the reads were tried there):
 * - GET /lol-lobby/v1/lobby/members/localMember/player-slots   two slots, also before any is filled:
 *   {championId: 0, perks: "", positionPreference: "JUNGLE", skinId: 0, spell1: 0, spell2: 0}
 * - PUT the same path with the whole list (from the client's own API list, not tried live)
 * - GET /lol-perks/v1/quick-play-selections/champion/{id}/position/{MIDDLE}   runes League suggests
 *   for a slot, as the text a slot's `perks` holds: '{"perkIds":[9 ids],"perkStyle":n,"perkSubStyle":n}'
 *
 * The lobby itself carries the filled slots too (`localMember.playerSlots`), so the phone sees
 * changes made on the PC.
 */

import type { LcuHttp } from "./lcu/http";
import { SLOT_ROLES, type LobbySlot, type SlotRole } from "./shared/phone-api";
import { PAGE_PERKS } from "./shared/runes";

export const SLOTS_PATH = "/lol-lobby/v1/lobby/members/localMember/player-slots";
/** How many slots the phone shows when League hasn't listed any yet. */
const SLOT_COUNT = 2;

export interface RawSlot {
  championId?: unknown;
  skinId?: unknown;
  positionPreference?: unknown;
  perks?: unknown;
  spell1?: unknown;
  spell2?: unknown;
}

const num = (v: unknown) => (Number.isInteger(v) && (v as number) > 0 ? (v as number) : 0);
export const isSlotRole = (v: unknown): v is SlotRole => typeof v === "string" && (SLOT_ROLES as readonly string[]).includes(v);

export function slotView(raw: RawSlot | null | undefined): LobbySlot {
  const championId = num(raw?.championId);
  return {
    championId,
    // An empty slot can carry a role League remembered; it's still a useful start.
    role: isSlotRole(raw?.positionPreference) ? raw.positionPreference : null,
    spells: [num(raw?.spell1), num(raw?.spell2)],
  };
}

export function slotViews(raw: unknown): LobbySlot[] {
  const list = Array.isArray(raw) ? (raw as RawSlot[]) : [];
  return Array.from({ length: Math.min(4, Math.max(SLOT_COUNT, list.length)) }, (_, i) => slotView(list[i]));
}

/** Whether a slot's `perks` text holds a complete rune page. */
export function hasRunes(perks: unknown): perks is string {
  if (typeof perks !== "string" || perks.length > 1000) return false;
  try {
    const p = JSON.parse(perks) as { perkIds?: unknown; perkStyle?: unknown; perkSubStyle?: unknown } | null;
    return Array.isArray(p?.perkIds) && p.perkIds.length === PAGE_PERKS && p.perkIds.every((x) => num(x) > 0) && num(p.perkStyle) > 0 && num(p.perkSubStyle) > 0;
  } catch {
    return false;
  }
}

/** The runes League itself would put in a slot for this champion and role, or null. */
export async function suggestedRunes(http: LcuHttp, championId: number, role: SlotRole): Promise<string | null> {
  const perks = await http.getOrNull(`/lol-perks/v1/quick-play-selections/champion/${championId}/position/${role}`);
  return hasRunes(perks) ? perks : null;
}

/** A champion's own look, without a skin. Skin ids are the champion id followed by three digits. */
export const baseSkin = (championId: number) => championId * 1000;
