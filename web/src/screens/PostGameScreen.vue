<script setup lang="ts">
import { computed, ref } from "vue";
import type { PostGamePlayer, PostGameTeam, PostGameView } from "@shared/phone-api";
import AssetImage from "../components/AssetImage.vue";
import ChampIcon from "../components/ChampIcon.vue";
import ChatButton from "../components/ChatButton.vue";
import HonorCard from "../components/HonorCard.vue";
import { displayName, lang, t } from "../i18n";
import { championName, run } from "../store";

/** League's end-of-game screen: how the game went, honor, the scoreboard, and Play again. */
const props = defineProps<{ post: PostGameView }>();

const players = computed(() => props.post.teams.flatMap((team) => team.players));
const me = computed(() => players.value.find((p) => p.isMe) ?? null);
const minutes = computed(() => Math.max(1, props.post.gameLength / 60));
const duration = computed(() => {
  const s = props.post.gameLength;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
});
// Damage to champions, like League's scoreboard: every bar against the game's highest, which is gold.
const maxDamage = computed(() => Math.max(1, ...players.value.map((p) => p.damage)));
const isTopDamage = (p: PostGamePlayer) => p.damage > 0 && p.damage === maxDamage.value;
const damageWidth = (p: PostGamePlayer) => `${Math.max(p.damage > 0 ? 2 : 0, (p.damage / maxDamage.value) * 100)}%`;
const damageShare = (team: PostGameTeam, p: PostGamePlayer) => {
  const total = team.players.reduce((a, q) => a + q.damage, 0);
  return total > 0 ? Math.round((p.damage / total) * 100) : 0;
};

const number = (n: number) => new Intl.NumberFormat(lang()).format(n);
const compact = (n: number) => new Intl.NumberFormat(lang(), { notation: "compact", maximumFractionDigits: 1 }).format(n);
const decimals = (n: number, digits: number) => new Intl.NumberFormat(lang(), { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
const kdaRatio = (p: PostGamePlayer) => (p.deaths === 0 ? t("perfectKda") : t("kdaRatio", { ratio: decimals((p.kills + p.assists) / p.deaths, 2) }));
const name = (p: PostGamePlayer) => displayName(p.name);

function teamLabel(team: PostGameTeam, i: number): string {
  if (props.post.teams.length === 2) return team.isMine ? t("yourTeam") : t("enemyTeam");
  return team.isMine ? t("yourTeam") : t("teamNumber", { n: i + 1 });
}

// Honor goes first while League's short vote is open, and below my stats once it's done.
const honorOpen = computed(() => props.post.honorsLeft > 0);
const honorDone = computed(() => !honorOpen.value && players.value.some((p) => p.honored));

// ---------- scoreboard rows ----------
const open = ref<string | null>(null);
const rowKey = (ti: number, pi: number) => `${ti}:${pi}`;
const toggle = (key: string) => (open.value = open.value === key ? null : key);

// ---------- play again ----------
const playingAgain = ref(false);
async function playAgain() {
  playingAgain.value = true;
  await run("lobby/play-again");
  playingAgain.value = false;
}
</script>

<template>
  <main class="screen post" :class="post.result">
    <header class="head">
      <p class="eyebrow">
        <span v-if="post.queueName">{{ post.queueName }} · </span><span class="mono">{{ duration }}</span>
      </p>
      <h1 class="result">{{ t(post.result) }}</h1>
      <p v-if="post.result === 'remake'" class="sub">{{ t("remakeSub") }}</p>
    </header>

    <HonorCard v-if="honorOpen" :post="post" />

    <section v-if="me" class="card mine" :aria-label="name(me)">
      <div class="mine-top">
        <div class="portrait">
          <ChampIcon :id="me.championId" :size="64" />
          <span class="lvl mono" :aria-label="t('championLevel', { n: me.level })">{{ me.level }}</span>
        </div>
        <div class="mine-main">
          <p class="kda mono">
            {{ me.kills }}<span class="slash">/</span><span class="deaths">{{ me.deaths }}</span><span class="slash">/</span>{{ me.assists }}
          </p>
          <p class="mine-sub">{{ kdaRatio(me) }} · {{ t("csLine", { cs: me.cs, perMin: decimals(me.cs / minutes, 1) }) }}</p>
        </div>
        <span v-if="me.grade" class="grade" :aria-label="t('masteryGrade', { grade: me.grade })">{{ me.grade }}</span>
      </div>
      <div class="items big" :aria-label="t('items')">
        <AssetImage v-for="(id, i) in me.items" :key="i" class="item" :class="{ trinket: i === 6 }" kind="item" :id="id" :width="34" />
      </div>
      <dl class="stats">
        <div class="stat-dmg" :class="{ top: isTopDamage(me) }">
          <dt>{{ t("damageShort") }}</dt>
          <dd class="mono">{{ number(me.damage) }}</dd>
        </div>
        <div>
          <dt>{{ t("vision") }}</dt>
          <dd class="mono">{{ me.visionScore }}</dd>
        </div>
        <div>
          <dt>{{ t("gold") }}</dt>
          <dd class="mono">{{ compact(me.gold) }}</dd>
        </div>
      </dl>
      <p v-if="post.mastery" class="mastery">
        <span v-if="post.mastery.leveledUp" class="level-up">{{ t("masteryLevelUp", { n: post.mastery.level }) }}</span>
        <span v-else-if="post.mastery.points">{{ t("masteryGained", { points: number(post.mastery.points) }) }}</span>
      </p>
    </section>

    <HonorCard v-if="honorDone" :post="post" />

    <ChatButton />

    <section class="board" :aria-label="t('scoreboard')">
      <div v-for="(team, ti) in post.teams" :key="ti" class="team" :class="{ mine: team.isMine }">
        <h2 class="team-head">
          <span>{{ teamLabel(team, ti) }}</span>
          <span class="tag" :class="team.won ? 'won' : 'lost'">{{ team.won ? t("victory") : t("defeat") }}</span>
          <span class="team-kills mono">{{ t("teamKills", { n: team.kills }) }} · {{ compact(team.gold) }}</span>
        </h2>
        <ul class="rows">
          <li
            v-for="(p, pi) in team.players"
            :key="pi"
            class="row"
            :class="{ me: p.isMe, left: p.left, top: isTopDamage(p), open: open === rowKey(ti, pi) }"
          >
            <button
              type="button"
              class="row-btn"
              :aria-expanded="open === rowKey(ti, pi)"
              :aria-label="t('showDetails', { name: name(p) })"
              @click="toggle(rowKey(ti, pi))"
            >
              <span class="portrait">
                <ChampIcon :id="p.championId" :size="40" />
                <span class="lvl small mono">{{ p.level }}</span>
              </span>
              <span class="row-main">
                <span class="row-line">
                  <span class="row-name">
                    {{ name(p) }}<span v-if="p.honored" class="row-heart" :title="t('honored')">♥</span>
                  </span>
                  <span class="row-kda mono">{{ p.kills }}/<span class="deaths">{{ p.deaths }}</span>/{{ p.assists }}</span>
                </span>
                <span class="row-line">
                  <span class="items">
                    <AssetImage v-for="(id, i) in p.items" :key="i" class="item" :class="{ trinket: i === 6 }" kind="item" :id="id" :width="20" />
                  </span>
                  <span class="row-extra mono">{{ p.cs }}<span class="unit"> CS</span></span>
                </span>
                <span class="dmg" :aria-label="t('damageOf', { n: number(p.damage) })">
                  <span class="dmg-bar"><span :style="{ width: damageWidth(p) }"></span></span>
                  <span class="dmg-num mono">{{ number(p.damage) }}</span>
                </span>
              </span>
            </button>
            <div v-if="open === rowKey(ti, pi)" class="details">
              <p v-if="p.left" class="left-note">{{ t("leftGame") }}</p>
              <dl>
                <div>
                  <dt>{{ t("damage") }}</dt>
                  <dd class="mono">{{ number(p.damage) }} <span class="share">({{ t("teamShare", { n: damageShare(team, p) }) }})</span></dd>
                </div>
                <div>
                  <dt>{{ t("gold") }}</dt>
                  <dd class="mono">{{ number(p.gold) }}</dd>
                </div>
                <div>
                  <dt>{{ t("cs") }}</dt>
                  <dd class="mono">{{ p.cs }} ({{ decimals(p.cs / minutes, 1) }}/min)</dd>
                </div>
                <div>
                  <dt>{{ t("vision") }}</dt>
                  <dd class="mono">{{ p.visionScore }}</dd>
                </div>
                <div>
                  <dt>KDA</dt>
                  <dd>{{ kdaRatio(p) }}</dd>
                </div>
                <div v-if="p.grade">
                  <dt>{{ t("gradeLabel") }}</dt>
                  <dd>{{ p.grade }}</dd>
                </div>
              </dl>
              <div class="spells" :aria-label="t('spells')">
                <AssetImage v-for="(id, i) in p.spells" :key="i" class="spell" kind="spell" :id="id" :width="26" />
                <span class="champ-name">{{ championName(p.championId) }}</span>
              </div>
            </div>
          </li>
        </ul>
      </div>
    </section>

    <div class="actions">
      <button class="btn btn-accept play" type="button" :disabled="playingAgain" @click="playAgain">{{ t("playAgain") }}</button>
    </div>
  </main>
</template>

<style scoped>
.post {
  --result: var(--muted);
  --glow: transparent;
  gap: 14px;
  padding-bottom: 0;
  background: radial-gradient(120% 220px at 50% 0, var(--glow), transparent 75%) no-repeat;
}
.post.victory {
  --result: #3fd68f;
  --glow: rgba(34, 195, 120, 0.2);
}
.post.defeat {
  --result: #ff6b6f;
  --glow: rgba(242, 85, 90, 0.2);
}

/* header */
.head {
  text-align: center;
  padding-top: 8px;
}
.eyebrow {
  margin: 0;
  color: var(--muted);
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.04em;
}
.result {
  margin: 2px 0 0;
  font-size: 40px;
  font-weight: 900;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--result);
}
.head .sub {
  margin: 4px auto 0;
}

/* my card */
.mine {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.mine-top {
  display: flex;
  align-items: center;
  gap: 14px;
}
.portrait {
  position: relative;
  flex: none;
}
.lvl {
  position: absolute;
  right: -5px;
  bottom: -5px;
  min-width: 22px;
  height: 22px;
  padding: 0 5px;
  border-radius: 11px;
  background: var(--bg);
  border: 1px solid var(--border);
  font-size: 12px;
  font-weight: 700;
  line-height: 20px;
  text-align: center;
}
.lvl.small {
  min-width: 18px;
  height: 18px;
  line-height: 16px;
  font-size: 11px;
  padding: 0 4px;
  right: -4px;
  bottom: -4px;
}
.mine-main {
  flex: 1;
  min-width: 0;
}
.kda {
  margin: 0;
  font-size: 28px;
  font-weight: 800;
  line-height: 1.1;
}
.slash {
  color: var(--muted);
  font-weight: 400;
  margin: 0 3px;
}
.deaths {
  color: var(--enemy);
}
.mine-sub {
  margin: 4px 0 0;
  color: var(--muted);
  font-size: 14px;
}
.grade {
  flex: none;
  min-width: 46px;
  height: 46px;
  padding: 0 6px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  font-size: 20px;
  font-weight: 900;
  color: var(--gold);
  border: 1px solid rgba(214, 180, 106, 0.45);
  background: rgba(214, 180, 106, 0.08);
}
.items {
  display: flex;
  gap: 2px;
}
.items.big {
  gap: 5px;
}
.item {
  border-radius: 4px;
}
.items.big .item {
  border-radius: 7px;
}
.item.trinket {
  margin-left: 4px;
  border-radius: 50%;
}
.items.big .item.trinket {
  margin-left: 8px;
  border-radius: 50%;
}
.stats {
  margin: 0;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}
.stats div {
  background: var(--surface-2);
  border-radius: 10px;
  padding: 8px 10px;
}
.stats dt {
  color: var(--muted);
  font-size: 12px;
}
.stats dd {
  margin: 2px 0 0;
  font-size: 18px;
  font-weight: 700;
}
.mastery {
  margin: -4px 0 0;
  font-size: 14px;
  color: var(--gold);
  font-weight: 600;
}
.mastery:empty {
  display: none;
}

/* scoreboard */
.board {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.team-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 6px;
  padding: 0 2px;
  font-size: 14px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--enemy);
}
.team.mine .team-head {
  color: var(--ally);
}
.tag {
  font-size: 11px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 6px;
  letter-spacing: 0.04em;
}
.tag.won {
  color: #3fd68f;
  background: rgba(34, 195, 120, 0.14);
}
.tag.lost {
  color: var(--muted);
  background: var(--surface-2);
}
.team-kills {
  margin-left: auto;
  color: var(--muted);
  font-weight: 600;
  text-transform: none;
  letter-spacing: 0;
}
.rows {
  list-style: none;
  margin: 0;
  padding: 0;
  border-radius: var(--radius);
  border: 1px solid var(--border);
  background: var(--surface);
  overflow: hidden;
}
.row + .row {
  border-top: 1px solid var(--border);
}
.row.me {
  background: rgba(214, 180, 106, 0.08);
  box-shadow: inset 3px 0 0 var(--gold);
}
.row.left .row-btn {
  opacity: 0.55;
}
.row-btn {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 10px;
  background: none;
  text-align: left;
}
.row-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.row-line {
  display: flex;
  align-items: center;
  gap: 8px;
  justify-content: space-between;
}
.row-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
  font-size: 15px;
}
.row.me .row-name {
  color: var(--gold);
}
.row-heart {
  margin-left: 5px;
  color: var(--gold);
  font-size: 13px;
}
.row-kda {
  flex: none;
  font-weight: 700;
  font-size: 15px;
}
.row-kda .deaths {
  color: var(--enemy);
}
.row-extra {
  flex: none;
  color: var(--muted);
  font-size: 13px;
}
.row-extra .unit {
  font-size: 11px;
  letter-spacing: 0.04em;
}
/* damage to champions: a bar against the game's highest, and the number */
.dmg {
  display: flex;
  align-items: center;
  gap: 8px;
}
.dmg-bar {
  flex: 1;
  height: 7px;
  border-radius: 4px;
  background: var(--surface-2);
  overflow: hidden;
}
.dmg-bar span {
  display: block;
  height: 100%;
  border-radius: 4px;
  background: var(--enemy);
  opacity: 0.8;
}
.team.mine .dmg-bar span {
  background: var(--ally);
}
.dmg-num {
  flex: none;
  min-width: 50px;
  text-align: right;
  font-size: 13px;
  font-weight: 700;
}
.row.top .dmg-bar span {
  background: linear-gradient(90deg, #b8862b, var(--gold) 60%, #f3d68b);
  opacity: 1;
  box-shadow: 0 0 8px rgba(214, 180, 106, 0.45);
}
.row.top .dmg-num {
  color: var(--gold);
}
.stat-dmg.top {
  background: rgba(214, 180, 106, 0.12);
  box-shadow: inset 0 0 0 1px rgba(214, 180, 106, 0.4);
}
.stat-dmg.top dd {
  color: var(--gold);
}
.share {
  color: var(--muted);
  font-weight: 500;
}
.details {
  padding: 2px 12px 12px 60px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.details dl {
  margin: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px 12px;
}
.details dt {
  color: var(--muted);
  font-size: 12px;
}
.details dd {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}
.left-note {
  margin: 0;
  color: var(--danger);
  font-size: 13px;
  font-weight: 600;
}
.spells {
  display: flex;
  align-items: center;
  gap: 6px;
}
.spell {
  border-radius: 6px;
}
.champ-name {
  margin-left: 4px;
  color: var(--muted);
  font-size: 13px;
}

/* play again */
.actions {
  position: sticky;
  bottom: 0;
  margin: 0 -16px;
  padding: 18px 16px calc(14px + var(--safe-bottom));
  background: linear-gradient(to bottom, transparent, var(--bg) 40%);
}
.play {
  min-height: 60px;
}
</style>
