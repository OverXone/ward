<script setup lang="ts">
import { MAX_PREPICKS, PREPICK_ROLES, type PrepickList, type PrepickRole, type Role } from "@shared/phone-api";
import { computed, ref } from "vue";
import { app, championName, run } from "../store";
import BottomSheet from "./BottomSheet.vue";
import ChampGrid from "./ChampGrid.vue";
import ChampIcon from "./ChampIcon.vue";

/**
 * Pre-picks and pre-bans per role. In champ select Ward hovers the first one that's still
 * available for the role League gives me (never locks in). Each pick has its own bans, used on
 * my ban turn when that pick is the champion I intend to play; the role's "other bans" come after
 * them, or instead when I intend something else. Saved on the PC, so they work even if this
 * phone's screen is off.
 */
const props = defineProps<{ myRole: Role | null }>();
const emit = defineEmits<{ close: [] }>();

const LABEL: Record<PrepickRole, string> = {
  TOP: "Top",
  JUNGLE: "Jungle",
  MIDDLE: "Mid",
  BOTTOM: "Bot",
  UTILITY: "Support",
  ANY: "Any role",
};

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
  if (!slot) return "Pre-picks and bans";
  if (slot.kind === "pick") return `Pre-pick for ${LABEL[role.value]}`;
  if (slot.kind === "pickBan") return `Ban when playing ${championName(current.value.picks[slot.index]!)}`;
  return `Other ban for ${LABEL[role.value]}`;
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

/** The filled entries plus one empty slot to add another (up to the limit). */
const withEmpty = (list: number[]) => Array.from({ length: Math.min(MAX_PREPICKS, list.length + 1) }, (_, i) => list[i] ?? 0);
</script>

<template>
  <BottomSheet :title="title" :done-label="choosing ? 'Back' : 'Done'" @close="choosing ? (choosing = null) : emit('close')">
    <ChampGrid
      v-if="choosing"
      :champions="champions"
      :enabled="enabled"
      :selected="selected"
      :mode="choosing.kind === 'pick' ? 'pick' : 'ban'"
      @choose="choose"
    />
    <template v-else>
      <p class="note">Ward hovers these for you in champion select. You still lock in yourself.</p>
      <div class="roles" role="tablist" aria-label="Role">
        <button
          v-for="r in PREPICK_ROLES"
          :key="r"
          class="chip"
          role="tab"
          :class="{ on: r === role }"
          :aria-selected="r === role"
          @click="role = r"
        >
          {{ LABEL[r] }}<span v-if="hasAny(r)" class="dot" aria-label="(set)"></span>
        </button>
      </div>
      <p v-if="role === 'ANY'" class="note small">Used in blind pick, and after a role's own champions.</p>

      <section class="group">
        <h3 class="group-name">Picks, and what to ban when you play them</h3>
        <div v-for="(id, i) in withEmpty(current.picks)" :key="i" class="row">
          <div class="slot">
            <button
              class="pick"
              :class="{ empty: !id }"
              :disabled="busy || !champions.length"
              :aria-label="id ? `Change ${championName(id)}` : 'Add a pick'"
              @click="choosing = { kind: 'pick', index: i }"
            >
              <ChampIcon v-if="id" :id="id" :size="56" />
              <span v-else class="plus" aria-hidden="true">+</span>
              <span class="name">{{ id ? championName(id) : i === 0 ? "Add a pick" : "Backup pick" }}</span>
            </button>
            <button v-if="id" class="remove" :disabled="busy" :aria-label="`Remove ${championName(id)}`" @click="remove({ kind: 'pick', index: i })">×</button>
          </div>
          <div v-if="id" class="mini-slots" :aria-label="`Bans when playing ${championName(id)}`">
            <div v-for="(b, j) in withEmpty(current.pickBans[i] ?? [])" :key="j" class="slot">
              <button
                class="mini"
                :class="{ empty: !b }"
                :disabled="busy"
                :aria-label="b ? `Change ban ${championName(b)}` : `Add a ban for ${championName(id)}`"
                @click="choosing = { kind: 'pickBan', index: i, sub: j }"
              >
                <ChampIcon v-if="b" :id="b" :size="40" banned />
                <span v-else class="plus small-plus" aria-hidden="true">+</span>
                <span class="name">{{ b ? championName(b) : "Ban" }}</span>
              </button>
              <button v-if="b" class="remove" :disabled="busy" :aria-label="`Remove ban ${championName(b)}`" @click="remove({ kind: 'pickBan', index: i, sub: j })">×</button>
            </div>
          </div>
        </div>
      </section>

      <section class="group">
        <h3 class="group-name">Other bans</h3>
        <p class="note small">When you play something that isn't above, or after a pick's own bans.</p>
        <div class="slots">
          <div v-for="(id, i) in withEmpty(current.bans)" :key="i" class="slot">
            <button
              class="pick"
              :class="{ empty: !id }"
              :disabled="busy || !champions.length"
              :aria-label="id ? `Change ${championName(id)}` : 'Add a ban'"
              @click="choosing = { kind: 'ban', index: i }"
            >
              <ChampIcon v-if="id" :id="id" :size="56" banned />
              <span v-else class="plus" aria-hidden="true">+</span>
              <span class="name">{{ id ? championName(id) : "Add a ban" }}</span>
            </button>
            <button v-if="id" class="remove" :disabled="busy" :aria-label="`Remove ${championName(id)}`" @click="remove({ kind: 'ban', index: i })">×</button>
          </div>
        </div>
      </section>
      <p class="note small">If one is banned or taken, Ward tries the next.</p>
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
.remove {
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
</style>
