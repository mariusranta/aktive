export type Outcome = "discarded" | "done" | "in progress";
export type TaskStatus = "ready" | "in progress" | "done" | "removed";
export type Deck = { id: string; name: string; size: number };
export type Task = {
  id: string; deckId: string; name: string; weight: number; template: string;
  daily: boolean; paused: boolean; status: TaskStatus; imageId?: string;
};
export type Completion = {
  id: string; taskId: string; day: string; at: string;
  previous: TaskStatus; undone?: boolean; name: string;
};
export type Card = {
  id: string; taskId: string; name: string; weight: number; template: string;
  revealed: boolean; imageId?: string; outcome?: Outcome; handledAt?: string; handledOrder?: number;
};
export type Pack = {
  id: string; deckId: string; deckName: string; openedAt: string;
  endedAt?: string; endless?: boolean; cards: Card[];
};
export type Account = {
  zone: string; deckId: string; decks: Deck[]; tasks: Task[]; images?: Record<string, string>;
  completions: Completion[]; packs: Pack[]; requests: Record<string, string>; revision: number;
};
export type VisibleCard = Pick<Card, "id" | "revealed"> & Partial<Card> & { imageUrl?: string };
export type View = Omit<Account, "packs" | "requests" | "images"> & {
  day: string; history: Omit<Pack, "cards">[]; today: Array<{
    id: string; deckName: string; cards: Card[];
  }>; active?: Omit<Pack, "cards"> & { cards: VisibleCard[] };
};
export type Command =
  | { kind: "zone"; zone: string }
  | { kind: "deck-create"; name: string }
  | { kind: "deck-select" | "deck-delete"; deckId: string }
  | { kind: "open"; deckId: string; revealFirst?: boolean; endless?: boolean }
  | { kind: "finish-pack"; deckId: string; packId: string }
  | { kind: "deck-update"; deckId: string; name: string; size: number }
  | { kind: "task-create"; deckId: string; name: string }
  | { kind: "task-batch"; deckId: string; names: string[]; replaceTaskId?: string }
  | { kind: "task-weight"; taskId: string; weight: number }
  | { kind: "task-shuffle"; taskId: string; direction?: -1 | 1 }
  | { kind: "task-image"; taskId: string; src: string | null }
  | { kind: "task-edit"; taskId: string; name: string; weight: number; paused: boolean; daily: boolean }
  | { kind: "task-remove" | "task-restore" | "task-done" | "task-return"; taskId: string }
  | { kind: "undo"; completionId: string }
  | { kind: "reveal"; deckId: string; packId: string; cardId: string }
  | { kind: "handle"; deckId: string; packId: string; cardId: string; outcome: Outcome };

export class RuleError extends Error {
  readonly status: number;

  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}

const timestamp = () => new Date().toISOString();
const uid = () => globalThis.crypto.randomUUID();

function accountCalendar(zone: string) {
  const format = new Intl.DateTimeFormat("en", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
  });
  return (at: string | Date) => {
    const parts = format.formatToParts(new Date(at));
    const part = (type: string) => parts.find((item) => item.type === type)?.value;
    return [part("year"), part("month"), part("day")].join("-");
  };
}

export function dateKey(zone: string, at: string | Date) {
  return accountCalendar(zone)(at);
}

export function createAccount(zone = "UTC"): Account {
  const deck = { id: uid(), name: "My tasks", size: 3 };
  return { zone, deckId: deck.id, decks: [deck], tasks: [], completions: [], packs: [], requests: {}, revision: 0 };
}

export function effectiveStatus(account: Pick<Account, "completions">, task: Task, day: string): TaskStatus {
  if (task.status !== "done" || !task.daily) return task.status;
  return account.completions.some((row) => row.taskId === task.id && !row.undone && row.day === day)
    ? "done" : "ready";
}

export function isEligible(task: Task) {
  return !task.paused && task.status !== "removed" && task.weight > 0;
}

export function draw<T extends { weight: number }>(items: readonly T[], count: number, random = Math.random) {
  const pool = items.filter((item) => item.weight > 0);
  const total = pool.reduce((sum, task) => sum + task.weight, 0);
  if (total === 0) return [];

  return Array.from({ length: count }, () => {
    let ticket = random() * total;
    return pool.find((task) => (ticket -= task.weight) < 0) ?? pool[pool.length - 1];
  });
}

export function project(account: Account, at = timestamp()): View {
  const toDay = accountCalendar(account.zone);
  const day = toDay(at);
  const { packs, requests: _, images, ...state } = account;
  const active = packs.find((pack) => pack.deckId === account.deckId && !pack.endedAt);
  const events = packs.flatMap((pack) => pack.cards.flatMap((card) =>
    card.handledAt && toDay(card.handledAt) === day ? [{ pack, card }] : [],
  )).sort((a, b) => a.card.handledAt!.localeCompare(b.card.handledAt!) ||
    (a.card.handledOrder ?? 0) - (b.card.handledOrder ?? 0));
  const today: View["today"] = [];
  let latestPack: string | undefined;
  for (const { pack, card } of events) {
    if (latestPack === pack.id) today[today.length - 1].cards.push(card);
    else today.push({ id: card.id, deckName: pack.deckName, cards: [card] });
    latestPack = pack.id;
  }
  return {
    ...state, day,
    active: active && { ...active, cards: active.cards.map((card) =>
      card.revealed
        ? { ...card, imageUrl: !card.outcome && card.imageId ? images?.[card.imageId] : undefined }
        : { id: card.id, revealed: false }) },
    today,
    history: packs.filter((pack) => pack.endedAt).sort((a, b) => b.endedAt!.localeCompare(a.endedAt!))
      .map(({ cards: _, ...pack }) => pack),
  };
}

export function taskPhoto(account: Account, taskId: string) {
  const task = account.tasks.find((item) => item.id === taskId && item.status !== "removed");
  if (!task) throw new RuleError("Task not found.", 404);
  return { src: task.imageId ? account.images?.[task.imageId] ?? null : null };
}

export function completedPack(account: Account, packId: string) {
  const pack = account.packs.find((item) => item.id === packId && item.endedAt);
  if (!pack) throw new RuleError("Pack not found.", 404);
  return pack;
}

function requireItem<T extends { id: string }>(items: T[], id: string, label: string): T {
  const item = items.find((entry) => entry.id === id);
  if (!item) throw new RuleError(label + " not found.", 404);
  return item;
}

function finish(account: Account, task: Task, day: string, at: string) {
  const previous = effectiveStatus(account, task, day);
  if (previous === "done") return;
  if (previous === "removed") throw new RuleError("Restore this task before completing it.");
  account.completions.push({ id: uid(), taskId: task.id, name: task.name, previous, day, at });
  task.status = "done";
}

export function apply(
  account: Account, command: Command, requestId: string, templates: readonly string[],
  at = timestamp(), random = Math.random,
) {
  const fingerprint = JSON.stringify(command.kind === "task-image" ? {
    kind: command.kind, taskId: command.taskId, hasImage: command.src !== null,
  } : command);
  const previous = account.requests[requestId];
  if (previous) {
    if (fingerprint !== previous || (command.kind === "task-image" && command.src !== null &&
        account.images?.[requestId] !== command.src)) throw new RuleError("This request was already used.");
    return;
  }
  const day = dateKey(account.zone, at);

  switch (command.kind) {
    case "zone": {
      account.zone = command.zone;
      const toDay = accountCalendar(account.zone);
      for (const row of account.completions) row.day = toDay(row.at);
      break;
    }
    case "deck-create": {
      const deck = { id: uid(), name: command.name, size: 3 };
      account.decks.push(deck);
      account.deckId = deck.id;
      break;
    }
    case "deck-select":
      account.deckId = requireItem(account.decks, command.deckId, "Deck").id;
      break;
    case "deck-update": {
      const deck = requireItem(account.decks, command.deckId, "Deck");
      Object.assign(deck, { name: command.name, size: command.size });
      break;
    }
    case "deck-delete": {
      const deck = requireItem(account.decks, command.deckId, "Deck");
      if (account.packs.some((pack) => pack.deckId === deck.id && !pack.endedAt)) {
        throw new RuleError("Finish this open pack before deleting the deck.");
      }
      account.decks = account.decks.filter((item) => item.id !== deck.id);
      account.tasks = account.tasks.filter((task) => task.deckId !== deck.id);
      if (!account.decks.length) account.decks = createAccount(account.zone).decks;
      if (account.deckId === deck.id) account.deckId = account.decks[0].id;
      break;
    }
    case "task-create":
    case "task-batch": {
      const deck = requireItem(account.decks, command.deckId, "Deck");
      if (!templates.length) throw new RuleError("The card catalog is unavailable.", 503);
      const names = command.kind === "task-create" ? [command.name] : command.names;
      const target = command.kind === "task-batch" && command.replaceTaskId
        ? account.tasks.find((task) => task.id === command.replaceTaskId && task.deckId === deck.id && task.status !== "removed")
        : undefined;
      if (command.kind === "task-batch" && command.replaceTaskId && !target) throw new RuleError("Task not found.", 404);
      const added = (target ? names.slice(1) : names).map((name): Task => ({
        id: uid(), deckId: deck.id, name, weight: 1, template: templates[Math.floor(random() * templates.length)],
        daily: false, paused: false, status: "ready",
      }));
      if (target) {
        target.name = names[0];
        account.tasks.splice(account.tasks.indexOf(target) + 1, 0, ...added);
      } else account.tasks.push(...added);
      break;
    }
    case "task-weight":
    case "task-shuffle":
    case "task-image": {
      const task = requireItem(account.tasks, command.taskId, "Task");
      if (task.status === "removed") throw new RuleError("Restore this task before editing it.");
      if (command.kind === "task-weight") task.weight = command.weight;
      if (command.kind === "task-shuffle") {
        if (command.direction && templates.length) {
          const index = templates.indexOf(task.template);
          const next = index === -1 ? (command.direction === 1 ? 0 : templates.length - 1)
            : (index + command.direction + templates.length) % templates.length;
          task.template = templates[next];
        } else {
          const options = templates.filter((template) => template !== task.template);
          if (options.length) task.template = options[Math.floor(random() * options.length)];
        }
      }
      if (command.kind === "task-image") {
        if (command.src === null) delete task.imageId;
        else {
          (account.images ??= {})[requestId] = command.src;
          task.imageId = requestId;
        }
      }
      break;
    }
    case "task-edit": {
      const task = requireItem(account.tasks, command.taskId, "Task");
      if (task.status === "removed") throw new RuleError("Restore this task before editing it.");
      const status = effectiveStatus(account, task, day);
      const completedToday = account.completions.some((row) => row.taskId === task.id && row.day === day && !row.undone);
      Object.assign(task, { name: command.name, weight: command.weight, paused: command.paused, daily: command.daily });
      task.status = command.daily && status === "ready" && completedToday ? "done" : status;
      break;
    }
    case "task-remove":
    case "task-restore":
    case "task-return":
    case "task-done": {
      const task = requireItem(account.tasks, command.taskId, "Task");
      if (command.kind === "task-remove") task.status = "removed";
      if (command.kind === "task-restore" && ["removed", "done"].includes(task.status)) {
        const doneToday = account.completions.some((row) => row.taskId === task.id && row.day === day && !row.undone);
        task.status = task.daily && doneToday ? "done" : "ready";
        task.paused = false;
      }
      if (command.kind === "task-return" && task.status === "in progress") task.status = "ready";
      if (command.kind === "task-done") finish(account, task, day, at);
      break;
    }
    case "undo": {
      const row = requireItem(account.completions, command.completionId, "Completion");
      if (row.undone) break;
      const task = requireItem(account.tasks, row.taskId, "Task");
      const latest = account.completions.findLast((item) => item.taskId === task.id && !item.undone);
      if (latest?.id !== row.id || task.status !== "done") {
        throw new RuleError("This task has changed since that completion.");
      }
      task.status = row.previous;
      row.undone = true;
      break;
    }
    case "open": {
      const deck = requireItem(account.decks, command.deckId, "Deck");
      if (account.packs.some((pack) => pack.deckId === deck.id && !pack.endedAt)) break;
      const selected = draw(account.tasks.filter((task) => task.deckId === deck.id && isEligible(task)), deck.size, random);
      if (!selected.length) throw new RuleError("Add or resume a task with a weight above 0 to open a pack.");
      const cards = selected.map(({ id, name, weight, template, imageId }, index) =>
        ({ id: uid(), taskId: id, name, weight, template, imageId, revealed: index === 0 && command.revealFirst === true }));
      account.packs.push({ id: uid(), deckId: deck.id, deckName: deck.name, openedAt: at, endless: command.endless === true, cards });
      break;
    }
    case "finish-pack": {
      const pack = account.packs.find((item) => item.id === command.packId && item.deckId === command.deckId);
      if (!pack || pack.endedAt) break;
      pack.cards = pack.cards.filter((card) => card.outcome);
      if (pack.cards.length) pack.endedAt = at;
      else account.packs = account.packs.filter((item) => item.id !== pack.id);
      break;
    }
    case "reveal":
    case "handle": {
      const pack = requireItem(account.packs, command.packId, "Pack");
      if (pack.deckId !== command.deckId) throw new RuleError("Pack not found.", 404);
      const card = requireItem(pack.cards, command.cardId, "Card");
      if (command.kind === "reveal" && card.revealed) break;
      if (command.kind === "handle" && card.outcome === command.outcome) break;
      if (pack.endedAt || pack.cards.find((item) => !item.outcome)?.id !== card.id) {
        throw new RuleError("The current card has changed. Refresh the deck and try again.");
      }
      if (command.kind === "reveal") {
        card.revealed = true;
        break;
      }
      if (!card.revealed) throw new RuleError("Reveal the card before choosing an action.");
      card.outcome = command.outcome;
      card.handledAt = at;
      card.handledOrder = account.revision + 1;
      if (pack.endless) {
        const [next] = draw(account.tasks.filter((task) => task.deckId === pack.deckId && isEligible(task)), 1, random);
        if (next) {
          const { id: taskId, name, weight, template, imageId } = next;
          pack.cards.push({ id: uid(), taskId, name, weight, template, imageId, revealed: false });
        }
      }
      if (pack.cards.every((item) => item.outcome)) pack.endedAt = at;
      break;
    }
  }

  account.requests[requestId] = fingerprint;
  account.revision += 1;
}
