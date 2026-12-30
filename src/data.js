// All game content lives here: items, fluids, recipes, buildings, tech and goals.
// Numbers are per second and per tile unless a comment says otherwise.
// Order of ITEMS / FLUIDS / BUILDINGS is part of the save format: only ever append.

export const TPS = 30;            // simulation ticks per second
export const WORLD = 512;         // world is WORLD x WORLD tiles
export const BELT_SLOTS = 4;      // items per belt tile, minimum spacing 1/4 tile

// shape: how the icon is drawn (see render/atlas.js)
export const ITEMS = [
  null, // id 0 = nothing
  { key: 'iron_ore',       name: 'Iron ore',        color: '#7f9bb8', shape: 'ore' },
  { key: 'copper_ore',     name: 'Copper ore',      color: '#e0733d', shape: 'ore' },
  { key: 'coal',           name: 'Coal',            color: '#38333f', shape: 'ore' },
  { key: 'stone',          name: 'Stone',           color: '#b7aa9c', shape: 'ore' },
  { key: 'quartz',         name: 'Quartz',          color: '#f1d9ee', shape: 'crystal' },
  { key: 'titanium_ore',   name: 'Titanium ore',    color: '#8d7fd6', shape: 'crystal' },
  { key: 'iron_plate',     name: 'Iron plate',      color: '#c3d3e2', shape: 'plate' },
  { key: 'copper_plate',   name: 'Copper plate',    color: '#f0935a', shape: 'plate' },
  { key: 'brick',          name: 'Brick',           color: '#c9533f', shape: 'brick' },
  { key: 'steel',          name: 'Steel',           color: '#6f7f95', shape: 'beam' },
  { key: 'glass',          name: 'Glass',           color: '#a9e8ee', shape: 'plate' },
  { key: 'titanium_plate', name: 'Titanium plate',  color: '#b3a8f0', shape: 'plate' },
  { key: 'gear',           name: 'Gear',            color: '#a4b4c6', shape: 'gear' },
  { key: 'wire',           name: 'Copper wire',     color: '#f3a56c', shape: 'coil' },
  { key: 'circuit',        name: 'Circuit',         color: '#3fae72', shape: 'chip' },
  { key: 'concrete',       name: 'Concrete',        color: '#d8d4cd', shape: 'block' },
  { key: 'motor',          name: 'Motor',           color: '#e8b43c', shape: 'motor' },
  { key: 'fuel',           name: 'Solid fuel',      color: '#5b4a3c', shape: 'block' },
  { key: 'sulfur',         name: 'Sulfur',          color: '#f4e04d', shape: 'crystal' },
  { key: 'plastic',        name: 'Plastic',         color: '#fafafa', shape: 'beam' },
  { key: 'battery',        name: 'Battery',         color: '#58c46b', shape: 'canister' },
  { key: 'processor',      name: 'Processor',       color: '#3d7be0', shape: 'chip' },
  { key: 'fiber',          name: 'Carbon fiber',    color: '#4b4656', shape: 'weave' },
  { key: 'hull_panel',     name: 'Hull panel',      color: '#d9d3ff', shape: 'panel' },
  { key: 'control_unit',   name: 'Control unit',    color: '#e25c9a', shape: 'chip' },
  { key: 'rocket_fuel',    name: 'Rocket fuel',     color: '#ff6a3d', shape: 'canister' },
  { key: 'rocket_part',    name: 'Rocket part',     color: '#ffffff', shape: 'rocket' },
  { key: 'kit_basic',      name: 'Basic kit',       color: '#e84855', shape: 'vial' },
  { key: 'kit_logistic',   name: 'Logistics kit',   color: '#35b86b', shape: 'vial' },
  { key: 'kit_chemical',   name: 'Chemical kit',    color: '#2fa8d8', shape: 'vial' },
  { key: 'kit_advanced',   name: 'Advanced kit',    color: '#9a5be0', shape: 'vial' },
  { key: 'orbital_data',   name: 'Orbital data',    color: '#ffd24a', shape: 'vial' },
  { key: 'uranium_ore',    name: 'Uranium ore',     color: '#7fc241', shape: 'crystal' },
  { key: 'fuel_rod',       name: 'Fuel rod',        color: '#a4e84f', shape: 'canister' },
  { key: 'fertilizer',     name: 'Fertilizer',      color: '#b08d57', shape: 'block' },
  { key: 'crops',          name: 'Crops',           color: '#7cc94a', shape: 'leaf' },
  { key: 'herbs',          name: 'Herbs',           color: '#3fb39a', shape: 'leaf' },
  { key: 'ration',         name: 'Ration pack',     color: '#f0b45c', shape: 'pack' },
  { key: 'medicine',       name: 'Medicine',        color: '#ff7f97', shape: 'pack' },
  { key: 'kit_settler',    name: 'Settler kit',     color: '#ff9f45', shape: 'vial' },
];
export const FLUIDS = [
  null,
  { key: 'water',     name: 'Brine',         color: '#2f9fb0' },
  { key: 'crude',     name: 'Crude oil',     color: '#2b2330' },
  { key: 'naphtha',   name: 'Naphtha',       color: '#d99a2b' },
  { key: 'acid',      name: 'Sulfuric acid', color: '#c6e03a' },
  { key: 'deuterium', name: 'Deuterium',     color: '#e879c6' },
  { key: 'fresh',     name: 'Fresh water',   color: '#79d3ff' },
];
export const I = {}; ITEMS.forEach((d, i) => { if (d) { d.id = i; I[d.key] = i; } });
export const F = {}; FLUIDS.forEach((d, i) => { if (d) { d.id = i; F[d.key] = i; } });

// world.ore[] values. Fluid wells are "ore" too: only the oil well can sit on them.
export const ORES = [null,
  { item: 'iron_ore',     color: '#6f8fb3' },
  { item: 'copper_ore',   color: '#d9652f' },
  { item: 'coal',         color: '#3a3340' },
  { item: 'stone',        color: '#a99a8b' },
  { item: 'quartz',       color: '#ecc9e8' },
  { item: 'titanium_ore', color: '#7c6ccf' },
  { fluid: 'crude',       color: '#241c29' },
  { item: 'uranium_ore',  color: '#79b83f' },                   // placed last, on open ground, so older maps keep their shape
];
export const TERRAIN = { GROUND: 0, WATER: 1, ROCK: 2 }; // ROCK blocks building

// in/out: {itemKey: n}; fin/fout: {fluidKey: units}. At most one fluid out per recipe.
export const RECIPES = [
  { key: 'iron_plate',     cat: 'smelt',    time: 1.6, in: { iron_ore: 1 },                 out: { iron_plate: 1 } },
  { key: 'copper_plate',   cat: 'smelt',    time: 1.6, in: { copper_ore: 1 },               out: { copper_plate: 1 } },
  { key: 'brick',          cat: 'smelt',    time: 1.6, in: { stone: 2 },                    out: { brick: 1 } },
  { key: 'steel',          cat: 'smelt',    time: 4,   in: { iron_plate: 3, coal: 1 },      out: { steel: 1 } },
  { key: 'glass',          cat: 'smelt',    time: 2,   in: { quartz: 2 },                   out: { glass: 1 } },
  { key: 'titanium_plate', cat: 'smelt',    time: 3,   in: { titanium_ore: 2 },             out: { titanium_plate: 1 } },
  { key: 'gear',           cat: 'assemble', time: 0.8, in: { iron_plate: 2 },               out: { gear: 1 } },
  { key: 'wire',           cat: 'assemble', time: 0.8, in: { copper_plate: 1 },             out: { wire: 2 } },
  { key: 'circuit',        cat: 'assemble', time: 1.2, in: { iron_plate: 1, wire: 3 },      out: { circuit: 1 } },
  { key: 'motor',          cat: 'assemble', time: 4,   in: { gear: 2, wire: 4, steel: 1 },  out: { motor: 1 } },
  { key: 'kit_basic',      cat: 'assemble', time: 3,   in: { gear: 1, copper_plate: 1 },    out: { kit_basic: 1 } },
  { key: 'kit_logistic',   cat: 'assemble', time: 4,   in: { circuit: 2, brick: 1 },        out: { kit_logistic: 1 } },
  { key: 'kit_chemical',   cat: 'assemble', time: 8,   in: { motor: 1, plastic: 2, sulfur: 1 }, out: { kit_chemical: 2 } },
  { key: 'kit_advanced',   cat: 'assemble', time: 10,  in: { processor: 1, battery: 1, titanium_plate: 2 }, out: { kit_advanced: 2 } },
  { key: 'control_unit',   cat: 'assemble', time: 6,   in: { processor: 1, glass: 2, battery: 1 }, out: { control_unit: 1 } },
  { key: 'hull_panel',     cat: 'assemble', time: 4,   in: { titanium_plate: 2, fiber: 1 }, out: { hull_panel: 1 } },
  { key: 'rocket_part',    cat: 'assemble', time: 8,   in: { hull_panel: 2, control_unit: 1, rocket_fuel: 2 }, out: { rocket_part: 1 } },
  { key: 'naphtha',        cat: 'refine',   time: 2,   fin: { crude: 40 },                  fout: { naphtha: 30 } },
  { key: 'fuel',           cat: 'refine',   time: 2,   fin: { crude: 30 },                  out: { fuel: 1 } },
  { key: 'sulfur',         cat: 'refine',   time: 2,   fin: { naphtha: 15, water: 15 },     out: { sulfur: 1 } },
  { key: 'deuterium',      cat: 'refine',   time: 4,   fin: { water: 200 },                 fout: { deuterium: 5 } },
  { key: 'concrete',       cat: 'chem',     time: 4,   in: { brick: 3 }, fin: { water: 20 }, out: { concrete: 4 } },
  { key: 'plastic',        cat: 'chem',     time: 1.2, in: { coal: 1 }, fin: { naphtha: 20 }, out: { plastic: 2 } },
  { key: 'acid',           cat: 'chem',     time: 2,   in: { sulfur: 2 }, fin: { water: 40 }, fout: { acid: 40 } },
  { key: 'battery',        cat: 'chem',     time: 4,   in: { iron_plate: 1, copper_plate: 1 }, fin: { acid: 20 }, out: { battery: 1 } },
  { key: 'processor',      cat: 'chem',     time: 5,   in: { circuit: 2, plastic: 2 }, fin: { acid: 5 }, out: { processor: 1 } },
  { key: 'fiber',          cat: 'chem',     time: 3,   in: { coal: 4 }, fin: { naphtha: 20 }, out: { fiber: 1 } },
  { key: 'rocket_fuel',    cat: 'chem',     time: 5,   in: { fuel: 2 }, fin: { naphtha: 40 }, out: { rocket_fuel: 1 } },
  { key: 'launch',         cat: 'launch',   time: 30,  in: { rocket_part: 50 },             out: { orbital_data: 500 } }, // output goes straight to the Core
  // Missions fly once each. bonus: {stat: +amount}, permanent. final: the end of the story.
  { key: 'mission_satellite', cat: 'launch', time: 30, in: { rocket_part: 50, control_unit: 10, battery: 50, glass: 100 }, out: { orbital_data: 1000 },
    mission: { name: 'Survey satellite', desc: 'Maps the ore from above. Drills work 25% faster.', bonus: { mining: 0.25 } } },
  { key: 'mission_station', cat: 'launch', time: 30, in: { rocket_part: 100, hull_panel: 100, processor: 200, kit_advanced: 200 }, out: { orbital_data: 2000 },
    mission: { name: 'Orbital laboratory', desc: 'Research is paid in 50% faster, and chemistry and refining run 25% faster.', bonus: { research: 0.5, chem: 0.25 } } },
  { key: 'mission_mirror', cat: 'launch', time: 30, in: { rocket_part: 150, glass: 2000, titanium_plate: 1000, motor: 300 }, out: { orbital_data: 3000 },
    mission: { name: 'Sunlight mirror', desc: 'More light and heat from orbit. Generators give 50% more and smelting is 25% faster.', bonus: { power: 0.5, smelting: 0.25 } } },
  { key: 'mission_colony', cat: 'launch', time: 60, in: { rocket_part: 400, hull_panel: 800, control_unit: 200, rocket_fuel: 400, concrete: 5000 }, fin: { deuterium: 3000 }, out: { orbital_data: 10000 },
    mission: { name: 'Colony ship', desc: 'A home for the first thousand settlers. Everything is assembled 50% faster.', bonus: { crafting: 0.5 }, final: true } },
  { key: 'fuel_rod',       cat: 'chem',     time: 10,  in: { uranium_ore: 6, steel: 1 }, fin: { acid: 20 }, out: { fuel_rod: 1 } },
  { key: 'fresh',          cat: 'refine',   time: 2,   fin: { water: 60 },                  fout: { fresh: 40 } },
  { key: 'fertilizer',     cat: 'chem',     time: 3,   in: { stone: 2 }, fin: { acid: 10 }, out: { fertilizer: 2 } }, // rock and sulfuric acid: superphosphate
  { key: 'crops',          cat: 'grow',     time: 20,  in: { fertilizer: 1 }, fin: { fresh: 60 }, out: { crops: 10 } },
  { key: 'herbs',          cat: 'grow',     time: 30,  in: { fertilizer: 2 }, fin: { fresh: 60 }, out: { herbs: 6 } },
  { key: 'ration',         cat: 'assemble', time: 4,   in: { crops: 3, plastic: 1 },        out: { ration: 2 } },
  { key: 'medicine',       cat: 'chem',     time: 6,   in: { herbs: 2, glass: 1 }, fin: { fresh: 10 }, out: { medicine: 1 } },
  { key: 'kit_settler',    cat: 'settle',   time: 20,  in: { ration: 4, medicine: 1, battery: 1 }, fin: { fresh: 40 }, out: { kit_settler: 4 } },
  { key: 'mission_garden', cat: 'launch',   time: 30,  in: { rocket_part: 300, glass: 3000, crops: 3000, herbs: 1000 }, out: { orbital_data: 8000 },
    mission: { name: 'Orbital garden', desc: 'Fresh food above the clouds. Greenhouses and habitats work twice as fast.', bonus: { life: 1 } } },
  { key: 'mission_ark',    cat: 'launch',   time: 60,  in: { rocket_part: 800, fuel_rod: 500, control_unit: 500, kit_settler: 3000 }, fin: { deuterium: 6000 }, out: { orbital_data: 20000 },
    mission: { name: 'Starship', desc: 'The settlers\' own ship, bound for the next world. Every drill, furnace and assembler works 50% faster.', bonus: { mining: 0.5, smelting: 0.5, crafting: 0.5 } } },
];
export const R = {}; RECIPES.forEach((r, i) => { r.id = i; r.in ||= {}; r.out ||= {}; r.fin ||= {}; r.fout ||= {}; R[r.key] = i; });

// size: square footprint. power: kW used. gen: kW made. cost: paid from Core stock, fully refunded.
// family: buildings of one family can be placed over each other (upgrade in place, keeps config).
// kind decides sim behaviour. menu groups the build bar.
export const BUILDINGS = [
  { key: 'core',        name: 'Core',             kind: 'core',     size: 5, cost: {}, hidden: true, desc: 'Takes any item. Everything you build and research is paid from here.' },
  { key: 'belt1',       name: 'Belt',             kind: 'belt',     size: 1, speed: 2,   family: 'belt', menu: 'logistics', cost: { iron_plate: 1 }, desc: 'Moves 8 items a second.' },
  { key: 'belt2',       name: 'Fast belt',        kind: 'belt',     size: 1, speed: 4,   family: 'belt', menu: 'logistics', cost: { gear: 1, iron_plate: 1 }, desc: 'Moves 16 items a second.' },
  { key: 'belt3',       name: 'Express belt',     kind: 'belt',     size: 1, speed: 7.5, family: 'belt', menu: 'logistics', cost: { motor: 1, plastic: 1 }, desc: 'Moves 30 items a second.' },
  { key: 'bridge1',     name: 'Tunnel',           kind: 'bridge',   size: 1, speed: 2,   range: 5, family: 'bridge', menu: 'logistics', cost: { iron_plate: 5 }, desc: 'Carries a belt under up to 4 tiles. Place an entrance, then an exit.' },
  { key: 'bridge2',     name: 'Fast tunnel',      kind: 'bridge',   size: 1, speed: 4,   range: 7, family: 'bridge', menu: 'logistics', cost: { gear: 5, iron_plate: 5 }, desc: 'Carries a fast belt under up to 6 tiles.' },
  { key: 'bridge3',     name: 'Express tunnel',   kind: 'bridge',   size: 1, speed: 7.5, range: 9, family: 'bridge', menu: 'logistics', cost: { motor: 3, plastic: 5 }, desc: 'Carries an express belt under up to 8 tiles.' },
  { key: 'splitter',    name: 'Splitter',         kind: 'splitter', size: 1, speed: 7.5, family: 'junction', menu: 'logistics', cost: { gear: 2, iron_plate: 2 }, desc: 'Shares items evenly between the front, left and right.' },
  { key: 'sorter',      name: 'Sorter',           kind: 'sorter',   size: 1, speed: 7.5, family: 'junction', menu: 'logistics', cost: { circuit: 1, iron_plate: 2 }, desc: 'The chosen item goes straight on, everything else goes to the sides.' },
  { key: 'overflow',    name: 'Overflow gate',    kind: 'overflow', size: 1, speed: 7.5, family: 'junction', menu: 'logistics', cost: { circuit: 1, iron_plate: 2 }, desc: 'Sends items straight on, and to the sides only when the front is full.' },
  { key: 'container',   name: 'Container',        kind: 'container',size: 2, capacity: 800, menu: 'logistics', cost: { iron_plate: 20, brick: 10 }, desc: 'Holds 800 items and passes them out of its front.' },
  { key: 'unloader',    name: 'Unloader',         kind: 'unloader', size: 1, speed: 4,   menu: 'logistics', cost: { circuit: 2, gear: 2 }, desc: 'Pulls a chosen item out of the Core or a container next to it.' },
  { key: 'launcher',    name: 'Cargo launcher',   kind: 'launcher', size: 3, range: 120, batch: 100, power: 120, menu: 'logistics', cost: { motor: 10, concrete: 20, circuit: 20 }, desc: 'Throws capsules of 100 items to another launcher up to 120 tiles away. The receiver passes them out of its front.' },

  { key: 'drill1',      name: 'Drill',            kind: 'drill',    size: 2, rate: 0.15, family: 'drill2', menu: 'production', cost: { iron_plate: 10 }, desc: 'Digs ore under it. Needs no power. 0.6 a second on a full patch.' },
  { key: 'drill2',      name: 'Electric drill',   kind: 'drill',    size: 3, rate: 0.2,  power: 60,  family: 'drill3', menu: 'production', cost: { gear: 10, circuit: 5, iron_plate: 10 }, desc: '1.8 a second on a full patch.' },
  { key: 'drill3',      name: 'Laser drill',      kind: 'drill',    size: 3, rate: 0.5,  power: 200, family: 'drill3', menu: 'production', cost: { motor: 10, glass: 20, processor: 5 }, desc: '4.5 a second on a full patch.' },
  { key: 'smelter1',    name: 'Smelter',          kind: 'machine',  size: 2, cat: 'smelt',    speed: 1, family: 'smelter', menu: 'production', cost: { stone: 10, iron_plate: 5 }, desc: 'Turns ore into plates. Works out what to make from what arrives. Needs no power.' },
  { key: 'smelter2',    name: 'Arc furnace',      kind: 'machine',  size: 2, cat: 'smelt',    speed: 2.5, power: 120, family: 'smelter', menu: 'production', cost: { steel: 10, circuit: 5, brick: 20 }, desc: 'Smelts 2.5 times faster.' },
  { key: 'assembler1',  name: 'Assembler',        kind: 'machine',  size: 3, cat: 'assemble', speed: 1,   power: 50,  family: 'assembler', menu: 'production', cost: { iron_plate: 20, gear: 5 }, desc: 'Builds one chosen part from the items you feed it.' },
  { key: 'assembler2',  name: 'Assembler Mk2',    kind: 'machine',  size: 3, cat: 'assemble', speed: 2,   power: 130, family: 'assembler', menu: 'production', cost: { motor: 5, circuit: 10, steel: 10 }, desc: 'Twice as fast.' },
  { key: 'assembler3',  name: 'Assembler Mk3',    kind: 'machine',  size: 3, cat: 'assemble', speed: 5,   power: 400, family: 'assembler', menu: 'production', cost: { processor: 10, motor: 15, titanium_plate: 20 }, desc: 'Five times as fast.' },
  { key: 'chem1',       name: 'Chemical plant',   kind: 'machine',  size: 3, cat: 'chem',     speed: 1,   power: 100, family: 'chem', menu: 'production', cost: { steel: 10, circuit: 10, gear: 10 }, desc: 'Reacts items with fluids.' },
  { key: 'chem2',       name: 'Reactor vessel',   kind: 'machine',  size: 3, cat: 'chem',     speed: 3,   power: 350, family: 'chem', menu: 'production', cost: { titanium_plate: 20, processor: 10, glass: 20 }, desc: 'Three times as fast.' },
  { key: 'refinery',    name: 'Refinery',         kind: 'machine',  size: 4, cat: 'refine',   speed: 1,   power: 180, family: 'refinery', menu: 'production', cost: { steel: 20, concrete: 20, circuit: 10 }, desc: 'Cracks crude oil and treats fluids.' },
  { key: 'silo',        name: 'Launch silo',      kind: 'machine',  size: 5, cat: 'launch',   speed: 1,   power: 2000, menu: 'production', cost: { concrete: 500, steel: 300, processor: 100, motor: 100 }, desc: 'Launches a rocket for every 50 rocket parts and sends orbital data to the Core.' },

  { key: 'pipe',        name: 'Pipe',             kind: 'pipe',     size: 1, volume: 100,  menu: 'fluids', cost: { iron_plate: 1 }, desc: 'Carries one fluid. Touching pipes join up.' },
  { key: 'pipe_bridge', name: 'Pipe tunnel',      kind: 'pipebridge', size: 1, volume: 100, range: 10, menu: 'fluids', cost: { iron_plate: 8, brick: 2 }, desc: 'Carries a pipe under up to 9 tiles. Place both ends.' },
  { key: 'tank',        name: 'Tank',             kind: 'pipe',     size: 3, volume: 10000, menu: 'fluids', cost: { steel: 10, iron_plate: 20 }, desc: 'Stores 10,000 units of one fluid.' },
  { key: 'pump',        name: 'Brine pump',       kind: 'pump',     size: 2, fluid: 'water', rate: 60, power: 30, menu: 'fluids', cost: { gear: 5, iron_plate: 10 }, desc: 'Sits on a lake and gives 60 brine a second.' },
  { key: 'well',        name: 'Oil well',         kind: 'pump',     size: 3, fluid: 'crude', rate: 40, power: 90, menu: 'fluids', cost: { steel: 10, gear: 10, circuit: 5 }, desc: 'Sits on an oil seep. Up to 40 crude a second when fully on it.' },

  { key: 'pylon',       name: 'Pylon',            kind: 'pylon',    size: 1, cover: 4,  link: 9,  menu: 'power', cost: { iron_plate: 2, copper_plate: 2 }, desc: 'Powers buildings within 4 tiles. Links to pylons within 9.' },
  { key: 'substation',  name: 'Substation',       kind: 'pylon',    size: 2, cover: 9,  link: 20, menu: 'power', cost: { steel: 10, circuit: 5, copper_plate: 10 }, desc: 'Powers buildings within 9 tiles. Links within 20.' },
  { key: 'burner',      name: 'Coal generator',   kind: 'generator',size: 2, gen: 300,  burns: { coal: 4000, fuel: 12000 }, menu: 'power', cost: { iron_plate: 20, gear: 5, brick: 5 }, desc: 'Burns coal or solid fuel for 300 kW.' },     // burns: kJ per item
  { key: 'solar',       name: 'Solar array',      kind: 'generator',size: 3, gen: 150,  menu: 'power', cost: { glass: 10, circuit: 5, steel: 5 }, desc: 'A free 150 kW. Dust storms dim it.' },
  { key: 'turbine',     name: 'Naphtha turbine',  kind: 'generator',size: 3, gen: 1500, burnsFluid: { naphtha: 400 }, menu: 'power', cost: { motor: 15, steel: 20, concrete: 20 }, desc: 'Burns 3.75 naphtha a second for 1.5 MW. One refinery feeds four.' }, // kJ per unit
  { key: 'reactor',     name: 'Fusion reactor',   kind: 'generator',size: 5, gen: 40000, burnsFluid: { deuterium: 16000 }, menu: 'power', cost: { titanium_plate: 200, control_unit: 50, concrete: 300 }, desc: 'Fuses 2.5 deuterium a second for 40 MW.' },
  { key: 'booster',     name: 'Booster',          kind: 'booster',  size: 3, cover: 6, boost: 0.5, power: 800, menu: 'production', cost: { processor: 20, battery: 20, motor: 20 }, desc: 'Drills, pumps and machines within 6 tiles work 50% faster and draw 70% more power. Up to 3 add up.' },
  { key: 'annex',       name: 'Core annex',       kind: 'annex',    size: 3, menu: 'logistics', cost: { iron_plate: 60, brick: 60, circuit: 20 }, desc: 'More sides for the Core: takes any item, and unloaders beside it reach the Core\'s stock. Must touch the Core or another annex.' },
  { key: 'airfield',    name: 'Cargo airfield',   kind: 'launcher', size: 4, flies: 14, batch: 400, power: 300, menu: 'logistics', cost: { motor: 30, concrete: 80, steel: 60, plastic: 60, circuit: 40 }, desc: 'Home to one cargo aircraft. Link it to another airfield anywhere on the map and it carries 400 items a trip, any mix. Many airfields can fly to the same one.' }, // flies: tiles per second
  { key: 'battery_bank', name: 'Battery bank',    kind: 'battery',  size: 2, store: 40000, rate: 400, menu: 'power', cost: { battery: 20, steel: 10, copper_plate: 20 }, desc: 'Stores solar power that nobody is using, up to 40 MJ, and gives back up to 400 kW when the generators cannot keep up. Fuel is never burned to fill it.' }, // store: kJ, rate: kW in or out
  { key: 'tanker_field', name: 'Tanker airfield', kind: 'launcher', size: 4, flies: 14, batch: 5000, liquid: true, power: 300, menu: 'fluids', cost: { motor: 30, concrete: 80, steel: 80, plastic: 60, circuit: 40 }, desc: 'Home to one tanker aircraft. Pipe a fluid in, link it to another tanker airfield anywhere on the map, and it carries 5,000 units a trip. What lands is piped out of the front.' },
  { key: 'wind',        name: 'Wind turbine',     kind: 'generator', size: 2, gen: 300, wind: true, menu: 'power', cost: { motor: 3, steel: 10, concrete: 10 }, desc: 'Up to 300 kW with no fuel. About 120 kW on a calm day, and all of it in a dust storm.' },
  { key: 'greenhouse',  name: 'Greenhouse',       kind: 'machine',  size: 4, cat: 'grow',     speed: 1,   power: 150, menu: 'production', cost: { glass: 40, steel: 20, concrete: 20 }, desc: 'Grows crops and herbs from fertilizer and fresh water.' },
  { key: 'habitat',     name: 'Habitat',          kind: 'machine',  size: 5, cat: 'settle',   speed: 1,   power: 400, menu: 'production', cost: { titanium_plate: 100, glass: 60, concrete: 100, processor: 20 }, desc: 'Home to 40 settlers. Give them food, medicine and fresh water, and they send back settler kits.' },
  { key: 'nuclear',     name: 'Nuclear plant',    kind: 'generator', size: 4, gen: 10000, burns: { fuel_rod: 1000000 }, menu: 'power', cost: { titanium_plate: 80, processor: 30, steel: 100, concrete: 200 }, desc: 'Burns fuel rods for 10 MW. Each rod lasts 100 seconds at full power.' },
  { key: 'smelter3',    name: 'Plasma furnace',   kind: 'machine',  size: 2, cat: 'smelt',    speed: 6,   power: 500, family: 'smelter', menu: 'production', cost: { titanium_plate: 20, processor: 10, motor: 10 }, desc: 'Smelts six times faster than the first one.' },
  { key: 'refinery2',   name: 'Cracking tower',   kind: 'machine',  size: 4, cat: 'refine',   speed: 3,   power: 700, family: 'refinery', menu: 'production', cost: { titanium_plate: 40, processor: 15, steel: 40 }, desc: 'A refinery at three times the speed.' },
];
export const B = {}; BUILDINGS.forEach((b, i) => { b.id = i; B[b.key] = i; });

// Stock the Core starts with, and its storage limit per item before upgrades.
export const START_STOCK = { iron_plate: 200, stone: 60, gear: 10 };
export const CORE_CAP = 2000;
export const START_UNLOCKS = ['belt1', 'drill1', 'smelter1'];
export const START_RECIPES = ['iron_plate', 'copper_plate', 'brick'];

// unlocks: building keys. recipes: recipe keys. effect: {stat: +amount} added to game.bonus[stat] (all start at 0).
// Stats: mining, smelting, crafting, chem, life (speed, +0.1 = +10%), coreCap (items), research (speed), power (generator output), belts (unused).
// repeat: infinite tech; cost is multiplied by growth^level.
export const TECHS = [
  { key: 'tunnels',      name: 'Tunnels and splitters', tier: 0, req: [], cost: { iron_plate: 60, stone: 20 }, unlocks: ['bridge1', 'splitter'], desc: 'Cross belts and share them out.' },
  { key: 'power',        name: 'Electric power',   tier: 0, req: [], cost: { iron_plate: 60, copper_plate: 60, brick: 20 }, unlocks: ['burner', 'pylon'], desc: 'Burn coal to run machines.' },
  { key: 'assembly',     name: 'Assembly',         tier: 0, req: ['power'], cost: { iron_plate: 100, copper_plate: 60 }, unlocks: ['assembler1'], recipes: ['gear', 'wire', 'kit_basic'], desc: 'Machines that make parts, and your first research kit.' },
  { key: 'storage',      name: 'Storage',          tier: 1, req: ['assembly'], cost: { kit_basic: 30 }, unlocks: ['container'], effect: { coreCap: 2000 }, desc: 'Containers, and more room in the Core.' },
  { key: 'circuits',     name: 'Circuits',         tier: 1, req: ['assembly'], cost: { kit_basic: 50 }, recipes: ['circuit'], desc: 'The basis of everything clever.' },
  { key: 'sorting',      name: 'Sorting',          tier: 1, req: ['circuits'], cost: { kit_basic: 60 }, unlocks: ['sorter', 'overflow', 'unloader'], desc: 'Mix items on one belt and pull them apart again.' },
  { key: 'electric_mining', name: 'Electric drills', tier: 1, req: ['circuits'], cost: { kit_basic: 80 }, unlocks: ['drill2'], desc: 'Three times the ore from each drill.' },
  { key: 'logistics',    name: 'Logistics kits',   tier: 1, req: ['circuits'], cost: { kit_basic: 100 }, recipes: ['kit_logistic'], desc: 'Opens the second tier of research.' },
  { key: 'steel',        name: 'Steel',            tier: 1, req: ['circuits'], cost: { kit_basic: 100 }, recipes: ['steel'], desc: 'Iron and coal, smelted together.' },
  { key: 'mining1',      name: 'Better drill bits', tier: 1, req: ['electric_mining'], cost: { kit_basic: 150 }, effect: { mining: 0.2 }, desc: 'Drills work 20% faster.' },
  { key: 'fast_belts',   name: 'Fast belts',       tier: 2, req: ['logistics'], cost: { kit_basic: 240, kit_logistic: 240 }, unlocks: ['belt2', 'bridge2'], desc: 'Twice the throughput.' },
  { key: 'motors',       name: 'Motors',           tier: 2, req: ['steel', 'logistics'], cost: { kit_basic: 240, kit_logistic: 240 }, recipes: ['motor'], desc: 'Needed for faster machines.' },
  { key: 'glass',        name: 'Glass and solar',  tier: 2, req: ['steel', 'logistics'], cost: { kit_basic: 200, kit_logistic: 200 }, recipes: ['glass'], unlocks: ['solar'], desc: 'Melt quartz. Power with no fuel.' },
  { key: 'fluids',       name: 'Fluid handling',   tier: 2, req: ['steel', 'logistics'], cost: { kit_basic: 300, kit_logistic: 300 }, unlocks: ['pipe', 'pipe_bridge', 'pump', 'tank', 'chem1'], recipes: ['concrete'], desc: 'Pumps, pipes and your first reactions.' },
  { key: 'arc_furnace',  name: 'Arc furnaces',     tier: 2, req: ['steel', 'logistics'], cost: { kit_basic: 400, kit_logistic: 400 }, unlocks: ['smelter2'], desc: 'Smelt 2.5 times faster.' },
  { key: 'substations',  name: 'Substations',      tier: 2, req: ['steel', 'logistics'], cost: { kit_basic: 300, kit_logistic: 300 }, unlocks: ['substation'], desc: 'Cover large areas with few pylons.' },
  { key: 'assembly2',    name: 'Assembler Mk2',    tier: 2, req: ['motors'], cost: { kit_basic: 480, kit_logistic: 480 }, unlocks: ['assembler2'], desc: 'Twice the speed in the same space.' },
  { key: 'oil',          name: 'Oil refining',     tier: 2, req: ['fluids'], cost: { kit_basic: 480, kit_logistic: 480 }, unlocks: ['well', 'refinery'], recipes: ['naphtha', 'fuel', 'sulfur', 'plastic'], desc: 'Crude oil into plastic, sulfur and fuel.' },
  { key: 'core2',        name: 'Core expansion',   tier: 2, req: ['storage', 'logistics'], cost: { kit_basic: 400, kit_logistic: 400 }, effect: { coreCap: 6000 }, desc: 'The Core holds 6,000 more of each item.' },
  { key: 'smelting1',    name: 'Hotter furnaces',  tier: 2, req: ['arc_furnace'], cost: { kit_basic: 600, kit_logistic: 600 }, effect: { smelting: 0.2 }, desc: 'Smelting is 20% faster.' },
  { key: 'cargo',        name: 'Cargo launchers',  tier: 2, req: ['motors', 'fluids'], cost: { kit_basic: 600, kit_logistic: 600 }, unlocks: ['launcher'], desc: 'Reach distant ore without a mile of belt.' },
  { key: 'chem_kits',    name: 'Chemical kits',    tier: 2, req: ['oil', 'motors'], cost: { kit_basic: 600, kit_logistic: 600 }, recipes: ['kit_chemical'], desc: 'Opens the third tier of research.' },
  { key: 'turbines',     name: 'Naphtha turbines', tier: 3, req: ['chem_kits'], cost: { kit_basic: 750, kit_logistic: 750, kit_chemical: 500 }, unlocks: ['turbine'], desc: 'Serious power from oil.' },
  { key: 'acid',         name: 'Sulfuric acid',    tier: 3, req: ['chem_kits'], cost: { kit_basic: 750, kit_logistic: 750, kit_chemical: 500 }, recipes: ['acid', 'battery'], desc: 'For batteries and etching.' },
  { key: 'titanium',     name: 'Titanium',         tier: 3, req: ['chem_kits', 'arc_furnace'], cost: { kit_basic: 750, kit_logistic: 750, kit_chemical: 500 }, recipes: ['titanium_plate'], desc: 'Light, strong and a long way from the Core.' },
  { key: 'processors',   name: 'Processors',       tier: 3, req: ['acid'], cost: { kit_basic: 1000, kit_logistic: 1000, kit_chemical: 1000 }, recipes: ['processor'], desc: 'Circuits etched with acid.' },
  { key: 'express',      name: 'Express belts',    tier: 3, req: ['chem_kits', 'fast_belts'], cost: { kit_basic: 1000, kit_logistic: 1000, kit_chemical: 1000 }, unlocks: ['belt3', 'bridge3'], desc: '30 items a second.' },
  { key: 'mining2',      name: 'Laser drills',     tier: 3, req: ['processors', 'glass'], cost: { kit_basic: 1250, kit_logistic: 1250, kit_chemical: 1250 }, unlocks: ['drill3'], effect: { mining: 0.2 }, desc: 'Much more ore, and every drill 20% faster.' },
  { key: 'crafting1',    name: 'Tuned assembly',   tier: 3, req: ['assembly2', 'chem_kits'], cost: { kit_basic: 1000, kit_logistic: 1000, kit_chemical: 1000 }, effect: { crafting: 0.2 }, desc: 'Assembly is 20% faster.' },
  { key: 'core3',        name: 'Deep storage',     tier: 3, req: ['core2', 'chem_kits'], cost: { kit_basic: 1000, kit_logistic: 1000, kit_chemical: 1000 }, effect: { coreCap: 20000 }, desc: 'The Core holds 20,000 more of each item.' },
  { key: 'adv_kits',     name: 'Advanced kits',    tier: 3, req: ['processors', 'titanium'], cost: { kit_basic: 1500, kit_logistic: 1500, kit_chemical: 1500 }, recipes: ['kit_advanced'], desc: 'Opens the fourth tier of research.' },
  { key: 'assembly3',    name: 'Assembler Mk3',    tier: 4, req: ['adv_kits'], cost: { kit_basic: 1800, kit_logistic: 1800, kit_chemical: 1800, kit_advanced: 900 }, unlocks: ['assembler3'], desc: 'Five times the base speed.' },
  { key: 'chem_vessel',  name: 'Reactor vessels',  tier: 4, req: ['adv_kits', 'glass'], cost: { kit_basic: 1800, kit_logistic: 1800, kit_chemical: 1800, kit_advanced: 900 }, unlocks: ['chem2'], effect: { chem: 0.2 }, desc: 'Chemistry at three times the speed.' },
  { key: 'composites',   name: 'Composites',       tier: 4, req: ['adv_kits'], cost: { kit_basic: 1800, kit_logistic: 1800, kit_chemical: 1800, kit_advanced: 900 }, recipes: ['fiber', 'hull_panel'], desc: 'Carbon fiber and hull panels.' },
  { key: 'fusion',       name: 'Fusion',           tier: 4, req: ['control'], cost: { kit_basic: 3000, kit_logistic: 3000, kit_chemical: 3000, kit_advanced: 2400 }, unlocks: ['reactor'], recipes: ['deuterium'], desc: '40 MW from brine.' },
  { key: 'control',      name: 'Control units',    tier: 4, req: ['adv_kits', 'glass'], cost: { kit_basic: 2100, kit_logistic: 2100, kit_chemical: 2100, kit_advanced: 1500 }, recipes: ['control_unit'], desc: 'Guidance for the rocket.' },
  { key: 'rocketry',     name: 'Rocketry',         tier: 4, req: ['composites', 'control', 'propellant'], cost: { kit_basic: 2400, kit_logistic: 2400, kit_chemical: 2400, kit_advanced: 2100 }, recipes: ['rocket_part', 'launch'], unlocks: ['silo'], desc: 'Leave the planet.' },
  { key: 'inf_mining',   name: 'Mining yield',     tier: 5, req: ['rocketry'], cost: { kit_chemical: 2000, kit_advanced: 2000, orbital_data: 2000 }, effect: { mining: 0.1 },   repeat: true, growth: 1.35, desc: 'Drills work 10% faster. Repeatable.' },
  { key: 'inf_smelting', name: 'Smelting speed',   tier: 5, req: ['rocketry'], cost: { kit_chemical: 2000, kit_advanced: 2000, orbital_data: 2000 }, effect: { smelting: 0.1 }, repeat: true, growth: 1.35, desc: 'Smelting is 10% faster. Repeatable.' },
  { key: 'inf_crafting', name: 'Assembly speed',   tier: 5, req: ['rocketry'], cost: { kit_chemical: 2000, kit_advanced: 2000, orbital_data: 2000 }, effect: { crafting: 0.1 }, repeat: true, growth: 1.35, desc: 'Assembly is 10% faster. Repeatable.' },
  { key: 'inf_chem',     name: 'Reaction speed',   tier: 5, req: ['rocketry'], cost: { kit_chemical: 2000, kit_advanced: 2000, orbital_data: 2000 }, effect: { chem: 0.1 },     repeat: true, growth: 1.35, desc: 'Chemistry and refining are 10% faster. Repeatable.' },
  { key: 'annex',        name: 'Core annex',       tier: 2, req: ['logistics'], cost: { kit_basic: 200, kit_logistic: 200 }, unlocks: ['annex'], desc: 'Build onto the Core when its sides are full.' },
  { key: 'propellant',   name: 'Rocket fuel',      tier: 4, req: ['adv_kits'], cost: { kit_basic: 1500, kit_logistic: 1500, kit_chemical: 1500, kit_advanced: 1000 }, recipes: ['rocket_fuel'], desc: 'Solid fuel soaked in naphtha.' },
  { key: 'boosters',     name: 'Boosters',         tier: 4, req: ['adv_kits'], cost: { kit_basic: 1500, kit_logistic: 1500, kit_chemical: 1500, kit_advanced: 900 }, unlocks: ['booster'], desc: 'Speed up everything around them.' },
  { key: 'payloads',     name: 'Payloads',         tier: 5, req: ['rocketry'], cost: { kit_chemical: 1000, kit_advanced: 1000, orbital_data: 500 }, recipes: ['mission_satellite', 'mission_station'], desc: 'Rockets that carry something. Set one in a launch silo.' },
  { key: 'colony',       name: 'Colony program',   tier: 5, req: ['payloads', 'fusion'], cost: { kit_basic: 3000, kit_logistic: 3000, kit_chemical: 3000, kit_advanced: 3000, orbital_data: 4000 }, recipes: ['mission_mirror', 'mission_colony'], desc: 'The great project: a ship that brings people.' },
  { key: 'airfields',    name: 'Cargo aircraft',   tier: 3, req: ['cargo', 'chem_kits'], cost: { kit_basic: 500, kit_logistic: 500, kit_chemical: 300 }, unlocks: ['airfield', 'tanker_field'], desc: 'Fly anything from anywhere to anywhere: one aircraft for items, one for fluids.' },
  { key: 'batteries',    name: 'Battery banks',    tier: 3, req: ['acid', 'glass'], cost: { kit_basic: 400, kit_logistic: 400, kit_chemical: 250 }, unlocks: ['battery_bank'], desc: 'Keep sunshine for a dusty day.' },
  { key: 'wind_power',   name: 'Wind turbines',    tier: 2, req: ['motors', 'fluids'], cost: { kit_basic: 250, kit_logistic: 250 }, unlocks: ['wind'], desc: 'Free power that likes bad weather.' },
  { key: 'farming',      name: 'Greenhouses',      tier: 3, req: ['acid', 'glass'], cost: { kit_basic: 800, kit_logistic: 800, kit_chemical: 600 }, unlocks: ['greenhouse'], recipes: ['fresh', 'fertilizer', 'crops', 'ration'], desc: 'Fertilizer, fresh water, and food for whoever comes.' },
  { key: 'nuclear',      name: 'Nuclear power',    tier: 4, req: ['adv_kits'], cost: { kit_basic: 1500, kit_logistic: 1500, kit_chemical: 1500, kit_advanced: 800 }, unlocks: ['nuclear'], recipes: ['fuel_rod'], desc: '10 MW from uranium, found as green crystals far from the Core.' },
  { key: 'settlers',     name: 'First settlers',   tier: 4, req: ['farming', 'adv_kits'], cost: { kit_basic: 1500, kit_logistic: 1500, kit_chemical: 1500, kit_advanced: 800 }, unlocks: ['habitat'], recipes: ['herbs', 'medicine', 'kit_settler'], desc: 'People to look after. Their kits open the last tier of machines.' },
  { key: 'plasma',       name: 'Plasma furnaces',  tier: 5, req: ['settlers'], cost: { kit_chemical: 1500, kit_advanced: 1500, kit_settler: 1000 }, unlocks: ['smelter3'], desc: 'Six times the speed of the first smelter.' },
  { key: 'cracking',     name: 'Cracking towers',  tier: 5, req: ['settlers'], cost: { kit_chemical: 1500, kit_advanced: 1500, kit_settler: 1000 }, unlocks: ['refinery2'], desc: 'Refining at three times the speed.' },
  { key: 'core4',        name: 'Settlement stores', tier: 5, req: ['settlers', 'core3'], cost: { kit_chemical: 1000, kit_advanced: 1000, kit_settler: 800 }, effect: { coreCap: 70000 }, desc: 'The Core holds 70,000 more of each item.' },
  { key: 'gardeners',    name: 'Green fingers',    tier: 5, req: ['settlers'], cost: { kit_advanced: 1000, kit_settler: 1000 }, effect: { life: 0.5 }, desc: 'Greenhouses and habitats work 50% faster.' },
  { key: 'inf_power',    name: 'Generator output', tier: 5, req: ['settlers', 'nuclear'], cost: { kit_chemical: 2000, kit_advanced: 2000, kit_settler: 1500 }, effect: { power: 0.1 }, repeat: true, growth: 1.35, desc: 'Generators give 10% more. Repeatable.' },
  { key: 'starship',     name: 'The next world',   tier: 5, req: ['colony', 'settlers', 'nuclear'], cost: { kit_chemical: 4000, kit_advanced: 4000, kit_settler: 3000, orbital_data: 8000 }, recipes: ['mission_garden', 'mission_ark'], desc: 'The settlers want a ship of their own.' },
];
export const T = {}; TECHS.forEach((t, i) => { t.id = i; t.unlocks ||= []; t.recipes ||= []; t.effect ||= {}; T[t.key] = i; });

// Goals run in order and double as the tutorial.
// type build: own n of building; deliver: n of item received by the Core since the start; research: tech done;
// rate: Core receives n of item per minute, averaged over the last minute; launch: n rockets.
export const GOALS = [
  { type: 'build',    what: 'drill1',   n: 2,  text: 'Place 2 drills on iron ore', hint: 'Iron is the blue-grey patch beside the Core.', reward: { iron_plate: 40 } },
  { type: 'build',    what: 'smelter1', n: 2,  text: 'Place 2 smelters', hint: 'Point each drill\'s arrow at a smelter, or join them with belts.', reward: { iron_plate: 40, stone: 30 } },
  { type: 'deliver',  what: 'iron_plate', n: 50, text: 'Deliver 50 iron plates to the Core', hint: 'Run a belt from the smelters into any side of the Core.', reward: { iron_plate: 60, stone: 40 } },
  { type: 'deliver',  what: 'copper_plate', n: 50, text: 'Deliver 50 copper plates', hint: 'Same again, on the orange patch.', reward: { copper_plate: 50 } },
  { type: 'deliver',  what: 'brick', n: 30, text: 'Deliver 30 bricks', hint: 'Smelt stone. Send some raw stone too: smelters cost stone.', reward: { stone: 50 } },
  { type: 'research', what: 'power', text: 'Research electric power', hint: 'Open Research and pick it. The Core pays from its stock.', reward: { coal: 50, gear: 20 } },
  { type: 'build',    what: 'burner', n: 1, text: 'Build a coal generator', hint: 'Feed it coal by belt, then run pylons to where you need power.', reward: { iron_plate: 100 } },
  { type: 'research', what: 'assembly', text: 'Research assembly', hint: 'Assemblers turn plates into parts.', reward: { gear: 30 } },
  { type: 'deliver',  what: 'kit_basic', n: 15, text: 'Deliver 15 basic kits', hint: 'One gear and one copper plate each. An assembler can pass its output straight into the next.', reward: { gear: 50 } },
  { type: 'research', what: 'circuits', text: 'Research circuits', hint: 'Kits in the Core pay for research.', reward: { circuit: 20 } },
  { type: 'rate',     what: 'kit_basic', n: 30, text: 'Reach 30 basic kits a minute', hint: 'Add more assemblers side by side along the same belts.', reward: { circuit: 40 } },
  { type: 'research', what: 'logistics', text: 'Research logistics kits', hint: 'Needs circuits first.', reward: { circuit: 50 } },
  { type: 'rate',     what: 'kit_logistic', n: 30, text: 'Reach 30 logistics kits a minute', hint: 'Two circuits and a brick each.', reward: { steel: 50 } },
  { type: 'research', what: 'oil', text: 'Research oil refining', hint: 'Steel, then fluids, then oil.', reward: { concrete: 50 } },
  { type: 'deliver',  what: 'plastic', n: 100, text: 'Deliver 100 plastic', hint: 'Oil well, refinery on naphtha, then a chemical plant with coal.', reward: { motor: 20 } },
  { type: 'rate',     what: 'kit_chemical', n: 30, text: 'Reach 30 chemical kits a minute', hint: 'Motors, plastic and sulfur.', reward: { motor: 50 } },
  { type: 'deliver',  what: 'titanium_plate', n: 200, text: 'Deliver 200 titanium plates', hint: 'Titanium is far out. A cargo launcher saves a lot of belt.', reward: { plastic: 200 } },
  { type: 'rate',     what: 'kit_advanced', n: 30, text: 'Reach 30 advanced kits a minute', hint: 'Processors, batteries and titanium.', reward: { processor: 50 } },
  { type: 'research', what: 'rocketry', text: 'Research rocketry', hint: 'Composites and control units come first.', reward: { concrete: 500 } },
  { type: 'launch',   n: 1, text: 'Launch a rocket', hint: 'The silo needs 50 rocket parts and 2 MW.', reward: {} },
  { type: 'rate',     what: 'kit_advanced', n: 120, text: 'Reach 120 advanced kits a minute', hint: 'Time to rebuild everything, bigger.', reward: {} },
  { type: 'launch',   n: 3, text: 'Launch 3 rockets', hint: 'Orbital data pays for payloads and endless upgrades.', reward: { processor: 100 } },
  { type: 'research', what: 'payloads', text: 'Research payloads', hint: 'Paid for with orbital data.', reward: { control_unit: 10 } },
  { type: 'mission',  what: 'mission_satellite', text: 'Launch the survey satellite', hint: 'Choose it in a launch silo. The silo takes the payload by belt like any other part.', reward: { battery: 100 } },
  { type: 'mission',  what: 'mission_station', text: 'Launch the orbital laboratory', hint: 'Hull panels, processors and advanced kits.', reward: { titanium_plate: 500 } },
  { type: 'research', what: 'colony', text: 'Research the colony program', hint: 'Needs fusion. Every launch and mission brings orbital data.', reward: { concrete: 1000 } },
  { type: 'mission',  what: 'mission_mirror', text: 'Launch the sunlight mirror', hint: 'A lot of glass and titanium.', reward: { control_unit: 50 } },
  { type: 'mission',  what: 'mission_colony', text: 'Launch the colony ship', hint: 'The silo also needs deuterium, by pipe. Good luck.', reward: {} },
  { type: 'research', what: 'farming', text: 'Research greenhouses', hint: 'The settlers will be hungry.', reward: { glass: 200 } },
  { type: 'deliver',  what: 'ration', n: 500, text: 'Deliver 500 ration packs', hint: 'Stone and acid make fertilizer. A refinery turns brine into fresh water.', reward: { titanium_plate: 200 } },
  { type: 'rate',     what: 'kit_settler', n: 60, text: 'Reach 60 settler kits a minute', hint: 'Habitats want rations, medicine, batteries and fresh water.', reward: { processor: 200 } },
  { type: 'research', what: 'nuclear', text: 'Research nuclear power', hint: 'Settlers like the lights on.', reward: { titanium_plate: 200 } },
  { type: 'build',    what: 'nuclear', n: 2, text: 'Build 2 nuclear plants', hint: 'Look for green crystals on the map.', reward: { fuel_rod: 20 } },
  { type: 'mission',  what: 'mission_garden', text: 'Launch the orbital garden', hint: 'Research "The next world" first.', reward: { control_unit: 200 } },
  { type: 'mission',  what: 'mission_ark', text: 'Launch the starship', hint: 'The biggest load of all. It needs deuterium too.', reward: {} },
];
