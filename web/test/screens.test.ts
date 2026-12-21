import type { InvitationView } from "@shared/phone-api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as alerts from "../src/alerts";
import * as api from "../src/api";
import InvitationCards from "../src/components/InvitationCards.vue";
import ChampSelectScreen from "../src/screens/ChampSelectScreen.vue";
import LobbyScreen from "../src/screens/LobbyScreen.vue";
import ReadyCheckScreen from "../src/screens/ReadyCheckScreen.vue";
import { app, championName } from "../src/store";
import { champSelect, lobby, mount, phoneState, settle } from "./helpers";

const calls: [string, unknown][] = [];

beforeEach(() => {
  calls.length = 0;
  vi.spyOn(api, "action").mockImplementation(async (name, body) => void calls.push([name, body]));
  vi.spyOn(api, "iconUrl").mockResolvedValue(null);
  app.state = phoneState();
  app.champions = new Map([1, 2].map((id) => [id, { id, name: `Champ${id}`, alias: `c${id}`, positions: [] }]));
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("invitations", () => {
  const inv = (handle: string): InvitationView => ({ handle, from: "Duo", queueName: "ARAM", canAccept: true });

  it("sounds for the first invitation, once, and for each new one", async () => {
    const alert = vi.spyOn(alerts, "invitationAlert").mockImplementation(() => {});
    const first = mount(InvitationCards, { invitations: [inv("a")], phase: "Lobby" });
    expect(alert).toHaveBeenCalledTimes(1);
    first.props.invitations = [inv("a"), inv("b")];
    await settle();
    expect(alert).toHaveBeenCalledTimes(2);
    first.unmount();
    const again = mount(InvitationCards, { invitations: [inv("a")], phase: "Lobby" }); // after a reconnect
    expect(alert).toHaveBeenCalledTimes(2);
    again.unmount();
  });

  it("joins the one I tap, and not from a game", async () => {
    vi.spyOn(alerts, "invitationAlert").mockImplementation(() => {});
    const cards = mount(InvitationCards, { invitations: [inv("c")], phase: "Lobby" });
    cards.button("Join").click();
    await settle();
    expect(calls).toEqual([["invitations/accept", { invitation: "c" }]]);
    cards.props.phase = "ChampSelect";
    await settle();
    expect(cards.button("Join").disabled).toBe(true);
    cards.unmount();
  });
});

describe("ready check", () => {
  it("accepts and declines", async () => {
    vi.spyOn(alerts, "readyCheckAlert").mockImplementation(() => {});
    const readyCheck = { state: "InProgress", playerResponse: "None", timer: 1 };
    app.state = phoneState({ phase: "ReadyCheck", readyCheck });
    const screen = mount(ReadyCheckScreen, { readyCheck });
    expect(alerts.readyCheckAlert).toHaveBeenCalled();
    screen.button(/accept/i).click();
    await settle();
    screen.button(/decline/i).click();
    await settle();
    expect(calls.map(([name]) => name)).toEqual(["ready-check/accept", "ready-check/decline"]);
    screen.unmount();
  });
});

describe("lobby", () => {
  const issue = { code: "partySameRoleMine" as const, params: { role: "JUNGLE" } };

  it("starts the queue", async () => {
    const screen = mount(LobbyScreen, { lobby: lobby(), runes: null });
    screen.button("Find match").click();
    await settle();
    expect(calls).toEqual([["queue/start", undefined]]);
    screen.unmount();
  });

  it("blocks on a party problem known to stop the queue, and only mentions one that may not", () => {
    const stops = mount(LobbyScreen, { lobby: lobby({ partyIssue: issue, partyIssueStops: true }), runes: null });
    expect(stops.button("Find match").disabled).toBe(true);
    const hint = mount(LobbyScreen, { lobby: lobby({ partyIssue: issue }), runes: null });
    expect(hint.button("Find match").disabled).toBe(false);
    for (const s of [stops, hint]) expect(s.text()).toContain("both have Jungle");
  });
});

describe("champion slots", () => {
  const none = { championId: 0, role: null, spells: [0, 0] as [number, number] };
  const spells = [["Flash", 4], ["Smite", 11], ["Ignite", 14], ["Teleport", 12]].map(([name, id]) => ({ name: name as string, id: id as number }));

  it("fills a slot with champion, role and fitting spells, then saves it", async () => {
    vi.spyOn(api, "fetchSlotOptions").mockResolvedValue({ champions: [2], spells });
    const screen = mount(LobbyScreen, { lobby: lobby({ showRoles: false, needsSlots: true, slots: [none, none], canStartActivity: false }), runes: null });
    expect(screen.text()).toContain("Choose your two champions first.");
    screen.button("Second choice").click();
    await settle();
    expect(screen.button("Save").disabled).toBe(true);
    screen.button("Jungle").click();
    await settle();
    screen.button(/^\s*\+?\s*Choose a champion\s*$/).click();
    await settle();
    expect(screen.el.querySelector(".sheet")!.textContent).not.toContain(championName(1)); // not mine to play
    screen.button(championName(2)).click();
    await settle();
    screen.button("Save").click();
    await settle();
    expect(calls).toEqual([["lobby/slot", { slot: 1, championId: 2, role: "JUNGLE", spell1Id: 4, spell2Id: 11 }]]);
    expect(screen.el.querySelector(".sheet")).toBeNull();
    screen.unmount();
  });
});

describe("champ select", () => {
  it("hovers what I tap and locks in the champion it shows", async () => {
    vi.spyOn(alerts, "myTurnAlert").mockImplementation(() => {});
    const screen = mount(ChampSelectScreen, { cs: champSelect(), runes: null });
    const lockButton = () => screen.el.querySelector<HTMLButtonElement>("button.lock")!;
    expect(lockButton().disabled).toBe(true);
    screen.button(championName(2)).click();
    await settle();
    expect(calls).toEqual([["champ-select/hover", { championId: 2 }]]);

    screen.props.cs = champSelect({ myTurn: { type: "pick", championId: 2 } });
    await settle();
    expect(lockButton().disabled).toBe(false);
    lockButton().click();
    await settle();
    expect(calls.at(-1)).toEqual(["champ-select/lock", { championId: 2 }]);
    screen.unmount();
  });
});
