// Undo and redo. game.apply returns the ops that reverse what it did, so a step is just a pair of op lists.
const LIMIT = 200;
export class History {
  constructor(ui) {
    this.ui = ui;
    this.past = [];
    this.future = [];
  }
  clear() {
    this.past.length = 0;
    this.future.length = 0;
  }
  push(inverse) {
    if (!inverse?.length) return;
    this.past.push(inverse);
    if (this.past.length > LIMIT) this.past.shift();
    this.future.length = 0;
  }
  undo() {
    return this.step(this.past, this.future);
  }
  redo() {
    return this.step(this.future, this.past);
  }
  step(from, to) {
    const ops = from.pop();
    if (!ops) {
      this.ui.sound('error');
      return false;
    }
    const r = this.ui.game.apply(ops, { ghosts: true });
    if (r.inverse?.length) to.push(r.inverse);
    this.ui.sound('rotate');
    return true;
  }
}
