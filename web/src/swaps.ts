/** Wording for role swaps, pick-order swaps and champion trades. */

import type { ChampSelectPlayer, SwapKind } from "@shared/phone-api";
import { roleName, t } from "./i18n";
import { championName } from "./store";

export const swapTitle = (kind: SwapKind) =>
  t(kind === "position" ? "swapPosition" : kind === "pickOrder" ? "swapPickOrder" : "swapChampion");

const position = (p: ChampSelectPlayer) => roleName(p.position) || t("theirRole");

/** What the swap means for me, e.g. "You'd play Jungle, they'd play Support." */
export function swapOutcome(kind: SwapKind, me: ChampSelectPlayer | null, them: ChampSelectPlayer): string {
  if (kind === "position") {
    return me?.position ? t("youdPlayBoth", { theirs: position(them), mine: position(me) }) : t("youdPlay", { theirs: position(them) });
  }
  if (kind === "pickOrder") {
    if (them.pickTurn > 0 && me && me.pickTurn > 0) return t("youdPickBoth", { theirs: them.pickTurn, mine: me.pickTurn });
    return t("youdSwapOrder");
  }
  const theirs = championName(them.championId) || t("theirChampion");
  const mine = me ? championName(me.championId) : "";
  return mine ? t("youdGetFor", { theirs, mine }) : t("youdGet", { theirs });
}
