# Regolith Works

A 2D factory game that runs in the browser. You start on a red planet with a Core, a few drills and some iron, and work up through belts, power, oil and titanium until you can launch a rocket. After that you build it all again, bigger.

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

| Input | What it does |
| --- | --- |
| WASD or arrow keys | Move the camera |
| Mouse wheel | Zoom |
| R | Rotate |
| Q | Pick the building under the pointer |
| E, or Shift and drag | Select an area. Then drag or arrows to move, R rotate, F flip, U upgrade, C clear items, Delete to remove |
| X | Remove |
| Ctrl+Z / Ctrl+Y | Undo / redo |
| Ctrl+C / Ctrl+X / Ctrl+V | Copy / cut / paste a blueprint |
| T | Research |
| P | Production |
| Alt or Tab | Overlay |
| Space | Pause |
| One finger | Move the camera, or draw when a tool is active |
| Two fingers | Zoom |

## How the code is organised

- `src/data.js`: every item, recipe, building, technology and goal
- `src/sim/`: the simulation. It never touches the page, so it also runs in Node
- `src/render/`: WebGL2 drawing and icons
- `src/ui/`: panels, tools and input
- `src/save.js`, `src/audio.js`: saves and synthesized sound
- `docs/ARCHITECTURE.md`: the rules of play and the interfaces between these parts

The simulation always advances in steps of 1/30 s. Drawing happens at the screen's own rate and interpolates between steps.

## Large factories

The design target is 20,000 belts and 3,000 machines at 60 fps, with a simulation step under 6 ms on a laptop. Three choices are aimed at that:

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

## License

MIT, see [LICENSE](LICENSE).
