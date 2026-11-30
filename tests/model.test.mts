import assert from "node:assert/strict";
import { test } from "node:test";
import { apply, completedPack, createAccount, dateKey, draw, isEligible, project, type Command, type Outcome } from "../lib/model.ts";
import { parseCommand } from "../lib/validation.ts";

const at = "2026-11-30T20:00:00.000Z";
const templates = ["violet", "ultramarine"];
const owner = (zone = "Europe/Helsinki") => {
  const state = createAccount(zone);
  const deckId = state.deckId;
  const save = (command: Command, time = at, requestId = crypto.randomUUID()) => apply(state, command, requestId, templates, time, () => 0);
  const add = (name: string) => save({ kind: "task-create", name, deckId });
  const open = (time = at) => {
    save({ kind: "open", deckId }, time);
    return state.packs.at(-1)!;
  };
  const reveal = (packId: string, cardId: string, time = at) => save({ kind: "reveal", deckId, packId, cardId }, time);
  const handle = (packId: string, cardId: string, outcome: Outcome, time = at, requestId?: ReturnType<typeof crypto.randomUUID>) =>
    save({ kind: "handle", deckId, packId, cardId, outcome }, time, requestId);
  return { state, deckId, save, add, open, reveal, handle };
};

test("an endless pack keeps dealing until explicitly finished", () => {
  const { state, deckId, add, save, reveal, handle } = owner();
  add("Repeat");
  save({ kind: "open", deckId, endless: true, revealFirst: true });
  const pack = state.packs[0];
  for (let index = 0; index < 15; index++) {
    const card = pack.cards[index];
    assert.equal(card.name, "Repeat");
    reveal(pack.id, card.id);
    handle(pack.id, card.id, "done");
  }
  assert.equal(project(state, at).active?.cards.filter((card) => !card.outcome).length, 3);
  save({ kind: "finish-pack", deckId, packId: pack.id });
  assert.equal(project(state, at).active, undefined);
  assert.equal(completedPack(state, pack.id).cards.length, 15);
});

test("weighted sampling can draw the same task repeatedly and skips weight 0", () => {
  const items = [{ weight: 0 }, { weight: 1 }, { weight: 999 }];
  const order = draw(items, 9, () => .55);
  assert.deepEqual(order, Array(9).fill(items[2]));
  assert.equal(draw(items, 1, () => 0)[0], items[1]);
  assert.deepEqual(draw([items[0]], 1), []);
});

test("accepts integer weights from 0 to 999", () => {
  const command = { kind: "task-weight", taskId: crypto.randomUUID() };
  for (const weight of [0, 999]) assert.deepEqual(parseCommand({ ...command, weight }), { ...command, weight });
  for (const weight of [-1, 1.5, 1000]) assert.throws(() => parseCommand({ ...command, weight }), /0 to 999/);
});

for (const size of [1, 3, 9]) {
  test("opens " + size + " independently hidden card slots and restores the revealed card after a reload", () => {
    const { state, deckId, add, open, reveal, save } = owner();
    save({ kind: "deck-update", deckId, name: "Work", size });
    for (let index = 0; index < 10; index++) add("Task " + index);
    const pack = open();
    assert.equal(pack.cards.length, size);
    assert.equal(new Set(pack.cards.map((card) => card.id)).size, size);
    assert.equal(new Set(pack.cards.map((card) => card.taskId)).size, 1);
    assert.deepEqual(project(state, at).active?.cards[0], { id: pack.cards[0].id, revealed: false });
    if (size > 1) assert.throws(() => reveal(pack.id, pack.cards[1].id), /current card/);
    const task = state.tasks[0];
    save({ kind: "task-edit", taskId: task.id, name: "New name", weight: 100, daily: true, paused: false });
    reveal(pack.id, pack.cards[0].id);
    const loaded = project(JSON.parse(JSON.stringify(state)), at);
    assert.equal(loaded.active?.cards[0].name, "Task 0");
    assert.equal(loaded.active?.cards[0].weight, 1);
    assert.equal(loaded.active?.cards[0].template, task.template);
    assert.equal(open().id, pack.id);
  });
}

test("records outcomes for each card without changing the task or removing it from future draws", () => {
  const { state, add, open, reveal, handle } = owner();
  add("Same task");
  const pack = open();
  const [first, second, third] = pack.cards;
  assert.throws(() => handle(pack.id, first.id, "done"), /Reveal/);
  reveal(pack.id, first.id);
  handle(pack.id, first.id, "discarded");
  reveal(pack.id, second.id);
  handle(pack.id, second.id, "in progress");
  reveal(pack.id, third.id);
  const key = crypto.randomUUID();
  handle(pack.id, third.id, "done", at, key);
  handle(pack.id, third.id, "done", at, key);
  handle(pack.id, third.id, "done");
  assert.throws(() => handle(pack.id, third.id, "discarded"), /current card/);
  assert.equal(state.completions.length, 0);
  assert.equal(state.tasks[0].status, "ready");
  assert.equal(isEligible(state.tasks[0]), true);
  assert.deepEqual(completedPack(state, pack.id).cards.map((card) => card.outcome), ["discarded", "in progress", "done"]);
  assert.equal(project(state, at).today[0].cards.length, 3);
  const another = open();
  assert.equal(another.cards.length, 3);
  assert.ok(another.cards.every((card) => card.taskId === state.tasks[0].id));
  assert.notEqual(another.id, pack.id);
});

test("legacy outcomes stay eligible and the activity log rolls over at account midnight", () => {
  const { state, save, add, open, reveal, handle } = owner();
  const before = "2026-11-30T21:59:59.999Z";
  const after = "2026-11-30T22:00:00.000Z";
  ["Done", "In progress", "Paused", "Removed"].forEach(add);
  state.tasks[0].status = "done";
  state.tasks[1].status = "in progress";
  state.tasks[2].paused = true;
  state.tasks[3].status = "removed";
  assert.deepEqual(state.tasks.map(isEligible), [true, true, false, false]);
  const pack = open(before);
  for (const card of pack.cards) {
    reveal(pack.id, card.id, before);
    handle(pack.id, card.id, "done", before);
  }
  assert.equal(dateKey(state.zone, after), "2026-12-01");
  assert.equal(project(state, before).today[0].cards.length, 3);
  assert.equal(project(state, after).today.length, 0);
  assert.equal(project(state, after).history.length, 1);
  save({ kind: "task-weight", taskId: state.tasks[0].id, weight: 0 }, after);
  assert.ok(open(after).cards.every((card) => card.taskId === state.tasks[1].id));
});

test("keeps independent accounts isolated and remembers a deck selection", () => {
  const a = owner();
  const b = owner();
  a.add("Private");
  assert.throws(() => b.save({ kind: "open", deckId: a.deckId }), /Deck not found/);
  assert.throws(() => b.save({ kind: "task-done", taskId: a.state.tasks[0].id }), /Task not found/);
  assert.equal(project(b.state, at).tasks.length, 0);
  a.save({ kind: "deck-create", name: "Projects" });
  assert.equal(project(a.state, at).decks.find((deck) => deck.id === a.state.deckId)?.name, "Projects");
  a.save({ kind: "deck-select", deckId: a.deckId });
  assert.equal(project(a.state, at).deckId, a.deckId);
});

test("multiline edits keep the selected task’s settings and insert subsequent rows in place", () => {
  const { state, deckId, add, save } = owner();
  add("Before");
  add("Edit me");
  add("After");
  const selected = state.tasks[1];
  save({ kind: "task-weight", taskId: selected.id, weight: 72 });
  save({ kind: "task-batch", deckId, replaceTaskId: selected.id, names: ["Edited", "Inserted"] });
  assert.deepEqual(state.tasks.map((task) => task.name), ["Before", "Edited", "Inserted", "After"]);
  assert.equal(state.tasks[1].id, selected.id);
  assert.equal(state.tasks[1].weight, 72);
  assert.equal(state.tasks[2].weight, 1);
});

test("previous and next style cycle through the catalog and preserve task settings", () => {
  const { state, add, save } = owner();
  add("Review");
  const task = state.tasks[0];
  save({ kind: "task-shuffle", taskId: task.id, direction: -1 });
  assert.equal(task.template, templates[1]);
  save({ kind: "task-shuffle", taskId: task.id, direction: 1 });
  assert.equal(task.template, templates[0]);
  assert.equal(task.name, "Review");
  assert.equal(task.weight, 1);
});

test("adds pasted tasks at once and saves inline card edits into the first reveal", () => {
  const { state, deckId, save } = owner();
  const batch = { kind: "task-batch", deckId, names: ["Plan", "Send", "Review"] } as const;
  const batchId = crypto.randomUUID();
  save({ ...batch, names: [...batch.names] }, at, batchId);
  save({ ...batch, names: [...batch.names] }, at, batchId);
  assert.equal(state.tasks.length, 3);
  const task = state.tasks[0];
  save({ kind: "task-weight", taskId: task.id, weight: 87 });
  save({ kind: "task-shuffle", taskId: task.id });
  assert.equal(task.template, "ultramarine");
  const photo = "data:image/jpeg;base64,/9j/AAAA";
  const imageId = crypto.randomUUID();
  save({ kind: "task-image", taskId: task.id, src: photo }, at, imageId);
  save({ kind: "task-image", taskId: task.id, src: photo }, at, imageId);
  assert.equal(Object.keys(state.images ?? {}).length, 1);
  save({ kind: "open", deckId, revealFirst: true });
  const visible = project(state, at);
  const [first, second] = visible.active!.cards;
  assert.equal(first.name, "Plan");
  assert.equal(first.weight, 87);
  assert.equal(first.template, "ultramarine");
  assert.equal(first.imageUrl, photo);
  assert.deepEqual(second, { id: second.id, revealed: false });
  assert.equal("images" in visible, false);
  save({ kind: "task-image", taskId: task.id, src: null });
  assert.equal(task.imageId, undefined);
  assert.equal(project(state, at).active!.cards[0].imageUrl, photo);
});

test("orders today's activity by handling time when packs from different decks overlap", () => {
  const a = owner();
  a.add("First");
  a.add("Last");
  a.save({ kind: "deck-update", deckId: a.deckId, name: "My tasks", size: 2 });
  const pack = a.open();
  a.reveal(pack.id, pack.cards[0].id);
  a.handle(pack.id, pack.cards[0].id, "done");
  a.save({ kind: "deck-create", name: "Side deck" });
  const sideId = a.state.deckId;
  a.save({ kind: "task-create", name: "Middle", deckId: sideId });
  a.save({ kind: "deck-update", name: "Side deck", size: 1, deckId: sideId });
  a.save({ kind: "open", deckId: sideId });
  const side = a.state.packs.at(-1)!;
  const ids = { deckId: sideId, packId: side.id, cardId: side.cards[0].id };
  a.save({ kind: "reveal", ...ids });
  a.save({ kind: "handle", ...ids, outcome: "done" }, "2026-11-30T20:01:00.000Z");
  a.reveal(pack.id, pack.cards[1].id);
  a.handle(pack.id, pack.cards[1].id, "done", "2026-11-30T20:02:00.000Z");
  assert.deepEqual(project(a.state, at).today.flatMap((group) => group.cards.map((card) => card.name)), ["First", "Middle", "First"]);
  assert.equal(project(a.state, at).history[0].id, pack.id);
});
