# Ward

Control your League of Legends client from your phone over your home Wi-Fi. Step away from your desk without missing the queue pop. From the phone you can:
- accept or decline ready checks, or let Ward accept them for you
- choose the game mode (or open a lobby) and pick your two roles
- start or cancel the queue
- hover, ban and lock in champions (filtered by role, like in League), or set pre-picks and pre-bans per role that Ward hovers (and, if you like, locks in) for you
- in ARAM, reroll and swap with the bench; in modes that offer you a few champions, pick one of them
- accept, decline or ask for role swaps, pick-order swaps and champion trades
- choose your summoner spells, skin and chroma
- choose your rune page, edit its runes like in League's own rune editor, make a new page or delete one, or apply the page League recommends for your champion
- join or decline lobby invitations, and invite online friends to your lobby
- read and write in the lobby chat and your team's champ select chat

There's no cloud and no accounts. Everything stays on your local network. The only thing Ward fetches from the internet is its own updates, from this GitHub repository.

**[Download the latest Ward.exe](https://github.com/OverXone/ward/releases/latest)** (Windows)

## Install and use (Windows)

1. **Download `Ward.exe`** from the [Releases page](https://github.com/OverXone/ward/releases/latest) and put it anywhere, for example on your desktop. It's a single file (about 90 MB) with nothing to install.
2. **Double-click it.** Windows may warn you first:
   - **"Windows protected your PC" (SmartScreen):** click **More info**, then **Run anyway**. It appears because the exe isn't code-signed.
   - **Windows Firewall:** the app shows up as **Ward**. Tick **Private networks** only and **untick Public networks**, then click **Allow**. Your phone can't connect without this.
3. **Connect your phone** (same Wi-Fi as the PC). You only do this once per phone:
   - **Scan the QR code** in the Ward window with your phone camera. That signs the phone in, with nothing to type. Or
   - open the address the window shows (like `http://192.168.1.20:47800`) on the phone and type the 8-character code.
4. **That's it.** Once your phone is paired, the window hides and Ward keeps running in the tray (the icon near the clock). Start League whenever you like; Ward finds it on its own.

Good to know:
- **Ward lives in the tray.** Closing the Ward window doesn't quit Ward; it keeps running in the background so your phone stays connected. Click the Ward icon in the tray to open the window again, or right-click it and choose **Quit Ward** (the window has a **Quit Ward** button too). Windows 11 may hide new tray icons behind the **^** arrow next to the clock; drag the Ward icon onto the taskbar to keep it in sight. Double-clicking `Ward.exe` while it's running just opens its window.
- **The window and tray icon come from a small helper**, `ward-tray-….exe`, that Ward unpacks into `%APPDATA%\Ward` when it starts. If your antivirus blocks it, Ward still runs with a plain tray icon: clicking it shows the address and a pairing code in a notification.
- **Ward updates itself.** Each time you start it, it checks GitHub for a newer version. If there is one, it downloads it in the background (your phone can already connect), replaces `Ward.exe` and restarts. If you're in a queue or a game by then, it waits until that's over, or until you click **Update**. Phones reconnect and load the new version by themselves. While it runs, it checks every few hours and tells you when an update is out: click **Update** in the Ward window, or right-click the tray icon and choose **Update**. Every update is signed, and Ward installs only files signed with its release key. To turn this off, start it with `Ward.exe --no-update-check`. Versions before 0.4.0 don't update themselves, so download 0.4.0 once by hand.
- **The PC remembers your phone.** After you pair once, the phone connects by itself every time you start Ward. The Ward window lists them under **Paired phones**. To remove one, select it and click **Forget this phone** (or **Forget all**), or tap **Unpair this phone** on the phone. A phone that hasn't connected for 30 days is forgotten.
- **Pairing another phone:** the QR code works once, and so does the typed code. The code changes every 5 minutes while the window is open (it shows how long is left); after a phone pairs, the window shows a new QR code and code by itself. **New QR code** makes new ones right away.
- **Start with Windows:** tick it at the bottom of the Ward window (or right-click the tray icon). Ward then starts in the tray when you sign in, without opening its window. It's off until you turn it on.
- **Something went wrong?** **Save log...** in the Ward window saves the activity log, including earlier runs, to a text file you can send. Phone keys and League's password are left out of it, but it does name your phones and your PC's local address.
- **If your PC's address changes** (rare: your router usually gives the PC the same one each time), Ward moves to the new address by itself, also while it's running, and says so. Scan the QR code once more, and add the home-screen icon again, because the old icon points to the old address.
- **Add it to your home screen** (browser menu, "Add to Home Screen") so it opens like an app. On iPhone the icon doesn't share Safari's login, so open the icon and type the code there once.
- **Auto-accept:** switch on **Auto-accept match** in the lobby or while queued, and Ward accepts ready checks by itself, two seconds after the match pops (so you can still tap Decline). It only does this if a phone had Ward open at some point during this queue, in the last 15 minutes, so a match is never accepted while you're away from both the PC and the phone. The page doesn't have to stay open: you can switch to another app or lock the phone while you wait. The setting stays on until you switch it off.
- **The screen stays on** while Ward is open on the phone, except during a game, so alerts aren't missed. If it still turns off, tap the screen once: phones only allow this after a tap.
- **Dodge timer:** when League puts a delay on your queue (dodge timer, low-priority queue), the lobby and queue screens count it down. You can still tap **Find match**; League starts searching when it ends.
- **Pre-picks and bans:** in the lobby, tap **Pre-picks** and choose up to three champions to pick for each role (plus **Any role**, used in blind pick and after a role's own choices). Each pick has up to three bans of its own, for when you play it, and each role has up to three **Other bans** for when you play something else. In champion select, Ward hovers the first one that's still available for the role you got: your pick as your intent during planning (teammates see it), on your ban turn the bans for the champion you intend to play (then the other bans), and your pick when it's your turn to pick. It skips champions that are banned or taken, and ones a teammate is showing. Anything you hover yourself is left alone. Locking in is still your tap, unless you turn on **Lock in my pick** or **Lock in my ban** at the bottom of the sheet: then, with 3 seconds left in your turn, Ward locks in what it hovered, if that's still what's showing (a champion you choose yourself is never locked for you). In champion select the phone says when it will, with a **Not this game** button that turns it off until the next champion select. The lists and switches are saved on the PC, so they work even when your phone's screen is off.
- **Favorite champions:** long-press a champion in the grid to star it. When you're picking, starred champions come first.
- **Role filter:** the chips under the champion search (**All**, **Top**, **Jungle**, **Mid**, **Bot**, **Support**) show only the champions League recommends for that role, the same list as the role filter in League's own champion grid. A name you search for still shows up if it's outside the chosen role. When you choose pre-picks for a role, the grid starts on that role.
- **Swaps:** a teammate's swap request pops up with Accept and Decline. To ask someone, tap a teammate with the ⇄ badge.
- **ARAM:** a **Bench** panel lists the bench champions (tap one to swap) and a **Reroll** button shows how many rerolls you have left. When League offers you only a few champions, the phone shows just those as big tiles.
- **Spells and skin:** tap a spell under the teams to change it (choosing the other slot's spell swaps them). After you lock in, a **Skin** button lists the skins and chromas you own.
- **Runes:** the **Runes** button (in the lobby and in champ select) switches your active page. In champ select it also offers League's recommended pages for your champion. A recommendation is saved to a page named **"Phone: <champion>"**: Ward creates it if you have a free page slot and reuses it afterwards. A recommendation never changes your other pages.
- **Rune editor:** in the Runes list, the pencil next to one of your pages opens it in an editor laid out like League's: pick the primary path, its keystone and one rune per row, a secondary path with two runes from different rows, and the three stat shards. Tap any rune to read what it does. You can rename the page (up to 25 characters), and **New page** starts one from League's default page when you have a free slot. **Save** writes it to League and makes it your current page; **Delete page** asks first, because League deletes it for good. League's preset pages can't be edited, and runes can't change during a game. In champ select the editor shows the turn timer. If every slot is taken, rename one of your pages to start with "Phone" and Ward will use that one. If Mobalytics (or a similar tool) also sets your runes, whichever changes the page last wins.
- **Game mode and roles:** in the lobby, the party leader taps the mode name to switch to another mode; modes your party can't play are greyed out with the reason. With no lobby open, **Choose a game mode** opens one. In Draft and Ranked, tap **First role** or **Second role** to pick (choosing the other slot's role swaps them; Fill needs no second role). Quickplay and Swiftplay champion picks are set on the PC.
- **Swiftplay and Quickplay:** these modes ask for two champions before the queue. In the lobby, tap **First choice** or **Second choice** and set the champion, role and summoner spells. Ward uses League's suggested runes for that champion; to change them, use the PC.
- **Invitations:** when someone invites you, a card with **Join** and **Decline** appears on every screen. In your lobby, **Invite friends** lists friends who are online in League.
- **Chat:** in the lobby and while queued, **Lobby chat** shows the latest message; in champ select, the chat button sits next to the timer. A red number counts unread messages and the phone buzzes briefly when a teammate writes. Messages are up to 200 characters. In champ select, teammates whose names League hides show as "Ally 2" and so on, the same as in the team list.
- **Don't show the window on stream or screen share.** Until it's used, the QR code signs in whoever scans it on your Wi-Fi.

### Phone can't open the page?

- **Firewall:** if you clicked the wrong option or Cancel, Windows saved a **Block** rule and won't ask again. To fix it:
  1. Press Start, type **Windows Defender Firewall with Advanced Security**, open it and click **Inbound Rules**.
  2. Delete every rule named **Ward**, **ward.exe** or **Node.js JavaScript Runtime** (older versions) whose program path ends in `Ward.exe` (usually one for TCP, one for UDP).
  3. Start `Ward.exe` again and answer the prompt: **Private** ticked, **Public** unticked.
- **Wi-Fi set to Public:** if Windows treats your home Wi-Fi as a public network, the Private rule doesn't apply. Open **Settings → Network & internet → Wi-Fi → (your network)** and set **Network profile type** to **Private**.
- Type `http://`, not `https://`. The connector logs a warning when a phone tries `https`.
- The phone must be on the same home Wi-Fi (not guest Wi-Fi, not mobile data).
- **Brave:** allow the site's local network permission when Brave asks (or in the site settings).
- **PC with several networks** (VPN, virtual adapters): the activity log lists the other addresses it found. To pick one, make a shortcut to `Ward.exe` and add ` --host <ip>` to its target.
- Ward logs every connection attempt and every refused request in the Ward window's activity log, so check there.

## Developer quick start

Requires Node 24+.

```bash
npm install
npm test               # unit + LAN server tests
npm run typecheck      # tsc on the connector
npm run build:web      # vue-tsc + vite build of the phone UI
npm run smoke          # end-to-end against the mock League client
```

CI (`.github/workflows/ci.yml`) runs typecheck, tests and the phone UI build on every pull request; `main` only takes changes that pass.

Layout: `connector/` is the PC side (Node, TypeScript: League client connection in `src/lcu`, phone server in `src/server`, phone actions in `src/actions.ts`, state in `src/state`), `web/` is the phone UI (Vue), `tray/` is the C# tray and window helper, and `scripts/` builds and signs the exe.

### Test mode against your real client (read-only)

```bash
npm run events               # prints discovery, probes every endpoint, then live events
npm run events -- --dump     # also saves events to lcu-events-*.jsonl (ids, names, chat creds scrubbed)
npm run events -- --all      # also lists every other LCU event URI
npm run api-list -- lol-perks received-invitations   # endpoints + types from the client's own API list (GET /help)
npm run api-list -- --save   # also saves the whole list to lcu-help.json (gitignored)
```

`--events` only reads from the client (it sends GETs). It never queues, accepts or picks.

### Run the phone server

```bash
npm run build:web      # build the phone UI once (or: npm run watch:web while editing)
npm run dev
```

While `watch:web` is running, reloading the page on the phone picks up a fresh build. You don't need to restart the connector.

The connector prints a QR code and a pairing code. Your phone must be on the same Wi-Fi.
- **Scan the QR code** with your phone camera. The link carries a one-time ticket after `#` (`/#p=…`), which the phone trades for its own key. Or
- **open `http://<pc-ip>:47800`** on the phone and type the 8-character code. The code works once and lasts 5 minutes; press Enter in the console for a new one.

Each paired phone gets its own random key. The connector saves only a SHA-256 hash of it, in `%APPDATA%\Ward\phones.json`. Set `WARD_DATA_DIR` to use another folder (the smoke test does). Run from source, Ward is a console program; commands in the console: Enter (new QR code and code), `phones`, `forget <number>`, `forget all`, `quit`.

`Ward.exe` is a Windows app with no console. One process runs the phone server and the League connection. The tray icon and the Ward window are drawn by a small helper, `tray/WardTray.cs`, which the exe build compiles with the C# compiler that ships with Windows and packs into `Ward.exe`; Ward unpacks it into the data folder and talks to it over its stdin/stdout (`connector/src/tray.ts`). If the helper can't run, a Windows PowerShell script draws a plain tray icon instead. Starting `Ward.exe` again tells the running Ward to show its window, over a named pipe whose name and secret are in `%APPDATA%\Ward\instance.json` (`connector/src/instance.ts`). Run from source (`npm run dev`), Ward is one console program without a tray icon or window.

Options:
- `--no-update-check` doesn't look for updates (only `Ward.exe` updates itself; from source it never does).
- `--minimized` starts in the tray without opening the window, once a phone is paired (**Start with Windows** uses it).
- `--host <ip>` picks the network adapter.
- `--port <n>` changes the port (default 47800).
- `--league-dir <dir>` uses only the lockfile in that folder.

When run from source, the firewall prompt and rule are for `node.exe` instead. Allow it on Private networks only, as above.

### Configuration

Ward has no config file to edit; the options above and these environment variables are all there is.

| Variable | Used by | What it does |
| --- | --- | --- |
| `WARD_DATA_DIR` | connector | Folder for Ward's files instead of `%APPDATA%\Ward` (the smoke test points it at a temp folder). |
| `WARD_LIVE_GAME_PORT` | connector | Port of the game's Live Client Data API instead of 2999 (the dev tools point it at the mock). |
| `WARD_UPDATE_KEY` | `npm run sign:exe` | The release signing key (PEM text). Set only in the release workflow, as a repository secret. |
| `WARD_JUST_UPDATED` | connector | Set by Ward itself when it restarts after an update. Don't set it by hand. |

Files in the data folder (all written by Ward, readable only by your Windows user):
- `phones.json`: paired phones (SHA-256 hashes of their keys, never the keys) and the last address Ward listened on.
- `settings.json`: the auto-accept switch.
- `prepicks.json`: pre-picks, pre-bans and the auto-lock switches.
- `ward.log` and `ward.old.log`: the activity log, up to about 1 MB each.
- `instance.json`: the named pipe and secret a second `Ward.exe` uses to show the running Ward's window.
- `ward-tray-<hash>.exe` and `tray.ps1`: the tray helper and its PowerShell fallback, unpacked by `Ward.exe`.

### Build the exe

```bash
npm run build:exe      # -> dist/Ward.exe
```

This builds the phone UI and bundles the connector with esbuild. Then it embeds both into a copy of your `node.exe` as a Node single executable application (SEA). Before that, `resedit` replaces the copy's version info and icon, so Windows shows "Ward" instead of "Node.js JavaScript Runtime". It also drops Node's code signature, which the injection would break anyway. The build also compiles the tray and window helper (`tray/WardTray.cs`) with `csc.exe` from .NET Framework 4, which every Windows 10/11 has, and embeds it too. Last, it marks `Ward.exe` as a Windows app instead of a console program, so double-clicking it opens no console. Build on Windows with Node 24. The exe isn't signed.

### Release a version

Releases are built by GitHub Actions (`.github/workflows/release.yml`), so every user gets the update:

1. On a branch, bump `version` in `package.json` (and in `connector/package.json` and `web/package.json`), open a pull request and merge it once CI passes. `main` only takes changes through pull requests.
2. Tag the merged `main` and push only the tag: `git switch main && git pull`, `git tag v0.4.0`, then `git push origin v0.4.0`.
3. The workflow checks that the tag is on `main` and matches `package.json`, runs the tests and builds `Ward.exe`. Then its signing job waits for your approval on GitHub (the `release` environment), signs the exe and attaches `Ward.exe` and `ward-update.json` to a **draft** release.
4. On GitHub, write the notes and click **Publish**. Running copies of Ward see the update only once it's published.

The signature: `ward-update.json` holds the version, SHA-256 and size of `Ward.exe`, signed with an ed25519 key. The public half is `UPDATE_PUBLIC_KEY` in `connector/src/update.ts`. The private half is the secret `WARD_UPDATE_KEY` (the PEM text), and only the workflow's signing job uses it; no npm package runs in that job. Keep an offline copy: if it's lost, installed copies can't verify updates any more, and users have to download the next version by hand. To sign a local build: `npm run sign:exe -- --key <file.pem>`.

The logo is `branding/ward.svg`. `scripts/logo.mjs` draws the same artwork for the exe icon and the phone icons (`npm run icons -w web` rewrites the ones in `web/public`).

### Without the game: mock client

```bash
npm run mock-lcu
```

Then, in another terminal, run the `npm run dev -- --league-dir "<dir it prints>"` command it shows.

Keys in the mock window:
- `l` lobby
- `q` queue
- `r` ready check
- `c` champ select
- `n` finish the current turn
- `g` in game
- `0` client idle
- `s` / `o` / `t` a teammate asks you for a role swap / pick-order swap / champion trade
- `i` a friend invites you to their Ranked Flex lobby
- `w` a teammate writes in the lobby or champ select chat (in a solo lobby, a friend joins first); whatever you send gets a reply
- `f` freeze (stop answering, like a hung client); `f` again to unfreeze

`npm run mock-lcu -- --no-complete` simulates a client without `POST …/complete`, to test the lock-in fallback.

## Security model (short)

- **Every phone has its own random 32-byte key.** It gets the key when it pairs, with the QR code (works once) or a one-time pairing code, and sends it on every API call and in the first websocket frame. The PC keeps only a SHA-256 hash of each key, compares in constant time, and forgets a phone that hasn't connected for 30 days or that you remove. Without a key, a device on your network can only load the empty page and try to pair, and only a few such connections may wait at a time. After 10 failed attempts, that IP is locked out for 60 s.
- **LAN only.** The connector listens on one private LAN IPv4 address, never `0.0.0.0`, and rejects any client whose IP isn't private (10/8, 172.16/12, 192.168/16). The `Host` and `Origin` checks block DNS rebinding.
- **Not a proxy.** The phone can trigger only these actions: accept, decline, start queue, cancel queue, hover, lock, set spells, set skin, set a champion slot (Swiftplay, Quickplay), accept/decline/request/cancel a swap, choose a rune page, save or delete one of your rune pages, apply a recommended rune page, accept/decline an invitation and invite a friend. Inputs are validated against the client's own current lists (pickable or bannable champions, spells for this mode that you own, skins you've unlocked, bench champions you own, your rune pages, pending invitations, online friends). A rune page is checked against League's own rune tree (paths, rows and shards) before it's saved. The connector decides which champ-select action or swap is yours; the phone never sends an action or swap id. Rune pages, invitations and friends reach the phone as random per-launch handles, never as League ids, and every handle is checked against a fresh list from the client before anything is sent.
- **TLS verification is skipped for 127.0.0.1 only.** It's turned off on one HTTPS agent that only talks to the local League client. It's never turned off globally.
- **No secrets in the console.** Phone keys and the League client password are never printed. The QR code holds a one-time ticket, not a key.
- **Plain HTTP on your LAN.** That's fine on your own home Wi-Fi. Don't use it on public or shared Wi-Fi.
- **Signed updates.** `Ward.exe` installs an update only if its version, SHA-256 and size are signed by the release key built into it. A newer version number is required, so an old release can't be passed off as an update.

This uses the League client's unofficial local API, the same way Mimic, Blitz and Porofessor do.

## License

Ward is free for any **noncommercial** use: play with it, change it, share it, fork it. You can't sell it or use it to make money. The exact terms are the [PolyForm Noncommercial License 1.0.0](LICENSE.md). If you'd like to use it commercially, open an issue and ask.

## Credits

Ward's champion select logic is adapted from [Mimic](https://github.com/molenzwiebel/Mimic) by Thijs Molendijk (MIT License). See [NOTICE](NOTICE).

## Legal

Ward isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
