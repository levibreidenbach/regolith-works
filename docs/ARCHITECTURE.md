# Architecture

Regolith Works is a top-down 2D factory game on a red planet. Plain ES modules, no dependencies, no build step.
Runs from any static host (GitHub Pages, a claude.ai artifact) and must work on a phone (touch) and a desktop.
Scale target: 20,000 belts + 3,000 machines at 60 fps drawing and under 6 ms per simulation tick on a laptop.

## Files

    index.html, style.css     page shell and all styling
    src/data.js, src/geom.js  content tables and port geometry (the source of truth; read these first)
    src/main.js               boot, fixed-step loop, wiring
    src/sim/*.js              simulation. No DOM, no Date.now, deterministic. Runs in Node.
    src/render/*.js           WebGL2 drawing and the icon atlas
    src/ui/*.js               HUD, panels, tools, mouse + touch + keyboard input
    src/audio.js, src/save.js sound, persistence
    tests/*.test.js           node --test

## Rules of play

- No player character; the camera flies freely. Everything built is paid from Core stock (refund 100% on removal).
- **Belts** are one lane, 4 slots a tile. A belt accepts from behind and from both sides. It is a curve when its only
  feeder is one side. Machines never need inserters: a belt pointing into any side of a building inserts what the building accepts.
- **Outputs** leave through one port at the centre of the building's front (`outPort` in geom.js) into a belt, or directly into a
  building that accepts the item (drill -> smelter -> Core works with no belts).
- A machine accepts only ingredients of its recipe, up to max(2x recipe, enough for 2 s of work) each. Smelters have no fixed recipe unless the
  player sets one: they pick the unlocked recipe the arriving items complete (steel must be set by hand, since iron plate is also a product).
  If a machine's output buffer holds 2 crafts' worth it pauses (status 'full').
- **Fluids**: touching pipes/tanks/pipe-tunnel ends form a network holding one fluid, amounts pooled. Machines and pumps push fluid out through
  any pipe touching their FRONT side, and pull each input fluid from any network touching ANY side that holds that fluid. A machine
  never pushes into a line that last held one of its own inputs, even when that has run dry.
  Pipe tunnel ends connect to neighbouring pipes on the side opposite `rot`, and to their partner.
  A placement that would join two networks holding different fluids is refused (reason 'fluids').
- **Power**: pylons link automatically to pylons in link range; a building is on a network if any of its tiles is within `cover` tiles
  (square) of a pylon. Satisfaction = min(1, generated / wanted), all consumers on a network slow equally. Generators burn only what is
  needed. Idle machines draw 5%. Sunlight is used first, then fuel, then batteries. Batteries fill only from solar power that nobody
  wants, never from fuel, and lose nothing.
- The **Core** accepts everything, at any rate. Above the cap the excess is thrown away (belts never block).
- **Research** takes its cost from Core stock gradually (10 items/s of each kind, x(1+bonus.research)), queue up to 6.
- **Ghosts**: placements the Core cannot afford yet can be queued; they build themselves, oldest first, when stock allows.
- **Sharing what is short**: unloaders after the same item take turns, and machines on one fluid network get equal shares (generators
  come first). Unloaders leave in the Core what the oldest ghost costs, so a queued building is never starved by machines fed from the Core.
- **Launchers**: A links to B within range. A fills a batch, then throws it (flight time = distance/12 s). One capsule in flight per launcher.
  The receiver holds up to 2 batches and passes them out of its front.
- **Sandbox mode**: everything unlocked, building free.

## Game API (src/sim/game.js) — the contract between modules

    import { Game } from './sim/game.js'
    const game = new Game({ seed: 12345, mode: 'normal' | 'sandbox' })
    game.tick()                       // advance 1/30 s

### World state (read-only for render/ui)

    game.W, game.H                    // = WORLD
    game.terrain  Uint8Array(W*H)     // TERRAIN.*     index = y*W + x
    game.ore      Uint8Array(W*H)     // index into ORES
    game.grid     Int32Array(W*H)     // entity id on that tile, 0 = empty
    game.ents     Array<Entity|null>  // by id; ids start at 1 and are reused
    game.tickCount
    game.version                      // +1 whenever any entity is added, removed or changes rot/type/recipe/curve
    game.dirtyChunks  Set<int>        // chunk index cy*(W/32)+cx touched since the renderer last cleared it (32x32-tile chunks)

Entity (plain object, all fields always present so shapes stay monomorphic):

    { id, type,            // index into BUILDINGS
      x, y, size, rot,     // top-left tile, footprint, 0..3
      status,              // STATUS.*
      recipe,              // recipe index or -1
      auto,                // smelter choosing its own recipe
      filter,              // item id for sorter/unloader, else 0
      keep, off,           // unloader: least amount left in the store. drill/machine/pump: switched off by the player
      progress,            // 0..1 of current craft / drill cycle / fuel left / launcher flight
      active,              // 0..1 how hard it worked last tick (drives animation)
      inv,                 // Int32Array[itemId] or null: input side
      out,                 // Int32Array[itemId] or null: output side
      fluidIn,             // {fluidId: amount} or null (small internal buffers)
      net, pnet,           // fluid network id or 0, power network id or 0
      link,                // partner id: tunnel exit/entrance, launcher target, or 0
      bend,                // belts: 0 straight, 1 fed from its left side only, 2 fed from its right side only (relative to travel)
      isExit               // tunnels: true for the exit end
    }

    STATUS = { WORKING:0, IDLE:1 (no input), FULL:2, NO_POWER:3, NO_RECIPE:4, LOW_POWER:5, NO_FUEL:6, NO_ORE:7, NO_LINK:8, OFF:9 }   // exported from src/sim/game.js

Belt contents, typed arrays that grow (always read them through `game.` each frame), indexed by entity id. Used by belts and tunnel entrances/exits
(visible halves only; items under ground are not drawn), splitters, sorters, overflow gates:

    game.beltN    Uint8Array[id]        // number of items, 0..4
    game.beltItem Uint8Array[id*4+k]    // item id; k = 0 is the item nearest the exit
    game.beltPos  Float32Array[id*4+k]  // 0 = entering edge, 1 = leaving edge
    game.beltMove Float32Array[id*4+k]  // how far it moved in the last tick; draw at pos - (1-alpha)*move for smooth motion
    game.beltFrom Uint8Array[id*4+k]    // side it entered by: 0 behind, 1 left, 2 right. Side items on a non-curved belt
                                        // travel in from the side for pos < 0.5, then along the belt.

    game.stock  Float64Array[itemId]    // Core contents
    game.coreCap                        // number
    game.core                           // the Core entity
    game.capsules  Array<{from,to,item,n,t}>  // t 0..1 flight progress
    game.nets      Map<id,{fluid,amount,volume}>
    game.powerNets Map<id,{made,wanted,capacity,sat}>  // kW
    game.power     {made,wanted,capacity}  // totals
    game.ghosts    Map<tileIndex, {type,x,y,rot,cfg}>  // keyed by top-left tile

### Progress

    game.unlocked        Set<buildingId>;  game.recipesUnlocked Set<recipeIndex>
    game.techLevel       Uint16Array[techId]        // times researched
    game.research        {queue:[techId], paid:{itemId:n}}   // queue[0] is active
    game.techCost(id)    -> {itemId: n} for the next level;  game.techState(id) -> 'done'|'available'|'locked'|'queued'
    game.queueTech(id), game.unqueueTech(id)
    game.bonus           {mining,smelting,crafting,chem,coreCap,research,power}
    game.goal            index into GOALS (= GOALS.length when finished);  game.goalProgress() -> {have, need}
    game.launches, game.delivered Float64Array[itemId] (total received by Core)
    game.stats.rate(itemId, 'made'|'used'|'core', windowSec=60) -> per minute
    game.stats.series(itemId, 'made'|'used') -> last 60 samples, 10 s apart, per minute
    game.stats.powerSeries() -> [{made,wanted}] same spacing

### Changing the world — everything goes through ops, so undo, blueprints and ghosts are free

    game.canPlace(type, x, y, rot) -> { ok, reason, replaces:[ids] }
        // reason: 'blocked'|'terrain'|'ore'|'water'|'bounds'|'fluids'|'locked'|'cost'|null. Same-family placement is ok (upgrade, keeps contents+config).
        // Belts, junctions and tunnels (all size-1 logistics) may also replace each other.
    game.canPlace(type, x, y, rot, ignore)         // ignore: Set of ids being moved; their tiles count as free
    game.apply(ops, {ghosts:true}) -> { done, failed, queued, inverse }
        // ops: {op:'place', type, x, y, rot, cfg?}      cfg: {recipe?: recipeKey|null, filter?: itemId, linkDx?, linkDy?, keep?, off?}
        //      {op:'remove', x, y}                      any tile of the building; also cancels a ghost
        //      {op:'config', x, y, cfg}                 set recipe / filter / launcher link
        //      {op:'empty', x, y}                       send a conveyor's items to the Core (not undoable), or drain a pipe or tank and all it connects to
        //      {op:'pour', x, y, fluid, amount}         only as the inverse of draining
        //      {op:'rotate', x, y, rot}
        // inverse is an ops array that undoes what was done. With ghosts:true unaffordable placements become ghosts.
        // The Core cannot be removed.
        // Removing puts items inside back into Core stock.
    game.accepts(id, itemId) -> bool

    game.events  Array   // sim pushes, main drains every frame: {t:'built'|'removed'|'research'|'goal'|'launch'|'unlock'|'win', id?, x?, y?}

### Save

    game.serialize() -> plain JSON-safe object with v:1;  Game.load(obj) -> Game      // compact; belts must survive exactly
    src/save.js:  autosave(game), loadLatest(), exportCode(game) -> Promise<string>, importCode(string) -> Promise<Game>, clearSave(), slots

### World generation (src/sim/worldgen.js)

    generate(seed) -> { terrain, ore, core:{x,y} }   // Core 5x5 centred at (256,256); its 24-tile surroundings are clear ground

## Renderer API (src/render/renderer.js)

    const r = new Renderer(canvas, game)       // throws if WebGL2 is missing
    r.setGame(game)
    r.resize(cssW, cssH, dpr)
    r.draw(cam, alpha, view, timeSec)
        cam  = { x, y, zoom }                  // world tile at screen centre; zoom = CSS px per tile, 3..96
        view = { ghosts: [{type,x,y,rot,ok}],  // placement previews
                 hover: id|0, selected: Set<id>, box: {x0,y0,x1,y1}|null,
                 overlay: 'none'|'power'|'fluid'|'status',  // status = recipe icons and problem badges ("alt mode")
                 grid: bool }
    r.icon(kind, id, px) -> HTMLCanvasElement  // kind 'item'|'fluid'|'building'; cached; for UI use
    r.stats -> { sprites, drawCalls }

## UI API (src/ui/ui.js)

    const ui = new UI({ root, canvas, game, renderer, cam, actions })
    ui.view        // the view object passed to r.draw
    ui.setGame(game)
    ui.update(dt, timeSec)   // every frame: camera motion, refresh HUD (DOM text at most 5x a second)
    ui.onEvent(ev)           // game events -> toasts, tutorial
    actions = { setSpeed(0|1|2|4), getSpeed(), save(), exportCode(), importCode(str), newGame({seed,mode}), sound(name), setVolume(v), getVolume() }

## Audio (src/audio.js)

    audio.play(name)  // 'place','remove','click','error','research','goal','launch','rotate','open','close'
    audio.setVolume(0..1), audio.getVolume(), audio.unlock() (call from first pointerdown)
    audio.ambience(level)  // 0..1 soft factory hum

## Look

Flat, rounded, softly shaded shapes. Light from the top left; every building casts one short soft shadow to the lower right.
Ground: Martian clay #c4846a with slightly darker/lighter dunes. Lakes: teal brine #2f9fb0 with pale shores. Rock: #8f5546.
Belts: aubergine #3a3042 bed, lighter rails, moving chevrons. Machines: warm white #f3ece4 bodies with one accent colour per family.
UI: aubergine panels #2a2130, text #f6f1ee, action colour teal #37c9bd, warning #ff7a59. Font: "Outfit" (Google Fonts) with system fallback.
No emoji, no neon glow, no tracked capitals.

## Version 2 additions (contract)

Saves from version 1 must load unchanged. Only ever append to ITEMS, FLUIDS, RECIPES, BUILDINGS, TECHS and GOALS. New save fields need defaults.

**Booster** (BUILDINGS key `booster`, kind `booster`, size 3, `cover: 6`, `boost: 0.5`, power hungry, tier 4 tech `boosters`).
Every drill, pump and machine with a tile within `cover` tiles (square, like a pylon) works 50% faster and draws 70% more power per powered
booster in reach, up to 3 boosters. `ent.boost` on every entity: 0, 0.5, 1 or 1.5.

**Orders.** From the time circuits are researched, the Core has up to 3 open orders for parts the player can already make.
Deliveries to the Core count towards every open order for that item (and still go into stock).
Finishing one gives a small permanent bonus and a new, bigger order appears.

    game.orders      Array<{ item, n, have, stat, amount }>   // stat is a key of game.bonus, amount e.g. 0.02
    game.ordersDone  number
    game.skipOrder(i) -> bool        // swap an order for another; allowed once per 2 minutes of game time
    game.skipReady   -> seconds until skipping is possible (0 = now)

**Missions.** Launches after the first can carry a payload: extra RECIPES with cat `launch` and
`mission: { name, desc, bonus: {stat: amount}, final?: true }`. Each mission can be completed once (its recipe is then refused with reason 'done').
They lead to a colony ship, the real ending. The plain `launch` recipe stays repeatable.

    game.missions    Set<recipeKey>  // completed

New events: `{t:'order', item, stat, amount}`, `{t:'mission', key, x, y}`, `{t:'finale'}`.
`launch` and `mission` events carry the silo's id, x, y so the renderer can play the launch.

**Renderer.** `r.onEvent(ev)` receives every game event (built, removed, launch, mission, ...) for one-shot effects.
`r.settings = { particles: bool, shadows: bool, motion: bool }`.

**Audio.** `audio.music(on)`, `audio.setMusicVolume(v)`, `audio.getMusicVolume()`, `audio.scene({ zoom, activity, power, tier })` called about twice a second.
actions gains `setMusicVolume`, `getMusicVolume`.

**Airfields** are launchers with `flies` (tiles a second) instead of `range`: any distance, mixed cargo, one aircraft each.
`ent.progress` is the share of the round trip done (out in the first half, home in the second, 1 = parked). See src/render/aircraft.js.

**Tanker airfields** also have `liquid`: they hold `fluidIn` (loaded) and `fluidOut` (landed), as {fluid id: units}, instead of items. Capsules
of theirs have `fluid` and item 0. One that others land on loads only from its other three sides, so it cannot reload what it gives out.

## Version 3 additions (contract)

**Weather.** Dust storms cross the planet now and then once solar is researched, announced a minute ahead. Solar output falls while one passes.

    game.weather  { storm: 0..1 (strength now), phase: 'clear'|'warning'|'storm', left: seconds in this phase, dir: radians }
    events: {t:'storm', phase}
    // src/sim/weather.js. 20 to 35 min from one storm to the next (sandbox 45 to 75), the last 60 s of it the warning. Storms last 90 to
    // 150 s, 14 s of it rising and 20 s falling. left = Infinity until solar is researched. Solar gives 1 - 0.75 * storm of its output.
    game.sky.force(sec)   // for tests: jump to `sec` seconds into the next storm (negative: before it)

**Batteries** (BUILDINGS key `battery_bank`, kind `battery`, size 2, `store` kJ, `rate` kW) charge from spare power and cover shortfalls.

    powerNets values and game.power gain { stored, storage }   // kJ
    // and { flow, sun }: kW into (+) or out of (-) the batteries, and the solar part of `capacity`. `made` is what consumers get, batteries
    // included; `capacity` is what the generators could give now, without batteries. A bank's ent.progress is its charge 0..1, ent.active how
    // hard it works, status WORKING (moving energy), IDLE (full, empty or not needed) or NO_POWER (no pylon). Its energy is lost on removal.

**Relics.** Wrecks of earlier expeditions lie across the map, placed from the seed (never stored in terrain, so old saves get them too).

    game.relics  Array<{ id, kind, x, y, found: bool, taken: bool }>   // a relic is found when the player builds within 14 tiles or taps it
    game.salvage(id) -> { reward: {itemKey: n}, stat?, amount?, note } | null
    events: {t:'relic', id, x, y}                // when found
    game.findRelic(id) -> bool                   // the tap. x, y is the middle tile; the wreck covers about 2 tiles each way
    game.relicInfo(id) -> { name, desc, reward, stat?, amount?, note }   // any time, also after salvage
    // src/sim/relics.js exports RELIC_KINDS {kind: {name, desc}}, EPILOGUE (a line for the ending once the 'sign' is taken) and SIGHT.
    // 18 relics, listed from the Core outwards: the notes tell one story in order of id. Salvaging an unfound relic finds it first.
    // r.icon('relic', kind, px) draws one; '<kind>:taken' is the emptied wreck. RELIC_COLOR in src/render/relic-art.js is for maps.

**Interface for all this.** `src/ui/storm.js` is the countdown in the top strip, `relics.js` the wreck panel, map marks and journal, `milestones.js` the
milestones (dates kept in localStorage under `regolith.milestones`, over all normal games). `ports.js` labels the inputs and outputs of built-in
blueprints until items arrive. `guide.js` returns `{ sel, spot, advice }`; a spot with a `site` {type, x, y, rot} shows a footprint that the building
in hand snaps to. `stats.powerSeries()` samples also carry `charge` 0..1.

**Weather and relics in the renderer** (src/render/weather.js, relic-art.js). `renderer.sky` eases game.weather into one full-screen pass over the
factory and under the overlays: a front that crosses the view on the wind, streaming sheets, thicker edges, then lights drawn on top. `sky.wind`
moves smoke and clouds. Found, unopened relics show as an amber diamond below zoom 15; unfound ones only blink.
    Relics never block building.
