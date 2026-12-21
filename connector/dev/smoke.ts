/**
 * End-to-end smoke test against the mock LCU:  npm run smoke
 *
 * Spawns the mock client and the real connector, pairs via the API like a
 * phone would, plays through lobby → queue → ready check → ban → pick → game,
 * checks that no secret reaches the connector's output, then kills and
 * restarts the mock to verify reconnect, and restarts the connector to check
 * the phone stays paired. Remembered phones go to a temp folder, not %APPDATA%.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import WebSocket from "ws";
import type { PhoneState } from "../src/shared/phone-api";

const PORT = 47899;
/** The mock game's live data port (the real game uses 2999). */
const GAME_PORT = 47897;
const root = path.resolve(__dirname, "..");
let out = "";
let state: PhoneState | null = null;
const dataDir = mkdtempSync(path.join(os.tmpdir(), "ward-smoke-"));
process.env.WARD_DATA_DIR = dataDir; // inherited by the connector
process.env.WARD_LIVE_GAME_PORT = String(GAME_PORT);

function start(file: string, args: string[] = [], onLine?: (l: string) => void): ChildProcess {
  const p = spawn(process.execPath, ["--import", "tsx", file, ...args], { cwd: root, stdio: ["pipe", "pipe", "pipe"] });
  let buf = "";
  const feed = (d: Buffer) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      onLine?.(line);
    }
  };
  p.stdout!.on("data", feed);
  p.stderr!.on("data", feed);
  return p;
}

function waitFor<T>(what: string, fn: () => T | null | undefined | false, timeoutMs = 30_000): Promise<T> {
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      const v = fn();
      if (v) return resolve(v);
      if (Date.now() - t0 > timeoutMs) return reject(new Error(`timeout waiting for ${what}`));
      setTimeout(tick, 100);
    };
    tick();
  });
}

function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAILED: ${msg}`);
  console.log(`  ok  ${msg}`);
}

async function main() {
  // --- mock LCU ---
  let mockLines: string[] = [];
  const mockArgs = [...process.argv.slice(2), "--game-port", String(GAME_PORT)]; // e.g. --no-complete
  let mock = start("dev/mock-lcu.ts", mockArgs, (l) => mockLines.push(l));
  const dir = await waitFor("mock lockfile dir", () => /--league-dir "([^"]+)"/.exec(mockLines.join("\n"))?.[1]);
  const lcuPassword = readFileSync(path.join(dir, "lockfile"), "utf8").split(":")[3]!;

  // --- connector ---
  const connArgs = ["--league-dir", dir, "--port", String(PORT)];
  const conn = start("src/main.ts", connArgs, (l) => (out += l + "\n"));
  const code = await waitFor("pairing code", () => /enter code:\s+([0-9A-Z]{4}-[0-9A-Z]{4})/.exec(out)?.[1]);
  const base = await waitFor("base url", () => /Or open\s+(http:\/\/[\d.]+:\d+)/.exec(out)?.[1]);
  const host = base.replace("http://", "");
  console.log(`connector at ${base}, code ${code}`);

  const post = async (p: string, body?: unknown, tok?: string) =>
    fetch(base + p, {
      method: "POST",
      headers: { ...(tok ? { Authorization: `Bearer ${tok}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });

  // --- pairing ---
  const pairRes = await post("/api/pair", { code });
  check(pairRes.status === 200, "pairing code accepted");
  const { token } = (await pairRes.json()) as { token: string };
  check((await post("/api/pair", { code })).status === 401, "pairing code is single-use");

  // --- websocket ---
  const ws = new WebSocket(`ws://${host}/ws`, { origin: base });
  await new Promise((r) => ws.on("open", r));
  ws.send(JSON.stringify({ type: "auth", token }));
  ws.on("message", (d) => {
    const m = JSON.parse(d.toString());
    if (m.type === "state") state = m.state;
  });

  await waitFor("Lobby", () => state?.lcu === "connected" && state.phase === "Lobby");
  check(state!.lobby?.queueName === "Ranked Solo/Duo", "lobby + queue name pushed over websocket");

  const act = (name: string, body?: unknown) => post(`/api/${name}`, body, token);
  const get = async <T>(p: string) => (await (await fetch(base + p, { headers: { Authorization: `Bearer ${token}` } })).json()) as T;
  const mockKey = (k: string) => mock.stdin!.write(k + "\n");

  // --- runes ---
  await waitFor("rune pages", () => state?.runes?.pages.length);
  const pageNamed = (name: string) => state!.runes!.pages.find((p) => p.name === name);
  check(pageNamed("Jungle")?.isCurrent && pageNamed("Precision")?.isEditable === false, "rune pages pushed (current + presets)");
  // Pages carry their rune ids (game data, e.g. 9101); the page ids themselves never go out.
  const pagesOnly = state!.runes!.pages.map(({ perkIds: _runes, ...page }) => page);
  check(!JSON.stringify(pagesOnly).includes("101") && !JSON.stringify(state!.runes).includes('"id"'), "rune page ids never reach the phone");
  check((await act("runes/select", { page: 101 })).status === 400, "raw rune page id refused");
  check((await act("runes/select", { page: pageNamed("Mid mage")!.handle })).status === 204, "select rune page");
  await waitFor("page switched", () => pageNamed("Mid mage")?.isCurrent);
  check((await get<{ name: string }[]>("/api/runes/styles")).length === 5, "rune paths listed");
  const styleIcon = await fetch(base + "/api/styles/8200/image", { headers: { Authorization: `Bearer ${token}` } });
  check(styleIcon.status === 200 && styleIcon.headers.get("content-type") === "image/png", "rune path icon proxied");

  // --- rune editor ---
  const tree = await get<{ styles: { id: number; defaultPerks: number[]; defaultSubStyle: number }[]; perks: { id: number }[] }>("/api/runes/tree");
  check(tree.styles.length === 5 && tree.perks.length > 60, "rune tree listed for the editor");
  const runeIcon = await fetch(base + "/api/perks/8005/image", { headers: { Authorization: `Bearer ${token}` } });
  check(runeIcon.status === 200, "rune icon proxied");
  check((await get<{ canAddPage: boolean }>("/api/runes/inventory")).canAddPage === true, "room for a new page reported");
  const precision = tree.styles.find((x) => x.id === 8000)!;
  const editPage = { primaryStyleId: 8000, subStyleId: precision.defaultSubStyle, perkIds: precision.defaultPerks };
  check((await act("runes/save", { page: pageNamed("Mid mage")!.handle, ...editPage })).status === 204, "edit the runes on a page");
  await waitFor("page edited", () => pageNamed("Mid mage")?.perkIds.join() === precision.defaultPerks.join() && pageNamed("Mid mage")?.isCurrent);
  check(pageNamed("Mid mage")!.primaryStyleId === 8000, "edited page shows its new path");
  check((await act("runes/save", { page: pageNamed("Mid mage")!.handle, ...editPage, subStyleId: 8000 })).status === 400, "invalid page refused");
  check((await act("runes/save", { name: "Smoke page", ...editPage })).status === 204, "make a new page");
  await waitFor("new page", () => pageNamed("Smoke page")?.isCurrent);
  check((await get<{ canAddPage: boolean }>("/api/runes/inventory")).canAddPage === false, "no room after the last slot is used");
  check((await act("runes/save", { name: "One too many", ...editPage })).status === 409, "a page past the slots refused");
  check((await act("runes/delete", { page: pageNamed("Smoke page")!.handle })).status === 204, "delete a page");
  await waitFor("page deleted", () => !pageNamed("Smoke page"));
  check((await act("runes/delete", { page: pageNamed("Precision")!.handle })).status === 409, "presets can't be deleted");

  // --- friends & invitations ---
  type Friend = { handle: string; name: string; status: string; canInvite: boolean };
  const friends = await get<Friend[]>("/api/friends");
  const row = (f: Friend) => `${f.name}:${f.status}:${f.canInvite ? "invite" : "greyed"}`;
  check(
    friends.map(row).join() ===
      "DuoPartner:online:invite,PartyHost:hosting:invite,MidOrFeed:away:invite,RankedGrinder:inGame:greyed,ClientOnly:notInLeague:greyed,OnTheBus:mobile:greyed",
    "online League friends listed, the ones League won't invite greyed with a reason",
  );
  check(!JSON.stringify(friends).includes("2001"), "friend ids never reach the phone");
  const friendNamed = (list: Friend[], name: string) => list.find((f) => f.name === name)!;
  check((await act("lobby/invite", { friend: friendNamed(friends, "RankedGrinder").handle })).status === 409, "invite to an in-game friend refused");
  check((await act("lobby/invite", { friend: friendNamed(friends, "ClientOnly").handle })).status === 409, "invite to a friend without League open refused");
  check((await act("lobby/invite", { friend: friendNamed(friends, "PartyHost").handle })).status === 204, "invite a friend who will decline");
  check(friendNamed(await get<Friend[]>("/api/friends"), "PartyHost").status === "invited", "shown as invited while pending");
  await new Promise((r) => setTimeout(r, 2500));
  const declined = friendNamed(await get<Friend[]>("/api/friends"), "PartyHost");
  check(declined.status === "declined" && declined.canInvite, "a declined invite shows as declined, and can be sent again");
  check((await act("lobby/invite", { friend: friends[0]!.handle })).status === 204, "invite a friend");
  await waitFor("friend joined", () => state?.lobby?.memberCount === 2, 10_000);
  check(true, "invited friend joined the lobby");
  mockKey("i");
  await waitFor("invitation", () => state?.invitations[0]?.from === "DuoPartner" && state.invitations[0].queueName === "Ranked Flex");
  check(true, "received invitation shows inviter and queue");
  check((await act("invitations/decline", { invitation: state!.invitations[0]!.handle })).status === 204, "decline invitation");
  await waitFor("invitation gone", () => state?.invitations.length === 0);
  mockKey("i");
  await waitFor("second invitation", () => state?.invitations.length === 1);
  check((await act("invitations/accept", { invitation: state!.invitations[0]!.handle })).status === 204, "accept invitation");
  await waitFor("joined friend's lobby", () => state?.lobby?.queueName === "Ranked Flex" && !state.lobby.isLeader);
  check(true, "joined the friend's lobby");

  // --- lobby controls when someone else leads ---
  await waitFor("host named", () => state?.lobby?.members.some((m) => !m.isMe && m.isLeader && m.name === "DuoPartner"));
  check(state!.lobby!.members.every((m) => Object.keys(m).sort().join() === "handle,iconId,isLeader,isMe,name,roles"), "lobby members carry only a handle, a name, an icon, roles and who leads");
  const lobbyHost = state!.lobby!.members.find((m) => !m.isMe)!;
  const meHandle = state!.lobby!.members.find((m) => m.isMe)!.handle;
  check(!state!.lobby!.canKick, "can't kick when someone else leads");
  check((await act("lobby/kick", { member: lobbyHost.handle })).status === 409, "kick refused when not leader");
  check((await act("lobby/promote", { member: lobbyHost.handle })).status === 409, "promote refused when not leader");
  check((await act("lobby/kick", { member: "bad handle!" })).status === 400, "kick needs a handle");
  check((await act("lobby/leave")).status === 204, "leave the lobby");
  await waitFor("left the lobby", () => state?.phase === "None" && !state.lobby);
  check((await act("lobby/leave")).status === 409, "can't leave with no lobby");
  check((await act("lobby/promote", { member: meHandle })).status === 409, "promote with no lobby refused");
  mockKey("l");
  await waitFor("own lobby again", () => state?.lobby?.queueName === "Ranked Solo/Duo" && state.lobby.isLeader);

  // --- lobby chat ---
  const said = () => (state?.chat?.messages ?? []).map((m) => (m.kind === "message" ? `${m.from}: ${m.text}` : `${m.from} ${m.kind}`));
  await waitFor("lobby chat", () => state?.chat?.kind === "lobby" && state.chat.ready);
  check(state!.chat!.messages.length === 0, "lobby chat joined, private chats not shown");
  mockKey("w");
  await waitFor("teammate wrote", () => said().join("|") === "DuoPartner joined|DuoPartner: ready? <b>not bold</b>");
  check(true, "teammate's message and join shown with their name");
  check((await act("chat/send", { text: "  hola\nequipo " })).status === 204, "send a lobby chat message");
  await waitFor("my message + reply", () => said().slice(-2).join("|") === "You: hola equipo|DuoPartner: 👍");
  check(state!.chat!.messages.at(-2)!.isMe, "my message shown as mine, then the reply");
  check((await act("chat/send", { text: "x".repeat(201) })).status === 400, "too-long chat message refused");
  const lobbyRoom = state!.chat!.room;

  // --- game mode and roles (DuoPartner is in the party now) ---
  type Mode = { id: number; name: string; group: string; canPick: boolean; reason: string | null };
  const modes = await get<Mode[]>("/api/queues");
  const names = modes.map((q) => q.name);
  check(names.includes("ARAM") && names.includes("Teamfight Tactics"), "game modes listed");
  check(!["URF", "Tutorial 1", "Custom", "Hidden test queue"].some((n) => names.includes(n)), "switched-off, tutorial, custom and hidden modes left out");
  check(modes.find((q) => q.id === 870)?.reason === "qLevelHigh" && modes.find((q) => q.id === 490)?.canPick === true, "ineligible mode greyed out, Quickplay slot checks don't block");
  check((await act("lobby/mode", { queueId: 870 })).status === 409, "can't switch to a mode League won't allow");
  check((await act("lobby/mode", { queueId: 3100 })).status === 409, "can't switch to a custom game");
  check((await act("lobby/mode", { queueId: 450 })).status === 204, "switch to ARAM");
  await waitFor("ARAM lobby", () => state?.lobby?.queueName === "ARAM" && !state.lobby.showRoles);
  check(state!.lobby!.memberCount === 2 && state!.chat?.room === lobbyRoom, "party and lobby chat kept after switching");
  check((await act("lobby/roles", { first: "TOP", second: "JUNGLE" })).status === 409, "no roles in ARAM");
  check((await act("lobby/mode", { queueId: 400 })).status === 204, "switch to Normal Draft");
  await waitFor("draft lobby", () => state?.lobby?.queueName === "Normal Draft" && state.lobby.showRoles);
  check((await act("lobby/roles", { first: "TOP", second: "TOP" })).status === 400, "same role twice refused");
  check((await act("lobby/roles", { first: "TOP", second: "JUNGLE" })).status === 204, "set roles");
  await waitFor("roles set", () => state?.lobby?.roles.join() === "TOP,JUNGLE");
  check((await act("lobby/roles", { first: "FILL", second: "UNSELECTED" })).status === 204, "fill");
  await waitFor("fill set", () => state?.lobby?.roles.join() === "FILL,UNSELECTED" && state.lobby.canStartActivity);
  check(true, "roles pushed to the phone");
  check((await act("lobby/mode", { queueId: 420 })).status === 204, "back to Ranked Solo/Duo");
  await waitFor("ranked again", () => state?.lobby?.queueName === "Ranked Solo/Duo" && state.lobby.memberCount === 2);

  // --- pre-picks: Ahri as pick, Yasuo as ban, for any role ---
  check((await act("settings/prepicks", { role: "ANY", picks: [103], pickBans: [[]], bans: [103] })).status === 400, "pre-pick can't also be a pre-ban");
  check((await act("settings/prepicks", { role: "ANY", picks: [103], pickBans: [[157]], bans: [] })).status === 204, "save pre-picks");
  await waitFor("pre-picks shown", () => state?.prepicks?.ANY.picks.join() === "103" && state.prepicks.ANY.pickBans[0]?.join() === "157");

  check((await act("queue/cancel")).status === 409, "cancel queue refused while not queued");
  check((await act("queue/start")).status === 204, "start queue");
  await waitFor("Matchmaking", () => state?.phase === "Matchmaking" && state.queue);
  check((state as PhoneState | null)?.queue?.estimatedQueueTime === 95, "queue timer pushed");
  await waitFor("ReadyCheck", () => state?.phase === "ReadyCheck" && state.readyCheck?.state === "InProgress", 15_000);
  check((await act("ready-check/accept")).status === 204, "accept ready check");
  await waitFor("ChampSelect", () => state?.phase === "ChampSelect" && state.champSelect);

  // --- champions & icons ---
  const champs = (await (await fetch(base + "/api/champions", { headers: { Authorization: `Bearer ${token}` } })).json()) as { id: number; positions: string[] }[];
  check(champs.length > 20 && !champs.some((c) => c.id <= 0), "champion list proxied (id -1 filtered)");
  check(String(champs.find((c) => c.id === 1)?.positions) === "MIDDLE,UTILITY", "champion roles for the role filter");
  const icon = await fetch(base + "/api/champions/103/icon", { headers: { Authorization: `Bearer ${token}` } });
  check(icon.status === 200 && icon.headers.get("content-type") === "image/png", "champion icon proxied");
  check((await fetch(base + "/api/champions/999999/icon", { headers: { Authorization: `Bearer ${token}` } })).status === 404, "unknown champion icon → 404");

  // --- champ select chat ---
  await waitFor("team chat", () => state?.chat?.kind === "champSelect" && state.chat.ready);
  check(state!.chat!.room !== lobbyRoom && state!.chat!.messages.length === 0, "champ select has its own, empty chat");
  check((await act("chat/send", { text: "mid?" })).status === 204, "send a champ select chat message");
  await waitFor("team reply", () => said().join("|") === "You: mid?|JungleDiff: ok");
  mockKey("w");
  await waitFor("teammate wrote in champ select", () => said().at(-1)?.startsWith("Teemo Enjoyer: I'll go top"));
  check(true, "teammates' champ select messages shown with their names");

  // --- planning: intent ---
  check(state!.champSelect!.phase === "PLANNING" && state!.champSelect!.canHoverIntent, "planning phase allows intent");
  await waitFor("pre-pick intent", () => state?.champSelect?.myTeam.find((p) => p.isMe)?.pickIntentId === 103);
  check(true, "pre-pick set as my pick intent without the phone");
  check((await act("champ-select/hover", { championId: 103 })).status === 204, "declare intent (Ahri)");
  check((await act("champ-select/lock")).status === 409, "can't lock during planning");

  // --- ban ---
  await waitFor("my ban turn", () => state?.champSelect?.myTurn?.type === "ban", 20_000);
  await waitFor("pre-ban hovered", () => state?.champSelect?.myTurn?.championId === 157);
  check(true, "my pre-pick's ban hovered on my ban turn (not locked)");
  check((await act("champ-select/hover", { championId: 999 })).status === 400, "non-existent champion rejected");
  check((await act("champ-select/hover", { championId: 157 })).status === 204, "hover ban (Yasuo)");
  await waitFor("ban hovered", () => state?.champSelect?.myTurn?.championId === 157);
  check((await act("champ-select/lock")).status === 204, "lock ban");
  await waitFor("ban done", () => state?.champSelect?.myTurn === null);

  // --- pick ---
  await waitFor("my pick turn", () => state?.champSelect?.myTurn?.type === "pick", 40_000);
  const cs = state!.champSelect!;
  check(!cs.pickableChampionIds.includes(157), "banned champion no longer pickable");
  const choice = cs.pickableChampionIds.includes(222) ? 222 : cs.pickableChampionIds[0]!;
  const banned = [...cs.bans.myTeam, ...cs.bans.theirTeam][0];
  if (banned) check((await act("champ-select/hover", { championId: banned })).status === 400, "banned champion can't be hovered");
  check((await act("champ-select/hover", { championId: choice })).status === 204, `hover pick (${choice})`);
  await waitFor("pick hovered", () => state?.champSelect?.myTurn?.championId === choice);
  check((await act("champ-select/lock")).status === 204, "lock in");
  await waitFor("locked", () => state?.champSelect?.hasLockedPick);
  check(state!.champSelect!.myTeam.find((p) => p.isMe)!.championId === choice, "my locked champion shown");

  // --- recommended runes ---
  const recs = await get<{ championId: number; index: number }[]>("/api/runes/recommended");
  check(recs.length === 2 && recs[0]!.championId === choice, "League's recommended pages listed");
  const pageCount = state!.runes!.pages.length;
  check((await act("runes/recommended", { championId: choice, index: 0 })).status === 204, "apply recommended page");
  await waitFor("phone page", () => state?.runes?.pages.find((p) => p.name.startsWith("Phone: ") && p.isCurrent));
  check(state!.runes!.pages.length === pageCount + 1, "recommended page saved to a new page");
  check((await act("runes/recommended", { championId: choice, index: 1 })).status === 204, "apply another recommendation");
  check(state!.runes!.pages.length === pageCount + 1, "the connector's page is reused, not a new one");
  check((await act("runes/recommended", { championId: choice + 1, index: 0 })).status === 409, "stale champion refused");
  await waitFor("InProgress", () => state?.phase === "InProgress", 60_000);
  check(state!.game === "loading", "loading screen shown while the game loads");
  await waitFor("game loaded", () => state?.game === "playing", 15_000);
  check(state!.phase === "InProgress", "game started once it sent GameStart");
  mockKey("i");
  await waitFor("invitation in game", () => state?.invitations.length === 1);
  check((await act("invitations/accept", { invitation: state!.invitations[0]!.handle })).status === 409, "can't join a lobby mid-game");
  check((await act("invitations/decline", { invitation: state!.invitations[0]!.handle })).status === 204, "can decline mid-game");

  // --- the game ends: Play again from the phone ---
  check((await act("lobby/play-again")).status === 409, "no Play again while the game is on");
  mockKey("e");
  await waitFor("stats loading", () => state?.phase === "WaitingForStats");
  check((await act("lobby/play-again")).status === 409, "no Play again while the stats load");
  await waitFor("honor screen", () => state?.phase === "PreEndOfGame" && !!state.postGame, 10_000);
  const endScreen = state!.postGame!;
  const everyone = endScreen.teams.flatMap((t) => t.players);
  check(endScreen.result === "victory" && endScreen.teams[0]!.isMine && everyone.filter((p) => p.isMe).length === 1, "end-of-game scoreboard: my team first, me in it");
  check(endScreen.honorsLeft === 4 && everyone.filter((p) => p.honor).length === 9, "honor offered for allies and opponents");
  check(!JSON.stringify(endScreen).includes("puuid"), "no puuid on the end-of-game screen");
  const pick = everyone.find((p) => p.honor && !p.isMe)!;
  check((await act("honor/player", { player: pick.honor })).status === 204, "honor a player");
  await waitFor("honored", () => state?.postGame?.teams.flatMap((t) => t.players).some((p) => p.honored && p.name === pick.name) === true);
  check(state!.postGame!.honorsLeft === 3, "one honor used, three left");
  check((await act("honor/player", { player: pick.honor })).status === 409, "can't honor the same player twice");
  await waitFor("game chat", () => state?.chat?.kind === "postGame", 10_000);
  check(true, "end-of-game chat followed");
  check((await act("lobby/play-again")).status === 204, "Play again from the end-of-game screen");
  await waitFor("lobby after Play again", () => state?.phase === "Lobby" && state.lobby?.queueId === 420, 10_000);
  check(true, "back in a lobby in the same mode");

  // --- reconnect ---
  mock.kill();
  await waitFor("disconnect noticed", () => state?.lcu === "searching", 15_000);
  check(state!.phase === null && state!.champSelect === null, "state cleared when client closes");
  mockLines = [];
  mock = start("dev/mock-lcu.ts", mockArgs, (l) => mockLines.push(l));
  await waitFor("reconnected", () => state?.lcu === "connected" && state.phase === "Lobby", 20_000);
  check(true, "reconnected after client restart");
  const lcuPassword2 = readFileSync(path.join(dir, "lockfile"), "utf8").split(":")[3]!;

  // --- ARAM: bench and rerolls ---
  mockKey("a");
  await waitFor("ARAM champ select", () => state?.champSelect?.bench && state.champSelect.rerollsLeft === 2);
  const mine = () => state?.champSelect?.myTeam.find((p) => p.isMe)?.championId ?? 0;
  const first = mine();
  check(first > 0 && !state!.champSelect!.myTurn, "ARAM: champion handed out, no turn to take");
  check((await act("champ-select/bench", { championId: 999 })).status === 409, "ARAM: can't take a champion that isn't on the bench");
  check((await act("champ-select/reroll")).status === 204, "ARAM: reroll");
  await waitFor("rerolled", () => state?.champSelect?.rerollsLeft === 1 && mine() !== first && state.champSelect.bench?.includes(first));
  check(true, "ARAM: new champion, old one on the bench, one reroll left");
  check((await act("champ-select/bench", { championId: first })).status === 204, "ARAM: swap back from the bench");
  await waitFor("swapped back", () => mine() === first);
  check(true, "ARAM: bench swap applied");
  check(out.includes("Champ select mode: queue 450"), "ARAM: mode logged");

  // --- choose one of two ---
  mockKey("m");
  await waitFor("two champions offered", () => state?.champSelect?.choices.length === 2 && state.champSelect.myTurn?.type === "pick");
  const offered = state!.champSelect!.choices;
  const notOffered = state!.champSelect!.pickableChampionIds.find((id) => !offered.includes(id))!;
  check((await act("champ-select/hover", { championId: notOffered })).status !== 204, "choose-one: other champions refused");
  check((await act("champ-select/hover", { championId: offered[1]! })).status === 204, "choose-one: hover an offered champion");
  await waitFor("offered hovered", () => state?.champSelect?.myTurn?.championId === offered[1]);
  check((await act("champ-select/lock")).status === 204, "choose-one: lock in");
  await waitFor("choose-one locked", () => state?.champSelect?.hasLockedPick && mine() === offered[1]);
  check(true, "choose-one: locked the offered champion");
  mockKey("l");
  await waitFor("back to lobby", () => state?.phase === "Lobby");

  // --- opening a lobby from the phone ---
  mockKey("0");
  await waitFor("no lobby", () => state?.phase === "None");
  check((await act("lobby/mode", { queueId: 450 })).status === 204, "open an ARAM lobby with no lobby open");
  await waitFor("ARAM lobby opened", () => state?.phase === "Lobby" && state.lobby?.queueName === "ARAM" && state.lobby.isLeader);
  check(true, "lobby opened from the phone");

  // --- champion slots (Swiftplay) ---
  check((await act("lobby/mode", { queueId: 480 })).status === 204, "switch to Swiftplay");
  await waitFor("empty slots", () => state?.lobby?.needsSlots && state.lobby.slots.length === 2 && !state.lobby.canStartActivity);
  const slotOptions = await get<{ champions: number[]; spells: { id: number }[] }>("/api/slots/options");
  const slot = (i: number, championId: number) => act("lobby/slot", { slot: i, championId, role: i ? "JUNGLE" : "MIDDLE", spell1Id: 4, spell2Id: i ? 11 : 14 });
  check((await slot(0, 99999)).status === 409, "slot with a champion I don't have refused");
  check((await slot(0, slotOptions.champions[0]!)).status === 204 && (await slot(1, slotOptions.champions[1]!)).status === 204, "both champion slots filled");
  await waitFor("slots shown and queue possible", () => state?.lobby?.canStartActivity && state.lobby.slots[1]!.role === "JUNGLE" && state.lobby.slots[1]!.championId === slotOptions.champions[1]);
  check(true, "Swiftplay can start once both slots are filled");

  // --- lobby controls as the leader ---
  const friendsNow = await get<{ handle: string; name: string }[]>("/api/friends");
  check((await act("lobby/invite", { friend: friendsNow.find((f) => f.name === "DuoPartner")!.handle })).status === 204, "invite DuoPartner again");
  await waitFor("DuoPartner in the party", () => state?.lobby?.members.some((m) => m.name === "DuoPartner"), 10_000);
  const me = () => state!.lobby!.members.find((m) => m.isMe)!;
  const duo = () => state!.lobby!.members.find((m) => m.name === "DuoPartner");
  check(state!.lobby!.canKick && me().isLeader && !duo()!.isLeader, "leader can kick, shown as leader");
  check((await act("lobby/kick", { member: me().handle })).status === 400, "can't kick myself");
  check((await act("lobby/promote", { member: me().handle })).status === 400, "can't promote myself");
  const duoHandle = duo()!.handle;
  check((await act("lobby/promote", { member: duoHandle })).status === 204, "hand the lead to DuoPartner");
  await waitFor("DuoPartner leads", () => duo()?.isLeader && !state!.lobby!.isLeader && !state!.lobby!.canKick);
  check((await act("lobby/kick", { member: duoHandle })).status === 409, "can't kick after handing over the lead");
  mockKey("l");
  await waitFor("own lobby", () => state?.lobby?.isLeader && state.lobby.members.length === 1);
  check((await act("lobby/invite", { friend: friendsNow.find((f) => f.name === "DuoPartner")!.handle })).status === 204, "invite DuoPartner once more");
  await waitFor("DuoPartner back", () => !!duo(), 10_000);
  check((await act("lobby/kick", { member: duo()!.handle })).status === 204, "kick DuoPartner");
  await waitFor("DuoPartner gone", () => state?.lobby?.members.length === 1 && !duo());
  check((await act("lobby/kick", { member: duoHandle })).status === 409, "kick someone no longer here refused");

  // --- the phone stays paired when Ward restarts ---
  ws.close();
  const exited = new Promise((r) => conn.once("exit", r));
  conn.kill();
  await exited;
  const from = out.length;
  const conn2 = start("src/main.ts", connArgs, (l) => (out += l + "\n"));
  await waitFor("connector restarted", () => out.slice(from).includes("enter code:"));
  check(/Remembered phones[\s\S]*1\. /.test(out.slice(from)), "window lists the remembered phone");
  const again = await fetch(base + "/api/state", { headers: { Authorization: `Bearer ${token}` } });
  check(again.status === 200, "phone key still works after restarting Ward");

  // --- secrets never printed ---
  check(!out.includes(token), "phone key never printed as text");
  check(!out.includes(lcuPassword) && !out.includes(lcuPassword2), "LCU passwords never printed");

  conn2.kill();
  mock.kill();
  rmSync(dataDir, { recursive: true, force: true });
  console.log("\nSMOKE TEST PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error("\n" + (e as Error).message);
  console.error("---- connector output ----\n" + out.split("\n").slice(-40).join("\n"));
  process.exit(1);
});
