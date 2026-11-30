import { RuleError, type Command, type Outcome } from "./model.ts";

const idPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export function validId(value: unknown): string {
  if (typeof value !== "string" || !idPattern.test(value)) throw new RuleError("Invalid identifier.", 400);
  return value;
}

function name(value: unknown, maximum: number) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum) {
    throw new RuleError("Enter a name up to " + maximum + " characters.", 400);
  }
  return value.trim();
}

function number(value: unknown, max: number, min = 1) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new RuleError("Enter a whole number from " + min + " to " + max + ".", 400);
  }
  return value;
}

function bool(value: unknown) {
  if (typeof value !== "boolean") throw new RuleError("Invalid task settings.", 400);
  return value;
}

function timeZone(value: unknown) {
  if (typeof value !== "string" || value.length > 100) throw new RuleError("Invalid time zone.", 400);
  try { return new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions().timeZone; }
  catch { throw new RuleError("Enter a valid time zone, such as Europe/Helsinki.", 400); }
}

export function parseCommand(value: unknown): Command {
  if (!value || typeof value !== "object") throw new RuleError("Expected a command.", 400);
  const command = value as Record<string, unknown>;
  const { kind } = command;
  switch (kind) {
    case "zone": return { kind, zone: timeZone(command.zone) };
    case "deck-create": return { kind, name: name(command.name, 60) };
    case "deck-select":
    case "deck-delete":
      return { kind, deckId: validId(command.deckId) };
    case "open":
      return { kind, deckId: validId(command.deckId), revealFirst: command.revealFirst === true, endless: command.endless === true };
    case "finish-pack":
      return { kind, deckId: validId(command.deckId), packId: validId(command.packId) };
    case "deck-update":
      return { kind, deckId: validId(command.deckId), name: name(command.name, 60), size: number(command.size, 9) };
    case "task-create":
      return { kind, deckId: validId(command.deckId), name: name(command.name, 140) };
    case "task-batch":
      if (!Array.isArray(command.names) || command.names.length < 1 || command.names.length > 50) {
        throw new RuleError("Add up to 50 tasks at a time.", 400);
      }
      return { kind, deckId: validId(command.deckId), names: command.names.map((item) => name(item, 140)),
        replaceTaskId: command.replaceTaskId === undefined ? undefined : validId(command.replaceTaskId) };
    case "task-weight":
      return { kind, taskId: validId(command.taskId), weight: number(command.weight, 999, 0) };
    case "task-shuffle": {
      const direction = command.direction;
      if (direction !== undefined && direction !== -1 && direction !== 1) throw new RuleError("Invalid style direction.", 400);
      return { kind, taskId: validId(command.taskId), direction };
    }
    case "task-image": {
      const src = command.src;
      if (src !== null && (typeof src !== "string" || src.length > 180000 ||
          !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(src))) {
        throw new RuleError("Choose a supported image.", 400);
      }
      return { kind, taskId: validId(command.taskId), src };
    }
    case "task-edit":
      return {
        kind, taskId: validId(command.taskId), name: name(command.name, 140), weight: number(command.weight, 999, 0),
        daily: bool(command.daily), paused: bool(command.paused),
      };
    case "task-remove":
    case "task-restore":
    case "task-return":
    case "task-done":
      return { kind, taskId: validId(command.taskId) };
    case "undo": return { kind, completionId: validId(command.completionId) };
    case "reveal":
    case "handle": {
      const ids = { deckId: validId(command.deckId), packId: validId(command.packId), cardId: validId(command.cardId) };
      if (kind === "reveal") return { kind, ...ids };
      const outcome = command.outcome as Outcome;
      if (!["discarded", "done", "in progress"].includes(outcome)) throw new RuleError("Invalid outcome.", 400);
      return { kind, ...ids, outcome };
    }
    default: throw new RuleError("Unknown command.", 400);
  }
}
