<script setup lang="ts">
import { AUTO_LOCK_BEFORE_MS, MAX_PREPICKS, PREPICK_ROLES, type PrepickList, type PrepickRole, type Role } from "@shared/phone-api";
import { computed, ref } from "vue";
import { roleName, t } from "../i18n";
import { app, championName, run } from "../store";
import BottomSheet from "./BottomSheet.vue";
import ChampGrid from "./ChampGrid.vue";
import ChampIcon from "./ChampIcon.vue";
import SwitchRow from "./SwitchRow.vue";

/**
 * Pre-picks and pre-bans per role. In champ select Ward hovers the first one that's still
 * available for the role League gives me (never locks in). Each pick has its own bans, used on
 * my ban turn when that pick is the champion I intend to play; the role's "other bans" come after
 * them, or instead when I intend something else. Auto-lock (picks and bans apart) locks in what
 * Ward hovered near the end of my turn. Saved on the PC, so they work even if this phone's
 * screen is off.
 */
const props = defineProps<{ myRole: Role | null }>();
const emit = defineEmits<{ close: [] }>();

const label = (r: PrepickRole) => (r === "ANY" ? t("roleAny") : roleName(r));

const role = ref<PrepickRole>(
  props.myRole && (PREPICK_ROLES as readonly string[]).includes(props.myRole) ? (props.myRole as PrepickRole) : "ANY",
);
/** The slot being filled: a pick, a ban for pick `index`, or one of the role's other bans. */
type Slot = { kind: "pick"; index: number } | { kind: "pickBan"; index: number; sub: number } | { kind: "ban"; index: number };
const choosing = ref<Slot | null>(null);
const busy = ref(false);

const EMPTY: PrepickList = { picks: [], pickBans: [], bans: [] };
const current = computed<PrepickList>(() => {
  const l = app.state?.prepicks?.[role.value] ?? EMPTY;
  return { picks: l.picks, pickBans: l.picks.map((_, i) => l.pickBans?.[i] ?? []), bans: l.bans };
});
const hasAny = (r: PrepickRole) => {
  const l = app.state?.prepicks?.[r];
  return !!(l?.picks.length || l?.bans.length);
};

const champions = computed(() => [...app.champions.values()].filter((c) => c.id < 10000).sort((a, b) => a.name.localeCompare(b.name)));
/** A pick can't be one of its own bans, so it's left out of that grid. */
const enabled = computed(() => {
  const ids = new Set(champions.value.map((c) => c.id));
  const slot = choosing.value;
  if (slot?.kind === "pickBan") ids.delete(current.value.picks[slot.index]!);
  return ids;
});
const selected = computed(() => {
  const slot = choosing.value;
  const l = current.value;
  if (!slot) return 0;
  if (slot.kind === "pick") return l.picks[slot.index] ?? 0;
  if (slot.kind === "ban") return l.bans[slot.index] ?? 0;
  return l.pickBans[slot.index]?.[slot.sub] ?? 0;
});
const title = computed(() => {
  const slot = choosing.value;
  if (!slot) return t("prepicksTitle");
  if (slot.kind === "pick") return t("prepickFor", { role: label(role.value) });
  if (slot.kind === "pickBan") return t("banWhenPlaying", { name: championName(current.value.picks[slot.index]!) });
  return t("otherBanFor", { role: label(role.value) });
});

const copy = (l: PrepickList): PrepickList => ({ picks: [...l.picks], pickBans: l.pickBans.map((b) => [...b]), bans: [...l.bans] });

async function save(list: PrepickList) {
  busy.value = true;
  await run("settings/prepicks", { role: role.value, picks: list.picks, pickBans: list.pickBans, bans: list.bans });
  busy.value = false;
}

/** Puts `id` at position `index` of `arr`, moving it there if it's elsewhere in the list. */
function place(arr: number[], index: number, id: number): number[] {
  const out = arr.filter((x, i) => x !== id || i === index);
  if (index < out.length) out[index] = id;
  else out.push(id);
  return [...new Set(out)].slice(0, MAX_PREPICKS);
}

function removePick(l: PrepickList, i: number): void {
  l.picks.splice(i, 1);
  l.pickBans.splice(i, 1);
}

async function choose(id: number) {
  const slot = choosing.value;
  if (!slot) return;
  choosing.value = null;
  const l = copy(current.value);
  if (slot.kind === "pick") {
    const was = l.picks.indexOf(id);
    // Moving a pick to another slot keeps its bans; a new champion starts with none.
    const moved = was >= 0 && was !== slot.index ? l.pickBans[was]! : null;
    if (moved) removePick(l, was);
    const index = Math.min(slot.index - (moved && was < slot.index ? 1 : 0), l.picks.length);
    if (l.picks[index] !== id) {
      if (index < l.picks.length) l.pickBans[index] = moved ?? [];
      else l.pickBans.push(moved ?? []);
      l.picks[index] = id;
    }
    l.pickBans[index] = l.pickBans[index]!.filter((b) => b !== id);
    l.bans = l.bans.filter((b) => b !== id); // a champion is a pick or a ban for a role, not both
  } else if (slot.kind === "pickBan") {
    l.pickBans[slot.index] = place(l.pickBans[slot.index] ?? [], slot.sub, id);
  } else {
    l.bans = place(l.bans, slot.index, id);
    const was = l.picks.indexOf(id);
    if (was >= 0) removePick(l, was);
  }
  await save(l);
}

async function remove(slot: Slot) {
  const l = copy(current.value);
  if (slot.kind === "pick") removePick(l, slot.index);
  else if (slot.kind === "pickBan") l.pickBans[slot.index]!.splice(slot.sub, 1);
  else l.bans.splice(slot.index, 1);
  await save(l);
}

/** Swaps the entry at `slot` with the one before it. A pick takes its own bans along. */
async function moveEarlier(slot: Slot) {
  const i = slot.kind === "pickBan" ? slot.sub : slot.index;
  if (i < 1) return;
  const l = copy(current.value);
  const swap = <T,>(arr: T[]) => ([arr[i - 1], arr[i]] = [arr[i]!, arr[i - 1]!]);
  if (slot.kind === "pick") {
    swap(l.picks);
    swap(l.pickBans);
  } else if (slot.kind === "pickBan") swap(l.pickBans[slot.index]!);
  else swap(l.bans);
  await save(l);
}

const lockSeconds = AUTO_LOCK_BEFORE_MS / 1000;
async function toggleAutoLock(type: "pick" | "ban") {
  const now = app.state?.autoLock;
  if (!now) return;
  busy.value = true;
  await run("settings/auto-lock", { pick: type === "pick" ? !now.pick : now.pick, ban: type === "ban" ? !now.ban : now.ban });
  busy.value = false;
}

/** The filled entries plus one empty slot to add another (up to the limit). */
const withEmpty = (list: number[]) => Array.from({ length: Math.min(MAX_PREPICKS, list.length + 1) }, (_, i) => list[i] ?? 0);
</script>

<template>
  <BottomSheet :title="title" :done-label="choosing ? t('back') : t('done')" @close="choosing ? (choosing = null) : emit('close')">
    <ChampGrid
      v-if="choosing"
      :champions="champions"
      :enabled="enabled"
      :selected="selected"
      :mode="choosing.kind === 'pick' ? 'pick' : 'ban'"
      :initial-role="choosing.kind === 'pick' && role !== 'ANY' ? role : null"
      @choose="choose"
    />
    <template v-else>
      <p class="note">{{ t("prepickNote") }}</p>
      <div class="roles" role="tablist" :aria-label="t('role')">
        <button
          v-for="r in PREPICK_ROLES"
          :key="r"
          class="chip"
          role="tab"
          :class="{ on: r === role }"
          :aria-selected="r === role"
          @click="role = r"
        >
          {{ label(r) }}<span v-if="hasAny(r)" class="dot" :aria-label="t('roleIsSet')"></span>
        </button>
      </div>
      <p v-if="role === 'ANY'" class="note small">{{ t("anyRoleNote") }}</p>

      <section class="group">
        <h3 class="group-name">{{ t("picksHeading") }}</h3>
        <div v-for="(id, i) in withEmpty(current.picks)" :key="i" class="row">
          <div class="slot">
            <button
              class="pick"
              :class="{ empty: !id }"
              :disabled="busy || !champions.length"
              :aria-label="id ? t('changeChampion', { name: championName(id) }) : t('addPick')"
              @click="choosing = { kind: 'pick', index: i }"
            >
              <ChampIcon v-if="id" :id="id" :size="56" />
              <span v-else class="plus" aria-hidden="true">+</span>
              <span class="name">{{ id ? championName(id) : i === 0 ? t("addPick") : t("backupPick") }}</span>
            </button>
            <button v-if="id" class="remove" :disabled="busy" :aria-label="t('removeChampion', { name: championName(id) })" @click="remove({ kind: 'pick', index: i })">×</button>
            <button v-if="id && i > 0" class="move" :disabled="busy" :aria-label="t('moveEarlier', { name: championName(id) })" @click="moveEarlier({ kind: 'pick', index: i })">↑</button>
          </div>
          <div v-if="id" class="mini-slots" :aria-label="t('bansWhenPlaying', { name: championName(id) })">
            <div v-for="(b, j) in withEmpty(current.pickBans[i] ?? [])" :key="j" class="slot">
              <button
                class="mini"
                :class="{ empty: !b }"
                :disabled="busy"
                :aria-label="b ? t('changeBan', { name: championName(b) }) : t('addBanFor', { name: championName(id) })"
                @click="choosing = { kind: 'pickBan', index: i, sub: j }"
              >
                <ChampIcon v-if="b" :id="b" :size="40" banned />
                <span v-else class="plus small-plus" aria-hidden="true">+</span>
                <span class="name">{{ b ? championName(b) : t("ban") }}</span>
              </button>
              <button v-if="b" class="remove" :disabled="busy" :aria-label="t('removeBan', { name: championName(b) })" @click="remove({ kind: 'pickBan', index: i, sub: j })">×</button>
              <button v-if="b && j > 0" class="move" :disabled="busy" :aria-label="t('moveEarlier', { name: championName(b) })" @click="moveEarlier({ kind: 'pickBan', index: i, sub: j })">‹</button>
            </div>
          </div>
        </div>
      </section>

      <section class="group">
        <h3 class="group-name">{{ t("otherBans") }}</h3>
        <p class="note small">{{ t("otherBansNote") }}</p>
        <div class="slots">
          <div v-for="(id, i) in withEmpty(current.bans)" :key="i" class="slot">
            <button
              class="pick"
              :class="{ empty: !id }"
              :disabled="busy || !champions.length"
              :aria-label="id ? t('changeChampion', { name: championName(id) }) : t('addBan')"
              @click="choosing = { kind: 'ban', index: i }"
            >
              <ChampIcon v-if="id" :id="id" :size="56" banned />
              <span v-else class="plus" aria-hidden="true">+</span>
              <span class="name">{{ id ? championName(id) : t("addBan") }}</span>
            </button>
            <button v-if="id" class="remove" :disabled="busy" :aria-label="t('removeChampion', { name: championName(id) })" @click="remove({ kind: 'ban', index: i })">×</button>
            <button v-if="id && i > 0" class="move" :disabled="busy" :aria-label="t('moveEarlier', { name: championName(id) })" @click="moveEarlier({ kind: 'ban', index: i })">‹</button>
          </div>
        </div>
      </section>
      <p class="note small">{{ t("tryNext") }}</p>

      <section class="group">
        <h3 class="group-name">{{ t("autoLockHeading") }}</h3>
        <SwitchRow :label="t('autoLockPick')" :on="!!app.state?.autoLock.pick" :disabled="busy || !app.state" @toggle="toggleAutoLock('pick')" />
        <SwitchRow :label="t('autoLockBan')" :on="!!app.state?.autoLock.ban" :disabled="busy || !app.state" @toggle="toggleAutoLock('ban')" />
        <p class="note small">{{ t("autoLockHint", { seconds: lockSeconds }) }}</p>
      </section>
    </template>
  </BottomSheet>
</template>

<style scoped>
.note {
  margin: 0;
  color: var(--muted);
  font-size: 14px;
}
.small {
  font-size: 13px;
}
.roles {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.chip {
  position: relative;
  padding: 8px 12px;
  min-height: 40px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: inherit;
  font: inherit;
  font-size: 14px;
  font-weight: 600;
}
.chip.on {
  border-color: var(--gold);
  color: var(--gold);
}
.dot {
  display: inline-block;
  width: 6px;
  height: 6px;
  margin-left: 6px;
  vertical-align: middle;
  border-radius: 50%;
  background: var(--gold);
}
.group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.group-name {
  margin: 4px 0 0;
  font-size: 13px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--muted);
}
.slots {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}
.slot {
  position: relative;
}
.pick {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 8px 4px;
  min-height: 96px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: inherit;
  font: inherit;
}
.pick.empty {
  border-style: dashed;
  justify-content: center;
}
.plus {
  font-size: 28px;
  line-height: 1;
  color: var(--muted);
}
.name {
  font-size: 12px;
  text-align: center;
  overflow-wrap: anywhere;
}
.row {
  display: grid;
  grid-template-columns: 96px 1fr;
  gap: 10px;
  align-items: start;
}
.mini-slots {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
}
.mini {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 6px 2px;
  min-height: 72px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: inherit;
  font: inherit;
}
.mini.empty {
  border-style: dashed;
  justify-content: center;
}
.small-plus {
  font-size: 20px;
}
.remove,
.move {
  position: absolute;
  top: -6px;
  right: -6px;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: 1px solid var(--border);
  background: var(--surface);
  color: inherit;
  font-size: 16px;
  line-height: 1;
}
.move {
  right: auto;
  left: -6px;
  color: var(--gold);
}
</style>
