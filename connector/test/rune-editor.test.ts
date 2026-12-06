import { describe, expect, it } from "vitest";
import { PERKS, STYLES } from "../dev/rune-data";
import { runAction, type ActionContext } from "../src/actions";
import { Handles } from "../src/handles";
import type { HttpMethod, LcuHttp } from "../src/lcu/http";
import { Loadout, plainText } from "../src/loadout";
import { pageProblem, type RuneTree } from "../src/shared/runes";
import { deriveRunes } from "../src/state/store";
import { expectError, fakeLcu, ok, type Route } from "./fake-lcu";

/** The tree as Ward reads it from the live client's answers (see dev/rune-data.ts). */
async function liveTree(): Promise<RuneTree> {
  const lcu = fakeLcu({ "GET /lol-perks/v1/styles": ok(STYLES), "GET /lol-perks/v1/perks": ok(PERKS) });
  const loadout = new Loadout();
  loadout.attach(lcu.http);
  return (await loadout.runeTree())!;
}

// Pages a live client held on 2026-12-07 (League made or accepted them).
const CAITLYN = { primaryStyleId: 8000, subStyleId: 8200, perkIds: [8008, 8009, 9103, 8014, 8233, 8236, 5005, 5008, 5001] };
const EVELYNN = { primaryStyleId: 8100, subStyleId: 8300, perkIds: [8112, 8143, 8140, 8105, 8347, 8304, 5008, 5008, 5001] };

describe("rune tree", () => {
  it("reads every path's keystones, rows and shards, with plain-text descriptions", async () => {
    const tree = await liveTree();
    expect(tree.styles.map((s) => s.name)).toEqual(["Precision", "Domination", "Sorcery", "Inspiration", "Resolve"]);
    const precision = tree.styles[0]!;
    expect(precision.keystones).toEqual([8005, 8008, 8021, 8010]);
    expect(precision.rows).toEqual([
      [9101, 9111, 8009],
      [9104, 9105, 9103],
      [8014, 8017, 8299],
    ]);
    expect(precision.shards).toEqual([
      [5008, 5005, 5007],
      [5008, 5010, 5001],
      [5011, 5013, 5001],
    ]);
    expect(precision.subStyles).toEqual([8200, 8400, 8300, 8100]);
    // Only runes a page can hold, each once.
    expect(tree.perks).toHaveLength(new Set(STYLES.flatMap((s) => s.slots.flatMap((x) => x.perks))).size);
    expect(tree.perks.find((p) => p.id === 5008)).toEqual({ id: 5008, name: "Adaptive Force", desc: "+9 Adaptive Force" });
    for (const p of tree.perks) expect(p.desc).not.toMatch(/[<>]/);
  });

  it("serves rune icons only from the paths League listed for them", async () => {
    const lcu = fakeLcu({ "GET /lol-perks/v1/styles": ok(STYLES), "GET /lol-perks/v1/perks": ok(PERKS) });
    const asked: string[] = [];
    const plain = lcu.http.request.bind(lcu.http);
    (lcu.http as { request: LcuHttp["request"] }).request = async (method: HttpMethod, path: string, body?: unknown) => {
      if (!path.endsWith(".png")) return plain(method, path, body);
      asked.push(path);
      return { status: 200, contentType: "image/png", body: Buffer.from("png") };
    };
    const loadout = new Loadout();
    loadout.attach(lcu.http);
    // Asked before the editor opened: the tree is read then.
    expect(await loadout.image("perk", 5008)).not.toBeNull();
    expect(await loadout.image("perk", 99999)).toBeNull();
    expect(asked).toEqual(["/lol-game-data/assets/v1/perk-images/StatMods/StatModsAdaptiveForceIcon.png"]);
  });

  it("is null when League's data has no usable tree, and read only once", async () => {
    const broken = fakeLcu({ "GET /lol-perks/v1/styles": ok(STYLES.map((s) => ({ ...s, slots: [] }))), "GET /lol-perks/v1/perks": ok(PERKS) });
    const a = new Loadout();
    a.attach(broken.http);
    expect(await a.runeTree()).toBeNull();
    const lcu = fakeLcu({ "GET /lol-perks/v1/styles": ok(STYLES), "GET /lol-perks/v1/perks": ok(PERKS) });
    const b = new Loadout();
    b.attach(lcu.http);
    await b.runeTree();
    await b.runeTree();
    expect(lcu.calls).toHaveLength(2);
  });

  it("turns League's markup into plain text", () => {
    expect(plainText("+<attention>18</attention> Summoner Spell Haste<br>+<attention>10</attention> Item Haste")).toBe("+18 Summoner Spell Haste\n+10 Item Haste");
    expect(plainText("Hitting a champion with 3 <b>separate</b> attacks")).toBe("Hitting a champion with 3 separate attacks");
    expect(plainText("a &lt;b&gt; &amp;amp; c&nbsp;d")).toBe("a <b> &amp; c d");
    expect(plainText(42)).toBe("");
  });
});

describe("rune page rules", () => {
  it("accept League's own default page for every path, and pages a live client holds", async () => {
    const tree = await liveTree();
    for (const s of tree.styles) expect(pageProblem(tree, { primaryStyleId: s.id, subStyleId: s.defaultSubStyle, perkIds: s.defaultPerks })).toBeNull();
    expect(pageProblem(tree, CAITLYN)).toBeNull();
    expect(pageProblem(tree, EVELYNN)).toBeNull();
    // League keeps the secondary runes in pick order, not row order.
    expect(pageProblem(tree, { ...EVELYNN, perkIds: [8112, 8143, 8140, 8105, 8304, 8347, 5008, 5008, 5001] })).toBeNull();
  });

  it("refuse pages League wouldn't take", async () => {
    const tree = await liveTree();
    const ids = CAITLYN.perkIds;
    const bad = (change: Partial<typeof CAITLYN>) => pageProblem(tree, { ...CAITLYN, ...change });
    expect(bad({ subStyleId: 8000 })).toMatch(/can't be the primary/);
    expect(bad({ primaryStyleId: 1234 })).toMatch(/unknown primary/);
    expect(bad({ perkIds: ids.slice(0, 8) })).toMatch(/9 runes/);
    expect(bad({ perkIds: [8112, ...ids.slice(1)] })).toMatch(/keystone/); // Domination's keystone on a Precision page
    expect(bad({ perkIds: [ids[0]!, ids[2]!, ids[1]!, ...ids.slice(3)] })).toMatch(/row 1/); // rows swapped
    expect(bad({ perkIds: [...ids.slice(0, 4), 8233, 8234, ...ids.slice(6)] })).toMatch(/different rows/); // both Sorcery row 2
    expect(bad({ perkIds: [...ids.slice(0, 4), 8214, 8236, ...ids.slice(6)] })).toMatch(/secondary path's rows/); // a keystone as secondary
    expect(bad({ perkIds: [...ids.slice(0, 6), 5011, 5008, 5001] })).toMatch(/shard 1/); // a defense shard in the offense row
  });
});

describe("rune pages view for the editor", () => {
  it("carries each page's runes and whether League lets me delete it", () => {
    const view = deriveRunes(
      [
        { id: 1, name: "Precision", isEditable: false, isDeletable: false, primaryStyleId: 8000, subStyleId: 8400, selectedPerkIds: [8005, 9111] },
        { id: 101, name: "Mine", isEditable: true, isDeletable: true, ...{ primaryStyleId: 8000, subStyleId: 8200, selectedPerkIds: CAITLYN.perkIds } },
        { id: 102, name: "Odd", isEditable: true, selectedPerkIds: "nope" },
      ],
      null,
      new Handles(),
    )!;
    expect(view.pages.map((p) => [p.name, p.isDeletable, p.perkIds])).toEqual([
      ["Mine", true, CAITLYN.perkIds],
      ["Odd", true, []],
      ["Precision", false, [8005, 9111]],
    ]);
  });
});

// ---------- actions ----------

const PAGES = [
  { id: 1, name: "Precision", isEditable: false, isDeletable: false, current: false, primaryStyleId: 8000, subStyleId: 8400 },
  { id: 101, name: "Moba: Most Popular Caitlyn Build", isEditable: true, isDeletable: true, current: true, ...CAITLYN, selectedPerkIds: CAITLYN.perkIds, uiPerks: [] },
  { id: 102, name: "Jungle", isEditable: true, isDeletable: false, current: false, primaryStyleId: 8100, subStyleId: 8300 },
];

async function setup(opts: { phase?: string; pages?: unknown[]; extra?: Record<string, Route>; noTree?: boolean } = {}) {
  const handles = new Handles();
  const view = deriveRunes(PAGES, null, handles)!;
  const handleOf = (name: string) => view.pages.find((p) => p.name === name)!.handle;
  const lcu = fakeLcu({
    "GET /lol-gameflow/v1/gameflow-phase": ok(opts.phase ?? "Lobby"),
    "GET /lol-perks/v1/pages": ok(opts.pages ?? PAGES),
    "GET /lol-perks/v1/inventory": ok({ canAddCustomPage: true, ownedPageCount: 3 }),
    "PUT /lol-perks/v1/pages/101": ok({}),
    "POST /lol-perks/v1/pages": () => ({ status: 200, json: { id: 555 } }),
    "PUT /lol-perks/v1/currentpage": ok(),
    "DELETE /lol-perks/v1/pages/101": ok(),
    ...opts.extra,
  });
  const tree = opts.noTree ? null : await liveTree();
  const ctx: ActionContext = {
    http: lcu.http,
    handles,
    loadout: { availableSpells: async () => null, selectableSkinIds: async () => null, runeTree: async () => tree },
  };
  return { lcu, ctx, handleOf };
}

describe("runes/save", () => {
  it("writes the new runes onto my page, keeps its name and makes it current", async () => {
    const s = await setup();
    await runAction("runes/save", { page: s.handleOf("Moba: Most Popular Caitlyn Build"), ...EVELYNN }, s.ctx);
    expect(s.lcu.writes()).toEqual([
      {
        method: "PUT",
        path: "/lol-perks/v1/pages/101",
        body: { ...PAGES[1], name: "Moba: Most Popular Caitlyn Build", primaryStyleId: 8100, subStyleId: 8300, selectedPerkIds: EVELYNN.perkIds, current: true },
      },
      { method: "PUT", path: "/lol-perks/v1/currentpage", body: 101 },
    ]);
  });

  it("renames the page when the editor sends a name, cleaned to one line", async () => {
    const s = await setup();
    await runAction("runes/save", { page: s.handleOf("Moba: Most Popular Caitlyn Build"), name: "  ADC\n  Lethal  ", ...CAITLYN }, s.ctx);
    expect((s.lcu.writes()[0]!.body as { name: string }).name).toBe("ADC Lethal");
  });

  it("makes a new page when no page is given, if League has room", async () => {
    const s = await setup();
    await runAction("runes/save", { name: "Eve", ...EVELYNN }, s.ctx);
    expect(s.lcu.writes()).toEqual([
      { method: "POST", path: "/lol-perks/v1/pages", body: { name: "Eve", primaryStyleId: 8100, subStyleId: 8300, selectedPerkIds: EVELYNN.perkIds, current: true } },
      { method: "PUT", path: "/lol-perks/v1/currentpage", body: 555 },
    ]);
    const full = await setup({ extra: { "GET /lol-perks/v1/inventory": ok({ canAddCustomPage: false, ownedPageCount: 3 }) } });
    await expectError(runAction("runes/save", { name: "Eve", ...EVELYNN }, full.ctx), 409, /Delete or edit one/);
    expect(full.lcu.writes()).toHaveLength(0);
  });

  it("refuses a page League wouldn't take, before touching the client", async () => {
    const s = await setup();
    const page = s.handleOf("Moba: Most Popular Caitlyn Build");
    await expectError(runAction("runes/save", { page, ...CAITLYN, subStyleId: 8000 }, s.ctx), 400, /wouldn't take/);
    await expectError(runAction("runes/save", { page, ...CAITLYN, perkIds: [8112, ...CAITLYN.perkIds.slice(1)] }, s.ctx), 400, /wouldn't take/);
    expect(s.lcu.writes()).toHaveLength(0);
  });

  it("refuses bad input", async () => {
    const s = await setup();
    const page = s.handleOf("Moba: Most Popular Caitlyn Build");
    await expectError(runAction("runes/save", { page, ...CAITLYN, perkIds: CAITLYN.perkIds.slice(1) }, s.ctx), 400, /9 rune ids/);
    await expectError(runAction("runes/save", { page, ...CAITLYN, perkIds: ["8008", ...CAITLYN.perkIds.slice(1)] }, s.ctx), 400, /9 rune ids/);
    await expectError(runAction("runes/save", { page, ...CAITLYN, name: "   " }, s.ctx), 400, /name/);
    await expectError(runAction("runes/save", { page, ...CAITLYN, name: "x".repeat(26) }, s.ctx), 400, /at most 25/);
    await expectError(runAction("runes/save", { page, ...CAITLYN, name: 5 }, s.ctx), 400, /string/);
    await expectError(runAction("runes/save", { ...CAITLYN }, s.ctx), 400, /needs a name/);
    await expectError(runAction("runes/save", { page: 101, ...CAITLYN }, s.ctx), 400, /handle/);
    await expectError(runAction("runes/save", { page, ...CAITLYN, id: 101 }, s.ctx), 400, /unexpected/);
    expect(s.lcu.writes()).toHaveLength(0);
  });

  it("won't change presets, gone pages, or anything during a game", async () => {
    const s = await setup();
    await expectError(runAction("runes/save", { page: s.handleOf("Precision"), ...CAITLYN }, s.ctx), 409, /preset/);
    const gone = await setup({ pages: PAGES.filter((p) => p.id !== 101) });
    await expectError(runAction("runes/save", { page: gone.handleOf("Moba: Most Popular Caitlyn Build"), ...CAITLYN }, gone.ctx), 409, /isn't there/);
    const inGame = await setup({ phase: "InProgress" });
    await expectError(runAction("runes/save", { page: inGame.handleOf("Moba: Most Popular Caitlyn Build"), ...CAITLYN }, inGame.ctx), 409, /during a game/);
    const noTree = await setup({ noTree: true });
    await expectError(runAction("runes/save", { page: noTree.handleOf("Moba: Most Popular Caitlyn Build"), ...CAITLYN }, noTree.ctx), 503, /Couldn't read the runes/);
    expect([...s.lcu.writes(), ...gone.lcu.writes(), ...inGame.lcu.writes(), ...noTree.lcu.writes()]).toHaveLength(0);
  });
});

describe("runes/delete", () => {
  it("deletes my page", async () => {
    const s = await setup();
    await runAction("runes/delete", { page: s.handleOf("Moba: Most Popular Caitlyn Build") }, s.ctx);
    expect(s.lcu.writes()).toEqual([{ method: "DELETE", path: "/lol-perks/v1/pages/101", body: undefined }]);
  });

  it("refuses presets, pages League won't delete, gone pages and games", async () => {
    const s = await setup();
    await expectError(runAction("runes/delete", { page: s.handleOf("Precision") }, s.ctx), 409, /preset/);
    await expectError(runAction("runes/delete", { page: s.handleOf("Jungle") }, s.ctx), 409, /doesn't let you delete/);
    await expectError(runAction("runes/delete", { page: "AAAAAAAAAAAA" }, s.ctx), 409, /isn't there/);
    const inGame = await setup({ phase: "InProgress" });
    await expectError(runAction("runes/delete", { page: inGame.handleOf("Moba: Most Popular Caitlyn Build") }, inGame.ctx), 409, /during a game/);
    expect([...s.lcu.writes(), ...inGame.lcu.writes()]).toHaveLength(0);
  });
});
