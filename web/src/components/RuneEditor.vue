<script setup lang="ts">
import type { RunePageView } from "@shared/phone-api";
import { pageProblem, RUNE_PAGE_NAME_MAX, rowOf, type RuneTree, type RuneTreeStyle } from "@shared/runes";
import { computed, reactive, ref } from "vue";
import { t } from "../i18n";
import { app, champSelectSecondsLeft, clock, run } from "../store";
import AssetImage from "./AssetImage.vue";

/**
 * League's rune editor on the phone: change the runes and name of one of my pages, or build a new
 * one (page = null). Same rules as the client (see shared/runes.ts); the connector checks them again.
 */
const props = defineProps<{ tree: RuneTree; page: RunePageView | null }>();
const emit = defineEmits<{ close: [] }>();

/** Each path's colour in League's own editor. */
const PATH_COLORS: Record<number, string> = { 8000: "#c8aa6e", 8100: "#dc4b4b", 8200: "#9faafc", 8300: "#49aab9", 8400: "#a1d586" };
const pathColor = (id: number) => PATH_COLORS[id] ?? "#d6b46a";
const SHARD_ROWS = ["runesShardOffense", "runesShardFlex", "runesShardDefense"] as const;

const styleById = (id: number): RuneTreeStyle | null => props.tree.styles.find((s) => s.id === id) ?? null;
const perks = new Map(props.tree.perks.map((p) => [p.id, p]));
const perkName = (id: number) => perks.get(id)?.name ?? "";

interface Draft {
  name: string;
  primary: number;
  sub: number;
  keystone: number;
  rows: number[];
  /** Secondary runes, oldest pick first (a third pick replaces the oldest, like League). */
  subPicks: number[];
  shards: number[];
}

const subAllowed = (primary: RuneTreeStyle | null, subId: number) =>
  !!primary && subId !== primary.id && !!styleById(subId) && (!primary.subStyles.length || primary.subStyles.includes(subId));

/** A draft from a page's runes, keeping every rune that still fits where it is. */
function draftFrom(name: string, primaryId: number, subId: number, ids: readonly number[]): Draft {
  const p = styleById(primaryId);
  const empty: Draft = { name, primary: p?.id ?? 0, sub: 0, keystone: 0, rows: [0, 0, 0], subPicks: [], shards: [0, 0, 0] };
  if (!p) return empty;
  // Runes and keystones belong to one path each, so they're found wherever they sit; shards repeat
  // across rows (Adaptive Force is in two), so those go by position.
  const runes = ids.slice(0, 6);
  const sub = subAllowed(p, subId) ? styleById(subId)! : null;
  const subPicks: number[] = [];
  for (const id of runes) {
    const row = sub ? rowOf(sub.rows, id) : -1;
    if (row < 0) continue;
    const same = subPicks.findIndex((x) => rowOf(sub!.rows, x) === row);
    if (same >= 0) subPicks.splice(same, 1);
    subPicks.push(id);
  }
  return {
    ...empty,
    sub: sub?.id ?? 0,
    keystone: runes.find((id) => p.keystones.includes(id)) ?? 0,
    rows: p.rows.map((row) => runes.find((id) => row.includes(id)) ?? 0),
    subPicks: subPicks.slice(-2),
    shards: p.shards.map((row, i) => (row.includes(ids[6 + i] ?? 0) ? ids[6 + i]! : 0)),
  };
}

function initialDraft(): Draft {
  if (props.page) return draftFrom(props.page.name, props.page.primaryStyleId, props.page.subStyleId, props.page.perkIds);
  // A new page starts as League's own page for the first path, ready to save or change.
  const first = props.tree.styles[0]!;
  return draftFrom(t("runesNewPageName"), first.id, first.defaultSubStyle, first.defaultPerks);
}

const initial = initialDraft();
const d = reactive<Draft>(structuredClone(initial));

const primary = computed(() => styleById(d.primary));
const sub = computed(() => styleById(d.sub));
const subChoices = computed(() => props.tree.styles.filter((s) => subAllowed(primary.value, s.id)));

/** The rune (or path) whose description the card at the bottom shows. */
const focus = ref<{ kind: "perk" | "style"; id: number } | null>(d.keystone ? { kind: "perk", id: d.keystone } : null);
const focusInfo = computed(() => {
  const f = focus.value;
  if (!f) return null;
  if (f.kind === "style") {
    const s = styleById(f.id);
    return s ? { kind: f.kind, id: s.id, name: s.name, desc: s.tooltip } : null;
  }
  const p = perks.get(f.id);
  return p ? { kind: f.kind, id: p.id, name: p.name, desc: p.desc } : null;
});

// ---------- choosing, with League's rules ----------

function choosePrimary(id: number) {
  focus.value = { kind: "style", id };
  if (id === d.primary) return;
  const old = d.primary;
  const next = styleById(id);
  d.primary = id;
  d.keystone = 0;
  d.rows = [0, 0, 0];
  // The old primary becomes the secondary when the new primary was the secondary (League swaps them).
  if (d.sub === id || !subAllowed(next, d.sub)) {
    d.sub = subAllowed(next, old) ? old : (props.tree.styles.find((s) => subAllowed(next, s.id))?.id ?? 0);
    d.subPicks = [];
  }
  d.shards = d.shards.map((x, i) => (next?.shards[i]?.includes(x) ? x : 0));
}

function chooseSub(id: number) {
  focus.value = { kind: "style", id };
  if (id === d.sub) return;
  d.sub = id;
  d.subPicks = [];
}

function pickKeystone(id: number) {
  focus.value = { kind: "perk", id };
  d.keystone = id;
}

function pickRow(row: number, id: number) {
  focus.value = { kind: "perk", id };
  d.rows[row] = id;
}

function pickSub(id: number) {
  focus.value = { kind: "perk", id };
  const s = sub.value;
  if (!s || d.subPicks.includes(id)) return;
  const row = rowOf(s.rows, id);
  const picks = d.subPicks.filter((x) => rowOf(s.rows, x) !== row);
  picks.push(id);
  d.subPicks = picks.slice(-2);
}

function pickShard(row: number, id: number) {
  focus.value = { kind: "perk", id };
  d.shards[row] = id;
}

// ---------- the page as League wants it ----------

const perkIds = computed(() => {
  const s = sub.value;
  const subs = s ? [...d.subPicks].sort((a, b) => rowOf(s.rows, a) - rowOf(s.rows, b)) : d.subPicks;
  return [d.keystone, ...d.rows, ...subs, ...d.shards];
});
const missing = computed(() => (d.keystone ? 0 : 1) + d.rows.filter((x) => !x).length + (2 - d.subPicks.length) + d.shards.filter((x) => !x).length);

const cleanName = computed(() => d.name.replace(/\s+/g, " ").trim());
const nameTooLong = computed(() => [...cleanName.value].length > RUNE_PAGE_NAME_MAX);
/** An existing page keeps its name (League may allow longer ones than Ward) unless it's edited here. */
const nameChanged = computed(() => !props.page || cleanName.value !== props.page.name);
const nameProblem = computed(() => {
  if (!nameChanged.value) return null;
  if (!cleanName.value) return t("runesNameNeeded");
  if (nameTooLong.value) return t("runesNameTooLong", { max: RUNE_PAGE_NAME_MAX });
  return null;
});

const dirty = computed(() => !props.page || JSON.stringify(d) !== JSON.stringify(initial));
const valid = computed(() => missing.value === 0 && !pageProblem(props.tree, { primaryStyleId: d.primary, subStyleId: d.sub, perkIds: perkIds.value }));
const canSave = computed(() => valid.value && !nameProblem.value && dirty.value);
/** What still stands between the page and Save: a problem to fix (warn) or nothing changed yet. */
const status = computed(() => {
  if (missing.value) return { text: t("runesToPick", { n: missing.value }), warn: true };
  if (nameProblem.value) return { text: nameProblem.value, warn: true };
  if (!dirty.value) return { text: t("runesUnchanged"), warn: false };
  return null;
});

const inChampSelect = computed(() => app.state?.phase === "ChampSelect" && !!app.state.champSelect && !app.state.champSelect.isInfinite);
const secondsLeft = computed(() => champSelectSecondsLeft());

// ---------- saving, deleting, leaving ----------

const busy = ref<"save" | "delete" | null>(null);
const confirming = ref<"discard" | "delete" | null>(null);

async function save() {
  if (!canSave.value || busy.value) return;
  busy.value = "save";
  const body: Record<string, unknown> = { primaryStyleId: d.primary, subStyleId: d.sub, perkIds: perkIds.value };
  if (props.page) body.page = props.page.handle;
  if (nameChanged.value) body.name = cleanName.value;
  const ok = await run("runes/save", body);
  busy.value = null;
  if (ok) emit("close");
}

async function remove() {
  if (!props.page || busy.value) return;
  busy.value = "delete";
  const ok = await run("runes/delete", { page: props.page.handle });
  busy.value = null;
  confirming.value = null;
  if (ok) emit("close");
}

function requestClose() {
  if (busy.value) return;
  if (props.page && dirty.value) confirming.value = "discard";
  else emit("close");
}
</script>

<template>
  <Teleport to="body">
    <div class="editor" role="dialog" aria-modal="true" :aria-label="page ? t('runesEdit', { name: page.name }) : t('runesNewPage')">
      <header class="bar">
        <button class="icon-btn" :aria-label="t('close')" @click="requestClose">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" /></svg>
        </button>
        <input
          v-model="d.name"
          class="name"
          :class="{ bad: !!nameProblem }"
          :aria-label="t('runesPageName')"
          :placeholder="t('runesPageName')"
          autocomplete="off"
          enterkeyhint="done"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
        />
        <span v-if="inChampSelect" class="timer mono" :class="{ hurry: secondsLeft <= 10 }">{{ clock(secondsLeft) }}</span>
        <button class="save" :disabled="!canSave || !!busy" @click="save">{{ busy === "save" ? t("runesSaving") : t("runesSave") }}</button>
      </header>
      <p class="status" :class="{ ok: !status, warn: status?.warn }" aria-live="polite">{{ status?.text ?? " " }}</p>

      <main class="body" :style="{ '--p': pathColor(d.primary), '--s': pathColor(d.sub) }">
        <!-- Primary path: a keystone and one rune per row -->
        <section class="block primary">
          <h3 class="label">{{ t("runesPrimary") }}</h3>
          <div class="paths">
            <button
              v-for="s in tree.styles"
              :key="s.id"
              class="path"
              :class="{ on: s.id === d.primary }"
              :style="{ '--c': pathColor(s.id) }"
              :aria-pressed="s.id === d.primary"
              @click="choosePrimary(s.id)"
            >
              <span class="path-icon"><AssetImage kind="style" :id="s.id" :width="30" :label="s.name" class="img" /></span>
              <span class="path-name">{{ s.name }}</span>
            </button>
          </div>
          <template v-if="primary">
            <div class="row keystones" :class="{ missing: !d.keystone }">
              <button
                v-for="id in primary.keystones"
                :key="id"
                class="rune key"
                :class="{ on: d.keystone === id, focused: focus?.id === id }"
                :aria-pressed="d.keystone === id"
                :aria-label="perkName(id)"
                @click="pickKeystone(id)"
              >
                <AssetImage kind="perk" :id="id" :width="58" :label="perkName(id)" class="img" />
              </button>
            </div>
            <div v-for="(row, i) in primary.rows" :key="i" class="row" :class="{ missing: !d.rows[i] }">
              <button
                v-for="id in row"
                :key="id"
                class="rune"
                :class="{ on: d.rows[i] === id, focused: focus?.id === id }"
                :aria-pressed="d.rows[i] === id"
                :aria-label="perkName(id)"
                @click="pickRow(i, id)"
              >
                <AssetImage kind="perk" :id="id" :width="42" :label="perkName(id)" class="img" />
              </button>
            </div>
          </template>
        </section>

        <!-- Secondary path: two runes from different rows -->
        <section class="block secondary">
          <h3 class="label">
            {{ t("runesSecondary") }}
            <span class="hint">{{ t("runesSecondaryHint") }} · {{ d.subPicks.length }}/2</span>
          </h3>
          <p v-if="!primary" class="note">{{ t("runesPickPrimaryFirst") }}</p>
          <template v-else>
            <div class="paths">
              <button
                v-for="s in subChoices"
                :key="s.id"
                class="path"
                :class="{ on: s.id === d.sub }"
                :style="{ '--c': pathColor(s.id) }"
                :aria-pressed="s.id === d.sub"
                @click="chooseSub(s.id)"
              >
                <span class="path-icon"><AssetImage kind="style" :id="s.id" :width="30" :label="s.name" class="img" /></span>
                <span class="path-name">{{ s.name }}</span>
              </button>
            </div>
            <template v-if="sub">
              <div v-for="(row, i) in sub.rows" :key="i" class="row" :class="{ missing: d.subPicks.length < 2 }">
                <button
                  v-for="id in row"
                  :key="id"
                  class="rune"
                  :class="{ on: d.subPicks.includes(id), focused: focus?.id === id }"
                  :aria-pressed="d.subPicks.includes(id)"
                  :aria-label="perkName(id)"
                  @click="pickSub(id)"
                >
                  <AssetImage kind="perk" :id="id" :width="38" :label="perkName(id)" class="img" />
                </button>
              </div>
            </template>
          </template>
        </section>

        <!-- Stat shards: one per row -->
        <section v-if="primary" class="block shards">
          <h3 class="label">{{ t("runesShards") }}</h3>
          <div v-for="(row, i) in primary.shards" :key="i" class="shard-row" :class="{ missing: !d.shards[i] }">
            <span class="shard-label">{{ t(SHARD_ROWS[i] ?? "runesShardFlex") }}</span>
            <div class="shard-choices">
              <button
                v-for="id in row"
                :key="id"
                class="rune shard"
                :class="{ on: d.shards[i] === id, focused: focus?.id === id }"
                :aria-pressed="d.shards[i] === id"
                :aria-label="perkName(id)"
                @click="pickShard(i, id)"
              >
                <AssetImage kind="perk" :id="id" :width="28" :label="perkName(id)" class="img" />
              </button>
            </div>
          </div>
        </section>

        <button v-if="page?.isDeletable" class="delete" :disabled="!!busy" @click="confirming = 'delete'">{{ t("runesDelete") }}</button>
      </main>

      <footer class="detail" aria-live="polite">
        <template v-if="focusInfo">
          <AssetImage :kind="focusInfo.kind" :id="focusInfo.id" :width="40" :label="focusInfo.name" class="detail-img" />
          <div class="detail-text">
            <strong class="detail-name">{{ focusInfo.name }}</strong>
            <p v-if="focusInfo.desc" class="detail-desc">{{ focusInfo.desc }}</p>
          </div>
        </template>
        <p v-else class="detail-hint">{{ t("runesTapHint") }}</p>
      </footer>

      <div v-if="confirming" class="confirm-backdrop" @click.self="!busy && (confirming = null)">
        <div class="confirm" role="alertdialog" aria-modal="true">
          <template v-if="confirming === 'delete'">
            <h3>{{ t("runesDeleteTitle", { name: page?.name ?? "" }) }}</h3>
            <p>{{ t("runesDeleteBody") }}</p>
            <div class="confirm-actions">
              <button class="btn" :disabled="!!busy" @click="confirming = null">{{ t("cancel") }}</button>
              <button class="btn btn-danger" :disabled="!!busy" @click="remove">{{ busy === "delete" ? t("runesDeleting") : t("runesDelete") }}</button>
            </div>
          </template>
          <template v-else>
            <h3>{{ t("runesDiscardTitle") }}</h3>
            <p>{{ t("runesDiscardBody") }}</p>
            <div class="confirm-actions">
              <button class="btn" @click="confirming = null">{{ t("runesKeepEditing") }}</button>
              <button class="btn btn-danger" @click="emit('close')">{{ t("runesDiscard") }}</button>
            </div>
          </template>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.editor {
  position: fixed;
  inset: 0;
  /* Above sheets (30), under the champ-select hurry glow (40) and toasts (60). */
  z-index: 35;
  display: flex;
  flex-direction: column;
  background: var(--bg);
}

/* ---------- top bar ---------- */
.bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: calc(10px + var(--safe-top)) 12px 6px;
  width: 100%;
  max-width: 560px;
  margin: 0 auto;
}
.icon-btn {
  width: 44px;
  height: 44px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 12px;
  background: var(--surface);
  border: 1px solid var(--border);
  color: var(--muted);
}
.name {
  flex: 1;
  min-width: 0;
  height: 44px;
  padding: 0 12px;
  font-weight: 700;
  background: var(--surface);
}
.name.bad {
  border-color: var(--gold);
}
.timer {
  flex: none;
  padding: 4px 8px;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 700;
  color: var(--muted);
  background: var(--surface);
  border: 1px solid var(--border);
}
.timer.hurry {
  color: #fff;
  background: var(--danger);
  border-color: transparent;
}
.save {
  flex: none;
  height: 44px;
  padding: 0 18px;
  border-radius: 12px;
  font-weight: 800;
  background: var(--accept);
  color: #04130b;
  transition: opacity 0.15s, transform 0.06s;
}
.save:active:not(:disabled) {
  transform: scale(0.97);
}
.save:disabled {
  opacity: 0.35;
}
.status {
  margin: 0 auto;
  width: 100%;
  max-width: 560px;
  padding: 0 16px 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--muted);
}
.status.warn {
  color: var(--gold);
}
.status.ok {
  color: transparent;
}

/* ---------- body ---------- */
.body {
  flex: 1;
  overflow-y: auto;
  overscroll-behavior: contain;
  width: 100%;
  max-width: 560px;
  margin: 0 auto;
  padding: 0 12px 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.block {
  --c: var(--p);
  padding: 12px 10px 14px;
  border-radius: var(--radius);
  border: 1px solid var(--border);
  background: linear-gradient(180deg, color-mix(in srgb, var(--c) 13%, var(--surface)) 0, var(--surface) 160px);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.block.secondary {
  --c: var(--s);
}
.block.shards {
  --c: var(--gold);
  background: var(--surface);
}
.label {
  margin: 0 4px 2px;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.1em;
  color: var(--c);
}
.hint {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  text-transform: none;
  color: var(--muted);
}
.note {
  margin: 4px;
  font-size: 13px;
  color: var(--muted);
}

/* path picker */
.paths {
  display: flex;
  justify-content: space-around;
  gap: 2px;
  padding-bottom: 6px;
  margin-bottom: 4px;
  border-bottom: 1px solid color-mix(in srgb, var(--c) 25%, var(--border));
}
.path {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 4px 0;
  background: none;
}
.path-icon {
  width: 42px;
  height: 42px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  border: 2px solid transparent;
  transition: border-color 0.15s, box-shadow 0.15s, background 0.15s;
}
.path:not(.on) .path-icon :deep(img) {
  filter: grayscale(1);
  opacity: 0.5;
}
.path.on .path-icon {
  border-color: var(--c);
  background: color-mix(in srgb, var(--c) 18%, transparent);
  box-shadow: 0 0 14px color-mix(in srgb, var(--c) 45%, transparent);
}
.path-name {
  max-width: 100%;
  font-size: 11px;
  font-weight: 600;
  color: var(--muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.path.on .path-name {
  color: var(--c);
  font-weight: 800;
}

/* rune rows */
.row {
  display: flex;
  justify-content: space-evenly;
  align-items: center;
  padding: 2px 0;
  border-radius: 12px;
  transition: background 0.2s;
}
.row.missing {
  background: color-mix(in srgb, var(--c) 6%, transparent);
  outline: 1px dashed color-mix(in srgb, var(--c) 35%, transparent);
  outline-offset: -1px;
}
.keystones {
  padding: 4px 0 8px;
}
.rune {
  position: relative;
  display: grid;
  place-items: center;
  min-width: 48px;
  min-height: 48px;
  padding: 3px;
  border-radius: 50%;
  background: none;
  border: 2px solid transparent;
  transition: border-color 0.15s, box-shadow 0.15s, transform 0.08s;
}
.rune:active {
  transform: scale(0.93);
}
.rune :deep(.img) {
  background: transparent;
  border-radius: 50%;
}
.rune:not(.on) :deep(img) {
  filter: grayscale(1);
  opacity: 0.42;
  transition: filter 0.15s, opacity 0.15s;
}
.rune.on {
  border-color: var(--c);
  box-shadow: 0 0 12px color-mix(in srgb, var(--c) 55%, transparent);
}
.rune.key {
  border-width: 0;
}
.rune.key.on {
  box-shadow: none;
}
.rune.key.on :deep(.img) {
  filter: drop-shadow(0 0 10px color-mix(in srgb, var(--c) 70%, transparent));
}
.rune.focused:not(.on)::after {
  content: "";
  position: absolute;
  inset: 1px;
  border-radius: 50%;
  border: 1px dashed var(--muted);
}

/* shards */
.shard-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 4px;
  border-radius: 12px;
}
.shard-row.missing {
  outline: 1px dashed color-mix(in srgb, var(--gold) 35%, transparent);
  outline-offset: -1px;
}
.shard-label {
  width: 72px;
  flex: none;
  font-size: 12px;
  font-weight: 600;
  color: var(--muted);
}
.shard-choices {
  flex: 1;
  display: flex;
  justify-content: space-evenly;
}
.rune.shard {
  min-width: 44px;
  min-height: 44px;
}
.rune.shard.on {
  background: color-mix(in srgb, var(--gold) 14%, transparent);
}

.delete {
  margin-top: 4px;
  min-height: 48px;
  border-radius: var(--radius);
  background: transparent;
  border: 1px solid color-mix(in srgb, var(--danger) 45%, var(--border));
  color: var(--danger);
  font-weight: 700;
}
.delete:disabled {
  opacity: 0.5;
}

/* ---------- what the tapped rune does ---------- */
.detail {
  flex: none;
  width: 100%;
  max-width: 560px;
  margin: 0 auto;
  min-height: 72px;
  max-height: 32vh;
  overflow-y: auto;
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px 16px calc(12px + var(--safe-bottom));
  border-top: 1px solid var(--border);
  background: var(--surface);
}
.detail-img {
  background: transparent !important;
  border-radius: 50% !important;
}
.detail-text {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.detail-name {
  font-size: 15px;
}
.detail-desc {
  margin: 0;
  font-size: 13px;
  line-height: 1.45;
  color: var(--muted);
  white-space: pre-line;
}
.detail-hint {
  margin: auto 0;
  font-size: 13px;
  color: var(--muted);
}

/* ---------- confirm dialogs ---------- */
.confirm-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(0, 0, 0, 0.6);
}
.confirm {
  width: 100%;
  max-width: 360px;
  padding: 18px;
  border-radius: 18px;
  background: var(--surface);
  border: 1px solid var(--border);
}
.confirm h3 {
  margin: 0 0 6px;
  font-size: 18px;
  overflow-wrap: anywhere;
}
.confirm p {
  margin: 0 0 16px;
  color: var(--muted);
  font-size: 14px;
}
.confirm-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.confirm-actions .btn {
  flex: 1 1 120px;
  width: auto;
  min-height: 48px;
  padding: 0 12px;
  font-size: 16px;
  white-space: nowrap;
}
</style>
