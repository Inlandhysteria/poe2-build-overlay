# PoE2 Build Overlay

An overlay for Path of Exile 2 that follows a build level by level: gems and supports for your current phase, gear priorities, a rotation/weapon-set guide, and which attribute to pick on Str/Dex/Int nodes.

## Install (Windows)
1. Download `PoE2-Build-Overlay-win32-x64.zip` from [Releases](https://github.com/Inlandhysteria/poe2-build-overlay/releases/latest), unzip it anywhere and start `PoE2 Build Overlay.exe` (SmartScreen: "More info" → "Run anyway", the exe isn't signed).
2. Run the game in **Windowed Fullscreen** (borderless). The overlay stays on top.
3. `Client.txt` is found by itself: from the running game, every Steam library, or standalone/Epic installs on any drive (start the game and it connects within ~20 s). Otherwise ⚙ → Browse → `...\steamapps\common\Path of Exile 2\logs\Client.txt`.

## Updates
The overlay checks this repository's releases at start, every 30 minutes and when you show the overlay again. When a new version is out, a green ⬆ button and a banner appear: **Install & restart** downloads only the overlay's code (a few hundred KB), checks its SHA-256 and restarts. Settings → Updates shows the installed version and has **Check for updates**.

- Code updates are stored in `%APPDATA%\PoE2 Build Overlay\updates`. If an update fails to start three times, the overlay goes back to the version bundled with the program.
- When a release needs a newer Electron runtime, the overlay asks you to download the full zip from the releases page instead. Unzip it over the old folder; settings and imported builds are kept.

## Web version
https://inlandhysteria.github.io/poe2-build-overlay/ runs the same tool in the browser, with nothing to install. It is not an overlay (use a second monitor, a phone or alt-tab) and has no click-through or shortcuts.

- **Level**: in Chrome or Edge, ⚙ → Browse → pick `Client.txt` and keep the tab open; the browser asks again for the file after you close it. Other browsers: set the level by hand.
- **Import**: drag the "PoE2 build → overlay" button from the Builds panel to your bookmarks bar once. On a Mobalytics build page click that bookmark, then paste what it copied into the Builds panel.
- Settings and builds are stored in that browser only.

## Development
- `npm install`, `npm start`, `npm test`. `node scripts/build-web.js` builds the web version into `dist-web/` (published by the Web version workflow).
- `scripts/gen.py` regenerates `data/gamedata.json` from repoe-fork/poe2 and PathOfBuilding-PoE2.
- Releasing: bump `version` in `package.json`, write `RELEASE_NOTES.md` and push to `main`. When that version has no release yet, the Release workflow builds `update.json`, `app-X.Y.Z.asar` and the full Windows zip.

## Using it
- **Level** comes from the game log at every level up (no memory reading, same approach as Awakened PoE Trade).
- **Attributes**: on first start enter your Str/Dex/Int (character sheet, C). Press **+5** after each attribute node; fix the numbers when gear with attributes changes.
- **Needed now / in 5 levels**: the highest of support gem capacity (5 points per coloured support, summed over all skills), the main skills at their highest usable gem level, and the best base of your main weapon and body armour type you can wear. Master at Arms players: set the martial weapon requirement reduction in ⚙ once Manifold Master (20%) / Vaal Artefacts (30%) are allocated.
- **Tabs**: Gems, Gear, Guide (weapon sets, stances, rotation), Notes, Attributes table. Links open in your browser.
- **Builds**: pick the build in use with **Use**. Each build remembers its own character (⚙ → Character to follow) and attributes, and the overlay switches build by itself when one of those characters levels up. Import any Mobalytics PoE 2 build page. A window with the page opens and closes by itself; check the phases' starting levels, weapon and armour type, then save. If an import fails, the overlay writes `import-debug.txt` you can send for a fix.

## Import from Path of Building

An **alternative** to Mobalytics, not needed for Mobalytics builds: use it for builds shared as Path of Building codes or links. Builds panel → **Or: import from Path of Building**: paste a PoB code or a link from pobb.in, poe.ninja, pob.codes or maxroll. Each passive tree of the PoB file becomes a phase; the Notes tab then shows its keystones, ascendancy and notables, with **NEW** on the ones taken in that phase.

### How to use Path of Building

1. Download [Path of Building Community for PoE 2](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases/latest) (Windows installer) and open it.
2. To use a guide's build: **Import/Export Build** → paste the guide's PoB link or code under "Import from website / code" → **Import**.
3. To share your own: **Import/Export Build** → **Generate**, then **Copy** (code) or **Share** (pobb.in link).
4. In the overlay: Builds → Import from Path of Building → paste → **Import** → check the phases → **Save and use this build**.
5. Tip: keep one passive tree per stage of the build (menu at the bottom of PoB's Tree tab), named with the level it starts at ("Level 1-30", "Level 30+", "Endgame"). Name the skill sets the same way to pair them.

## Phase changes

A few levels before the build changes phase (see Look-ahead in Settings, minimum 3), the Gems tab shows what will change: skills to add or remove and supports to swap or upgrade. When the new phase starts, the list becomes a checklist; ticks are saved with the build.

## Zone warning and session stats

From Client.txt the overlay knows the level of the zone you enter. If it is outside the range where the game gives full experience (3 + your level / 16 levels), a line warns you. The Notes tab shows this session: time, levels gained, levels per hour, deaths and time per act.

## Hide when the game is not in front

Settings → **Hide the overlay when the game is not in front** (desktop, Windows, off by default). The overlay hides when another window is in front and comes back with the game. A hidden PowerShell loop asks Windows which window is in front; nothing else is read.

## Sharing builds

Builds panel → **Share** saves a `.poe2build.json` file with the whole build, AI guide included. Your friend opens it with **Import a build file** (desktop or web).

## Gear by stat priority
Build guides name rare items only as examples: what matters is the stats. The **Gear** tab shows one row per slot with its stat priorities, most important first (for example `Weapon: Phys damage › +Melee skills › Attack speed › Lightning/Cold damage`), the base to look for, and the unique item when the guide names one for that slot. Where the guide changes priorities for the endgame, the current phase decides which list you see. For imported builds the lists are read only from clear "A > B > C" lines in the guide's equipment section; otherwise the guide's own text is shown.

**Body armour type.** It decides which attributes your armour asks for, so the overlay asks you which one you use (Armour, Armour/ES, …) and marks the ones the guide suggests. You can change it any time in Settings; it is saved per build.

## Item check

In the game hover an item and press **Ctrl+C**. The desktop overlay notices the copied item and opens the **Item** tab; on the web version paste it (Ctrl+V). It shows:

- whether you can wear it now (level and attributes, after taking off what you wear in that slot; the Master at Arms weapon reduction is applied);
- which stats the build asks for are on the item, and which are missing (from the build's gear notes);
- a comparison with what you wear: copy your equipped item the same way and press **I wear this**. Worn items are saved per build; for rings the weaker one is compared.

The overlay only reads the clipboard. It never presses keys or reads the game's memory. You can turn it off in Settings.

## In-depth guides with your own AI
Imported builds get a guide computed from the page and the game data (weapon sets, Spirit, support capacity, phase changes, sources). For a deeper guide that cross-checks web sources, open **Guide → Copy AI prompt**, paste it into any AI chat you use (ChatGPT, Claude, Gemini… with web search on), then paste the answer back and press **Save guide**. It is stored with the build; nothing is sent anywhere by the tool and no API key is needed.

## Shortcuts
- `Ctrl+Shift+O` show/hide (or the tray icon next to the clock; ✕ quits, – hides)
- `Ctrl+Shift+L` click-through (clicks go to the game; the title bar stays clickable)
- `Ctrl+Shift+K` compact mode (title bar only, with the next attribute)

## Limits
- Mobalytics' passive tree is an interactive image: follow it on the build page (link in Notes).
- The overlay starts empty: import the build you play. Imported builds only contain what the page shows; when you import the Cyclone Duelist page (Ronarray), hand-written gear priorities and weapon sets are added to it.
