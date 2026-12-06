<script setup lang="ts">
import type { RecommendedRunes, RunePageView, RunesView, RuneStyleOption } from "@shared/phone-api";
import type { RuneTree } from "@shared/runes";
import { computed, ref } from "vue";
import * as api from "../api";
import { roleName, t } from "../i18n";
import { championName, run, showToast } from "../store";
import AssetImage from "./AssetImage.vue";
import BottomSheet from "./BottomSheet.vue";
import RuneEditor from "./RuneEditor.vue";

/**
 * Choose the active rune page, apply one League recommends for my champion (champ select only),
 * or open the rune editor on one of my pages or a new one.
 */
const props = defineProps<{ runes: RunesView; championId: number }>();
const emit = defineEmits<{ close: [] }>();

const styles = ref<RuneStyleOption[]>([]);
void api.fetchRuneStyles().then((s) => (styles.value = s), () => {});
const styleName = (id: number) => styles.value.find((s) => s.id === id)?.name ?? "";

const recommended = ref<RecommendedRunes[]>([]);
if (props.championId > 0) {
  void api.fetchRecommendedRunes().then(
    (list) => (recommended.value = list.filter((r) => r.championId === props.championId)),
    () => {},
  );
}

// Loaded as soon as the sheet opens, so the editor opens at once.
const tree = ref<RuneTree | null>(null);
void api.fetchRuneTree().then((tr) => (tree.value = tr), () => {});
const canAddPage = ref<boolean | null>(null);
void api.fetchRuneInventory().then((inv) => (canAddPage.value = inv.canAddPage), () => {});

/** The page being edited (null = a new page); undefined = the editor is closed. */
const editing = ref<RunePageView | null | undefined>(undefined);
const opening = ref(false);
async function edit(page: RunePageView | null) {
  if (busy.value || opening.value) return;
  if (!tree.value) {
    opening.value = true;
    try {
      tree.value = await api.fetchRuneTree();
    } catch (e) {
      showToast((e as Error).message);
      return;
    } finally {
      opening.value = false;
    }
  }
  editing.value = page;
}
function closeEditor() {
  editing.value = undefined;
  // A page may have been added or deleted.
  void api.fetchRuneInventory().then((inv) => (canAddPage.value = inv.canAddPage), () => {});
}

const mine = computed(() => props.runes.pages.filter((p) => p.isEditable));
const presets = computed(() => props.runes.pages.filter((p) => !p.isEditable));
const busy = ref<string | null>(null);

async function choose(page: RunePageView) {
  if (busy.value) return;
  if (page.isCurrent) return emit("close");
  busy.value = page.handle;
  const ok = await run("runes/select", { page: page.handle });
  busy.value = null;
  if (ok) emit("close");
}

async function apply(r: RecommendedRunes) {
  if (busy.value) return;
  busy.value = `rec:${r.index}`;
  const ok = await run("runes/recommended", { championId: r.championId, index: r.index });
  busy.value = null;
  if (ok) emit("close");
}
</script>

<template>
  <BottomSheet :title="t('runes')" @close="emit('close')">
    <template v-if="recommended.length">
      <h3 class="group">{{ t("runesRecommendedFor", { champion: championName(championId) }) }}</h3>
      <button v-for="r in recommended" :key="r.index" class="row" :disabled="!!busy" @click="apply(r)">
        <AssetImage kind="perk" :id="r.keystoneId" :width="36" :label="r.keystoneName" class="round" />
        <span class="text">
          <span class="name">{{ r.keystoneName || styleName(r.primaryStyleId) }}</span>
          <span class="meta">{{ [r.position ? roleName(r.position) : "", `${styleName(r.primaryStyleId)} + ${styleName(r.subStyleId)}`].filter(Boolean).join(" · ") }}</span>
        </span>
        <span v-if="busy === `rec:${r.index}`" class="state">{{ t("runesSaving") }}</span>
      </button>
      <p class="note">{{ t("runesSavedTo", { champion: championName(championId) }) }}</p>
    </template>

    <h3 v-if="mine.length || canAddPage !== false" class="group">{{ t("runesYourPages") }}</h3>
    <div v-for="p in mine" :key="p.handle" class="page" :class="{ current: p.isCurrent }">
      <button class="pick" :disabled="!!busy" @click="choose(p)">
        <span class="styles">
          <AssetImage v-if="p.perkIds[0]" kind="perk" :id="p.perkIds[0]" :width="34" :label="styleName(p.primaryStyleId)" class="round key" />
          <AssetImage v-else kind="style" :id="p.primaryStyleId" :width="30" :label="styleName(p.primaryStyleId)" class="round" />
          <AssetImage kind="style" :id="p.subStyleId" :width="18" :label="styleName(p.subStyleId)" class="round sub" />
        </span>
        <span class="text">
          <span class="name">{{ p.name }}</span>
          <span v-if="!p.isValid" class="meta warn">{{ t("runesIncomplete") }}</span>
          <span v-else-if="styles.length" class="meta">{{ styleName(p.primaryStyleId) }} + {{ styleName(p.subStyleId) }}</span>
        </span>
        <span v-if="p.isCurrent" class="state on" :aria-label="t('runesCurrent')">✓</span>
      </button>
      <button class="edit" :disabled="!!busy || opening" :aria-label="t('runesEdit', { name: p.name })" @click="edit(p)">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path d="M4 20h4L19 9l-4-4L4 16v4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
          <path d="M13.5 6.5l4 4" stroke="currentColor" stroke-width="2" />
        </svg>
      </button>
    </div>
    <button v-if="canAddPage !== false" class="new" :disabled="!!busy || opening" @click="edit(null)">
      <span class="plus" aria-hidden="true">+</span>{{ opening ? t("runesLoading") : t("runesNewPage") }}
    </button>
    <p v-else class="note">{{ t("runesPagesUsed") }}</p>

    <h3 v-if="presets.length" class="group">{{ t("runesPresets") }}</h3>
    <button v-for="p in presets" :key="p.handle" class="row" :class="{ current: p.isCurrent }" :disabled="!!busy" @click="choose(p)">
      <span class="styles">
        <AssetImage kind="style" :id="p.primaryStyleId" :width="30" :label="styleName(p.primaryStyleId)" class="round" />
      </span>
      <span class="text">
        <span class="name">{{ p.name }}</span>
      </span>
      <span v-if="p.isCurrent" class="state on" :aria-label="t('runesCurrent')">✓</span>
    </button>

    <p v-if="!runes.pages.length" class="note">{{ t("runesNoPages") }}</p>
  </BottomSheet>
  <RuneEditor v-if="editing !== undefined && tree" :tree="tree" :page="editing" @close="closeEditor" />
</template>

<style scoped>
.group {
  margin: 6px 0 0;
  font-size: 12px;
  font-weight: 700;
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 0.08em;
}
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 56px;
  padding: 8px 12px;
  border-radius: 12px;
  border: 2px solid var(--border);
  background: var(--surface-2);
  color: var(--text);
  font: inherit;
  text-align: left;
  flex: none;
}
.row.current,
.page.current {
  border-color: var(--accept);
  background: rgba(34, 195, 120, 0.12);
}
.row:disabled,
.pick:disabled {
  opacity: 0.7;
}
/* One of my pages: tap to make it current, or the pencil to edit it. */
.page {
  display: flex;
  align-items: stretch;
  min-height: 56px;
  border-radius: 12px;
  border: 2px solid var(--border);
  background: var(--surface-2);
  flex: none;
  overflow: hidden;
}
.pick {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 4px 8px 12px;
  background: none;
  color: var(--text);
  font: inherit;
  text-align: left;
}
.edit {
  width: 52px;
  flex: none;
  display: grid;
  place-items: center;
  background: none;
  color: var(--muted);
  border-left: 1px solid var(--border);
}
.edit:active:not(:disabled) {
  color: var(--text);
  background: rgba(255, 255, 255, 0.04);
}
.new {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 52px;
  flex: none;
  border-radius: 12px;
  border: 2px dashed var(--border);
  background: none;
  color: var(--gold);
  font-weight: 700;
}
.new:disabled {
  opacity: 0.6;
}
.plus {
  font-size: 22px;
  line-height: 1;
}
.styles {
  position: relative;
  width: 38px;
  height: 34px;
  flex: none;
}
.styles .sub {
  position: absolute;
  right: 0;
  bottom: 0;
}
.row .round,
.page .round {
  border-radius: 50%;
}
.styles .key {
  position: absolute;
  left: -2px;
  top: -2px;
  background: transparent;
}
.text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.name {
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.meta {
  font-size: 12px;
  color: var(--muted);
}
.meta.warn {
  color: var(--gold);
}
.state {
  font-size: 13px;
  color: var(--muted);
}
.state.on {
  color: var(--accept);
  font-size: 20px;
  font-weight: 800;
}
.note {
  margin: 0;
  font-size: 12px;
  color: var(--muted);
}
</style>
