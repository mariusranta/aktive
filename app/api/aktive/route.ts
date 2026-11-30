import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import catalog from "../../../lib/catalog.json";
import { authConfigured } from "../../../lib/config";
import { apply, completedPack, project, RuleError, taskPhoto, type Account } from "../../../lib/model";
import { accountTransaction } from "../../../lib/store";
import { parseCommand, validId } from "../../../lib/validation";

export const runtime = "nodejs";
const templates = catalog.map(({ id }) => id);
const noStore = { "Cache-Control": "private, no-store" };

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: noStore });
}

async function requestAccount<T>(request: Request, operation: (account: Account) => T) {
  try {
    if (!authConfigured()) throw new RuleError("Sign-in is not configured.", 503);
    const { userId } = await auth();
    if (!userId) throw new RuleError("Sign in to access your decks.", 401);
    let zone = "UTC";
    try {
      zone = new Intl.DateTimeFormat("en", {
        timeZone: request.headers.get("x-aktive-time-zone") || "UTC",
      }).resolvedOptions().timeZone;
    } catch { /* Use UTC for an unsupported browser zone. */ }
    return json(await accountTransaction(userId, zone, operation));
  } catch (error) {
    if (error instanceof RuleError) return json({ error: error.message }, error.status);
    console.error("Aktive request failed.", error instanceof Error ? error.name : "Unknown error");
    return json({ error: "Aktive could not reach your saved data. Try again." }, 500);
  }
}

export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const pack = params.get("pack");
  const task = params.get("task");
  return requestAccount(request, (account) => {
    if (pack) return completedPack(account, validId(pack));
    if (task) return taskPhoto(account, validId(task));
    return project(account);
  });
}

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return json({ error: "Send updates from Aktive." }, 403);
  }
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return json({ error: "Expected a JSON command." }, 415);
  }
  const raw = await request.text();
  if (raw.length > 182000) return json({ error: "Command is too large." }, 413);
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
    if (!body || typeof body !== "object") throw new Error();
  } catch { return json({ error: "Invalid JSON command." }, 400); }
  return requestAccount(request, (account) => {
    apply(account, parseCommand(body.command), validId(body.requestId), templates);
    return project(account);
  });
}
