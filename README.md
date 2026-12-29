# Regolith Works

A 2D factory game that runs in the browser. You start on a red planet with a Core, a few drills and some iron, and work up through belts, power, oil and titanium until you can launch a rocket. After that come payload missions, and a colony ship that takes a much larger factory. Getting there takes hours.

Along the way there are trade orders from orbit, dust storms that cut solar power (batteries carry you through), wrecks to salvage out on the map, and cargo aircraft for moving goods between distant bases.

I'm Levi, a chemical engineering student, and I made this because I like factory games. It was built with Claude.

![A factory in Regolith Works](docs/screenshot.png)

## Play it

The game is not online until GitHub Pages is switched on for this repository. On a free GitHub account the repository has to be public first.

1. Go to Settings > Pages and set Source to "GitHub Actions".
2. Run the "Deploy to GitHub Pages" workflow from the Actions tab.
3. The game is then at `https://<your-username>.github.io/<repository-name>/`.

To run it on your own computer you need Node 22 or newer. There is nothing to install and no build step.

```
npm start
```

Then open http://localhost:8080. `npm start -- --lan` also lets a phone on the same network connect. Opening `index.html` as a file does not work, because browsers block JavaScript modules there.

The game autosaves in the browser. To move a factory to another device, export it as a code and import the code there.

## Controls

The full list is in the game's menu under Controls.

| Input | What it does |
| --- | --- |
| WASD, or drag the map | Move the camera |
| Mouse wheel | Zoom |
| H / M | Go to the Core / open the map |
| 1 to 9 | Choose a building. Shift+1 to 5 changes the tab |
| R | Rotate, or swap the bend while dragging a belt |
| Q | Pick up the building under the pointer |
| E, or Shift and drag | Select an area. Then drag or arrows to move, R rotate, F flip, U upgrade, C clear items, Del to remove |
| O | Switch a machine, or a whole selection, off and on |
| X or Del | Remove |
| C / V | Copy a building's settings / paste them onto others |
| Ctrl+Z / Ctrl+Y | Undo / redo |
| Ctrl+C / Ctrl+X / Ctrl+V | Copy / cut / paste a blueprint |
| / or Ctrl+F | Search buildings, items and research |
| T / P / L | Research / statistics / planner |
| I / B | Item guide / blueprints |
| Alt | Labels over buildings |
| Space | Pause |
| One finger | Move the map, or draw when a building is chosen |
| Two fingers | Zoom and move |

## How the code is organised

- `src/data.js`: every item, recipe, building, technology and goal
- `src/sim/`: the simulation. It never touches the page, so it also runs in Node
- `src/render/`: WebGL2 drawing and icons
- `src/ui/`: panels, tools and input
- `src/save.js`: saves, in the browser or as text codes
- `src/audio.js`, `src/music.js`: all sound. Nothing is recorded: effects are synthesized, and the music is composed while you play
- `docs/ARCHITECTURE.md`: the rules of play and the interfaces between these parts

The simulation always advances in steps of 1/30 s. Drawing happens at the screen's own rate and interpolates between steps.

## Large factories

In Node on the machine it was developed on, one simulation step takes about 0.8 ms with 33,000 belts and 3,000 machines, and 3.3 ms with 108,000 moving belts carrying 434,000 items. A step has to fit in 33 ms, so there is room to spare. `node tests/bench-sim.js` measures it on yours. Three choices do most of the work:

- Items on belts are not objects. Their type and position sit in flat typed arrays indexed by building id.
- The map is split into 32x32-tile chunks. Changing a building marks its chunk, so the renderer knows which parts need rebuilding.
- Drawing goes through WebGL2 instead of the 2D canvas API.

## Adding content

Everything is in `src/data.js`:

- **Item:** add a line to the end of `ITEMS` with a key, name, color and icon shape.
- **Recipe:** add a line to `RECIPES`. `in` and `out` are items, `fin` and `fout` are fluids, and `cat` says which kind of machine makes it.
- **Building:** add a line to the end of `BUILDINGS`. `kind` picks its behaviour, so a faster version of an existing machine needs no new code.
- Then unlock the recipe or building from an entry in `TECHS`.

Saves store positions in these tables, so add to the end and never reorder. `npm test` checks that new content can be reached and paid for.

## Tests

```
npm test
```

Besides the usual unit tests there is one that throws thousands of random edits at a running factory (`tests/fuzz.test.js`), one that opens saves from version 1 (`tests/old-saves.test.js`), and a bot that plays the whole game from an empty map through the same calls the interface uses (`node tests/balance-bot.js`).

## License

MIT, see [LICENSE](LICENSE).
