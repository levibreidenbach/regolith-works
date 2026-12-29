// Every window by name. Each is { title, build(ui, body, arg) } where build may return a function that is called five
// times a second while the window is open.
import { researchWindow } from './research.js';
import { productionWindow } from './production.js';
import { plannerWindow } from './planner.js';
import { itemsWindow } from './items.js';
import { stockWindow } from './stock.js';
import { blueprintsWindow } from './blueprints.js';
import { missionsWindow } from './missions.js';
import { milestonesWindow } from './milestones.js';
import { menuWindow } from './menu.js';
import { mapWindow } from '../minimap.js';

export const WINDOWS = {
  research: researchWindow,
  production: productionWindow,
  planner: plannerWindow,
  items: itemsWindow,
  stock: stockWindow,
  blueprints: blueprintsWindow,
  missions: missionsWindow,
  milestones: milestonesWindow,
  menu: menuWindow,
  map: mapWindow,
};
