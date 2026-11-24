// One undo history for the whole map, across stages. An entry knows the stage it was made in.

const LIMIT = 40;
const undoStack = [];
const redoStack = [];
let onChange = () => {};

export const history = {
  listen(listener) {
    onChange = listener;
  },
  // Call before a change; call the returned function after it to record the step.
  begin(label, stage, capture, restore) {
    const before = capture();
    return () => {
      const after = capture();
      undoStack.push({ label, stage, undo: () => restore(before), redo: () => restore(after) });
      if (undoStack.length > LIMIT) undoStack.shift();
      redoStack.length = 0;
      onChange();
    };
  },
  undo: () => step(undoStack, redoStack, 'undo'),
  redo: () => step(redoStack, undoStack, 'redo'),
  labels: () => ({ undo: undoStack.at(-1)?.label ?? null, redo: redoStack.at(-1)?.label ?? null }),
  clear() {
    undoStack.length = 0;
    redoStack.length = 0;
    onChange();
  },
};

function step(from, to, direction) {
  const entry = from.pop();
  if (entry === undefined) return null;
  entry[direction]();
  to.push(entry);
  onChange();
  return entry;
}
