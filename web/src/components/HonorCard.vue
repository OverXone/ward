<script setup lang="ts">
import { computed, ref } from "vue";
import type { PostGamePlayer, PostGameView } from "@shared/phone-api";
import { displayName, t } from "../i18n";
import { run } from "../store";
import ChampIcon from "./ChampIcon.vue";

/** League's honor vote on the end-of-game screen: one tap honors a player, like clicking them on the PC. */
const props = defineProps<{ post: PostGameView }>();

const name = (p: PostGamePlayer) => displayName(p.name);
const open = computed(() => props.post.honorsLeft > 0);
const groups = computed(() =>
  props.post.teams
    .map((team, i) => ({
      label: team.isMine ? t("yourTeam") : props.post.teams.length === 2 ? t("enemyTeam") : t("teamNumber", { n: i + 1 }),
      mine: team.isMine,
      players: team.players.filter((p) => p.honor || p.honored),
    }))
    .filter((g) => g.players.length),
);
const honoredNames = computed(() => props.post.teams.flatMap((team) => team.players.filter((p) => p.honored).map(name)));

const honoring = ref<string | null>(null);
async function honor(p: PostGamePlayer) {
  if (!p.honor || honoring.value) return;
  honoring.value = p.honor;
  if (navigator.vibrate) navigator.vibrate(15);
  await run("honor/player", { player: p.honor });
  honoring.value = null;
}
</script>

<template>
  <section class="card honor" :class="{ open }">
    <h2 class="title">{{ t("honorTitle") }}</h2>
    <!-- One steady line while the vote is open, so the buttons never move between taps. -->
    <p v-if="open" class="hint" role="status">{{ t("honorLeft", { n: post.honorsLeft }) }}</p>
    <p v-else-if="honoredNames.length" class="hint done" role="status">{{ t("youHonored", { names: honoredNames.join(", ") }) }}</p>
    <template v-if="open">
      <div v-for="g in groups" :key="g.label" class="group">
        <p class="group-label" :class="{ mine: g.mine }">{{ g.label }}</p>
        <div class="grid">
          <button
            v-for="p in g.players"
            :key="p.name + p.championId"
            type="button"
            class="player"
            :class="{ done: p.honored, busy: honoring === p.honor }"
            :disabled="!p.honor || !!honoring"
            :aria-label="p.honored ? `${name(p)}: ${t('honored')}` : t('honorPlayer', { name: name(p) })"
            @click="honor(p)"
          >
            <span class="icon">
              <ChampIcon :id="p.championId" :size="34" />
              <span class="heart" aria-hidden="true">{{ p.honored ? "♥" : "♡" }}</span>
            </span>
            <span class="name">{{ name(p) }}</span>
          </button>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.honor {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.honor.open {
  border-color: rgba(214, 180, 106, 0.5);
  box-shadow: 0 0 0 1px rgba(214, 180, 106, 0.15), 0 8px 28px rgba(214, 180, 106, 0.08);
}
.title {
  margin: 0;
  font-size: 17px;
  font-weight: 800;
}
.hint {
  margin: -4px 0 0;
  color: var(--muted);
  font-size: 14px;
}
.hint.done {
  color: var(--gold);
  font-weight: 600;
}
.group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.group-label {
  margin: 4px 0 0;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--enemy);
}
.group-label.mine {
  color: var(--ally);
}
.grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.player {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 50px;
  padding: 7px 8px 7px 7px;
  border-radius: 12px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  text-align: left;
  transition: transform 0.06s, border-color 0.15s, background 0.15s;
}
.player:active:not(:disabled) {
  transform: scale(0.97);
}
.player:disabled:not(.done) {
  opacity: 0.55;
}
.player.busy {
  border-color: var(--gold);
}
.player.done {
  border-color: var(--gold);
  background: rgba(214, 180, 106, 0.14);
}
.icon {
  position: relative;
  flex: none;
}
.heart {
  position: absolute;
  right: -6px;
  bottom: -6px;
  width: 19px;
  height: 19px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 12px;
  line-height: 1;
  color: var(--gold);
  background: var(--bg);
  border: 1px solid rgba(214, 180, 106, 0.5);
}
.done .heart {
  color: #1a1407;
  background: var(--gold);
}
.name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
  font-size: 14px;
}
</style>
