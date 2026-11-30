import catalog from "../lib/catalog.json";
import { apply, completedPack, createAccount, project, taskPhoto, type Account, type Command, type Pack, type View } from "../lib/model";
import { parseCommand } from "../lib/validation";

export const demoKey = "aktive:workspace:v1";
const templates = catalog.map(({ id }) => id);
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function demoAccount(): Account {
  const saved = localStorage.getItem(demoKey);
  if (saved) return JSON.parse(saved) as Account;
  const account = createAccount(browserZone());
  localStorage.setItem(demoKey, JSON.stringify(account));
  return account;
}

async function api<T>(query = "", body?: { command: Command; requestId: string }): Promise<T> {
  const response = await fetch("/api/aktive" + query, {
    cache: "no-store",
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", "X-Aktive-Time-Zone": browserZone() },
    body: body && JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "The request could not be saved.");
  return result as T;
}

export async function loadView(demo: boolean) {
  return demo ? project(demoAccount()) : api<View>();
}

export async function loadTaskPhoto(demo: boolean, id: string) {
  return demo ? taskPhoto(demoAccount(), id) : api<{ src: string | null }>("?task=" + encodeURIComponent(id));
}

export async function loadPack(demo: boolean, id: string) {
  return demo ? completedPack(demoAccount(), id) : api<Pack>("?pack=" + encodeURIComponent(id));
}

export async function saveCommand(demo: boolean, command: Command, requestId: string) {
  if (!demo) return api<View>("", { command, requestId });
  const save = () => {
    const account = demoAccount();
    apply(account, parseCommand(command), requestId, templates);
    localStorage.setItem(demoKey, JSON.stringify(account));
    return project(account);
  };
  return navigator.locks ? navigator.locks.request(demoKey, save) : save();
}
