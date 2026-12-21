<script setup lang="ts">
import { SLOT_ROLES, SMITE_SPELL_ID, type LobbySlot, type SlotOptions, type SlotRole } from "@shared/phone-api";
import { computed, ref } from "vue";
import * as api from "../api";
import { roleName, t } from "../i18n";
import { app, championName, run, showToast } from "../store";
import AssetImage from "./AssetImage.vue";
import BottomSheet from "./BottomSheet.vue";
import ChampGrid from "./ChampGrid.vue";
import ChampIcon from "./ChampIcon.vue";

/**
 * My champion slots in a Quickplay or Swiftplay lobby: champion, role and spells for each. Nothing
 * goes to League until I save, because League only takes a whole slot.
 */
const props = defineProps<{ slots: LobbySlot[] }>();

/** The spells people usually take in a role, by id; the first ones available are the start. */
const FLASH = 4;
const USUAL: Record<SlotRole, number[]> = {
  TOP: [FLASH, 12, 14],
  JUNGLE: [FLASH, SMITE_SPELL_ID],
  MIDDLE: [FLASH, 14, 12],
  BOTTOM: [FLASH, 7, 21],
  UTILITY: [FLASH, 14, 3],
};

const editing = ref<number | null>(null);
const part = ref<"slot" | "champion" | 0 | 1>("slot");
const draft = ref<{ championId: number; role: SlotRole; spells: [number, number] }>({ championId: 0, role: "TOP", spells: [0, 0] });
const options = ref<SlotOptions | null>(null);
const busy = ref(false);

const spellsFor = (role: SlotRole) => (options.value?.spells ?? []).filter((s) => s.id !== SMITE_SPELL_ID || role === "JUNGLE");
const spellName = (id: number) => options.value?.spells.find((s) => s.id === id)?.name ?? "";

/** The chosen spells, with any that don't go with the role replaced. */
function fitSpells(role: SlotRole, wanted: [number, number]): [number, number] {
  const allowed = new Set(spellsFor(role).map((s) => s.id));
  const usual = [...USUAL[role], ...allowed].filter((id) => allowed.has(id));
  const out = wanted.map((id, i) => (allowed.has(id) && wanted.indexOf(id) === i ? id : 0)) as [number, number];
  if (role === "JUNGLE" && !out.includes(SMITE_SPELL_ID) && allowed.has(SMITE_SPELL_ID)) out[out[0] && !out[1] ? 1 : out[1] && !out[0] ? 0 : 1] = SMITE_SPELL_ID;
  for (const i of [0, 1] as const) if (!out[i]) out[i] = usual.find((id) => !out.includes(id)) ?? 0;
  return out;
}

async function open(i: number) {
  const slot = props.slots[i]!;
  editing.value = i;
  part.value = "slot";
  options.value = null;
  draft.value = { championId: slot.championId, role: slot.role ?? "TOP", spells: slot.spells };
  try {
    options.value = await api.fetchSlotOptions();
    draft.value.spells = fitSpells(draft.value.role, draft.value.spells);
  } catch (e) {
    showToast((e as Error).message);
    editing.value = null;
  }
}

function chooseRole(role: SlotRole) {
  draft.value.role = role;
  draft.value.spells = fitSpells(role, draft.value.spells);
}

function chooseChampion(id: number) {
  draft.value.championId = id;
  part.value = "slot";
}

function chooseSpell(at: 0 | 1, id: number) {
  const next: [number, number] = [...draft.value.spells];
  // Choosing the spell that's already in the other place swaps them, like League does.
  if (next[1 - at] === id) next[1 - at] = next[at];
  next[at] = id;
  draft.value.spells = next;
  part.value = "slot";
}

/** Junglers can't take Smite off. */
const locked = (at: 0 | 1) => draft.value.role === "JUNGLE" && draft.value.spells[at] === SMITE_SPELL_ID;

async function save() {
  if (editing.value === null || busy.value) return;
  const { championId, role, spells } = draft.value;
  busy.value = true;
  const ok = await run("lobby/slot", { slot: editing.value, championId, role, spell1Id: spells[0], spell2Id: spells[1] });
  busy.value = false;
  if (ok) editing.value = null;
}

const champions = computed(() => [...app.champions.values()].filter((c) => c.id < 10000).sort((a, b) => a.name.localeCompare(b.name)));
const enabled = computed(() => new Set(options.value?.champions ?? champions.value.map((c) => c.id)));
const title = computed(() => {
  if (part.value === "champion") return t("slotChampion");
  if (part.value !== "slot") return t("spell", { key: part.value === 0 ? "D" : "F" });
  return t("slotName", { n: (editing.value ?? 0) + 1 });
});
const back = () => (part.value === "slot" ? (editing.value = null) : (part.value = "slot"));
</script>

<template>
  <section class="slots" :aria-label="t('yourChampions')">
    <button v-for="(s, i) in slots" :key="i" class="slot" :class="{ empty: !s.championId }" @click="open(i)">
      <ChampIcon v-if="s.championId" :id="s.championId" :size="44" />
      <span v-else class="plus" aria-hidden="true">+</span>
      <span class="text">
        <span class="label">{{ t("slotName", { n: i + 1 }) }}</span>
        <span class="value">{{ s.championId ? championName(s.championId) : t("slotEmpty") }}</span>
        <span v-if="s.championId && s.role" class="role">{{ roleName(s.role) }}</span>
      </span>
    </button>
  </section>

  <BottomSheet v-if="editing !== null" :title="title" :done-label="part === 'slot' ? t('cancel') : t('back')" @close="back">
    <p v-if="!options" class="note">{{ t("slotLoading") }}</p>
    <ChampGrid
      v-else-if="part === 'champion'"
      :champions="champions"
      :enabled="enabled"
      :selected="draft.championId"
      mode="pick"
      :initial-role="draft.role"
      @choose="chooseChampion"
    />
    <div v-else-if="part !== 'slot'" class="spell-grid">
      <button
        v-for="s in spellsFor(draft.role)"
        :key="s.id"
        class="spell-option"
        :class="{ current: s.id === draft.spells[part] }"
        :disabled="locked((1 - part) as 0 | 1) && s.id === SMITE_SPELL_ID"
        @click="chooseSpell(part, s.id)"
      >
        <AssetImage kind="spell" :id="s.id" :width="48" :label="s.name" />
        <span class="spell-name">{{ s.name }}</span>
      </button>
    </div>
    <template v-else>
      <div class="roles" role="radiogroup" :aria-label="t('role')">
        <button v-for="r in SLOT_ROLES" :key="r" class="chip" role="radio" :class="{ on: r === draft.role }" :aria-checked="r === draft.role" @click="chooseRole(r)">
          {{ roleName(r) }}
        </button>
      </div>
      <button class="champion" @click="part = 'champion'">
        <ChampIcon v-if="draft.championId" :id="draft.championId" :size="56" />
        <span v-else class="plus" aria-hidden="true">+</span>
        <span class="value">{{ draft.championId ? championName(draft.championId) : t("slotEmpty") }}</span>
      </button>
      <div class="spells" role="group" :aria-label="t('slotSpells')">
        <button
          v-for="at in [0, 1] as const"
          :key="at"
          class="spell"
          :disabled="locked(at)"
          :aria-label="t('spellLabel', { key: at === 0 ? 'D' : 'F', name: spellName(draft.spells[at]) || t('spellNone') })"
          @click="part = at"
        >
          <AssetImage kind="spell" :id="draft.spells[at]" :width="40" :label="spellName(draft.spells[at]) || '?'" />
          <span class="spell-name">{{ spellName(draft.spells[at]) }}</span>
        </button>
      </div>
      <p class="note">{{ t("slotRunesNote") }}</p>
      <button class="btn btn-accept" :disabled="busy || !draft.championId || !draft.spells[0] || !draft.spells[1]" @click="save">{{ t("slotSave") }}</button>
    </template>
  </BottomSheet>
</template>

<style scoped>
.slots {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 10px;
}
.slot,
.champion,
.spell {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px 8px 8px;
  border-radius: var(--radius);
  border: 1px solid var(--border);
  background: var(--surface);
  text-align: left;
}
.slot {
  min-height: 62px;
}
.champion,
.spell {
  background: var(--surface-2);
}
.slot.empty {
  border-color: var(--gold);
}
.plus {
  flex: none;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  border: 2px dashed rgba(214, 180, 106, 0.5);
  color: var(--gold);
  font-size: 22px;
}
.text {
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.label {
  font-size: 11px;
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  white-space: nowrap;
}
.value {
  font-size: 15px;
  font-weight: 700;
  overflow: hidden;
  text-overflow: ellipsis;
}
.slot .value {
  white-space: nowrap;
}
.slot.empty .value {
  color: var(--gold);
  white-space: normal;
  font-size: 13px;
}
.role,
.note {
  margin: 0;
  font-size: 12px;
  color: var(--muted);
}
.roles {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.chip {
  min-height: 40px;
  padding: 0 14px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: transparent;
  font-weight: 600;
}
.chip.on {
  border-color: var(--gold);
  color: var(--gold);
}
.spells {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 10px;
}
.spell-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(72px, 1fr));
  gap: 8px;
}
.spell-option {
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 6px 2px;
  border-radius: 12px;
  border: 2px solid transparent;
  background: transparent;
}
.spell-option.current {
  border-color: var(--accept);
}
.spell-option:disabled {
  opacity: 0.45;
}
.spell-name {
  max-width: 100%;
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
