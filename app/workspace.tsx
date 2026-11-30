"use client";

import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Switch from "@mui/material/Switch";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { isEligible, type Card, type Command, type Outcome, type Pack, type Task, type View, type VisibleCard } from "../lib/model";
import CardStage, { Art, CardFace, FLIGHT_MS, outcomeLabels } from "./card-stage";
import { prepareTaskImage } from "./task-image";
import { demoKey, loadPack, loadTaskPhoto, loadView, saveCommand } from "./data-client";

const theme = createTheme({
  palette: {
    mode: "dark", primary: { main: "#cec7ff", contrastText: "#161027" },
    background: { default: "#0c0b12", paper: "#181622" },
    text: { primary: "#f5f1ff", secondary: "#b5aec5" },
  },
  typography: { fontFamily: "inherit", button: { fontWeight: 720, textTransform: "none" } },
  shape: { borderRadius: 13 },
  components: {
    MuiButton: { defaultProps: { disableElevation: true }, styleOverrides: { root: { minHeight: 42, paddingInline: 17 } } },
    MuiDialog: { styleOverrides: { paper: { border: "1px solid #343042", backgroundImage: "none" } } },
  },
});

type Tab = "Today" | "In progress" | "Done today";
type DialogType = "settings" | "new" | "delete" | "task" | "history" | "signin";
type Pending = {
  command: Command; id: string; after?: (next: View) => string | void; animate?: boolean;
};
const tabs: Tab[] = ["Today", "In progress", "Done today"];

function CardRow({ card }: { card: Card }) {
  if (!card.outcome) return null;
  return (
    <li className="outcome-row">
      <Art template={card.template} className="thumb" />
      <div><strong>{card.name}</strong><span className={"outcome outcome-" + card.outcome.replace(" ", "-")}>{outcomeLabels[card.outcome]}</span></div>
    </li>
  );
}


export default function Workspace({ demo, accountControl, canSignIn = false }: {
  demo: boolean; accountControl?: ReactNode; canSignIn?: boolean;
}) {
  const [view, setView] = useState<View>();
  const [tab, setTab] = useState<Tab>("Today");
  const [dialog, setDialog] = useState<DialogType>();
  const [taskName, setTaskName] = useState("");
  const [selectedTaskId, setSelectedTaskId] = useState<string>();
  const [previewPhoto, setPreviewPhoto] = useState<{ id: string; src: string | null }>();
  const [deckName, setDeckName] = useState("");
  const [size, setSize] = useState("3");
  const [zone, setZone] = useState("");
  const [editing, setEditing] = useState<Task>();
  const [history, setHistory] = useState<Pack>();
  const [historyId, setHistoryId] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [autoFlip, setAutoFlip] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [suspendRailHover, setSuspendRailHover] = useState(false);
  const [tasksOpen, setTasksOpen] = useState(true);
  const [tasksHovered, setTasksHovered] = useState(false);
  const tasksVisible = tasksOpen || tasksHovered;
  const taskToggleLabel = tasksOpen ? "Collapse tasks" : tasksHovered ? "Pin tasks open" : "Show tasks";

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 621px)").matches;
    setNavOpen(desktop);
    setTasksOpen(desktop);
  }, []);
  const [importing, setImporting] = useState(false);
  const [finishedDeck, setFinishedDeck] = useState<string>();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState<Pending>();
  const inFlight = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const rail = useRef<HTMLElement>(null);
  const edgeStart = useRef<{ x: number; y: number } | null>(null);

  const merge = useCallback((next: View) => {
    setView((current) => current && current.revision > next.revision ? current : next);
  }, []);

  const refresh = useCallback(async (showError = false) => {
    if (inFlight.current) return;
    try {
      const next = await loadView(demo);
      if (!inFlight.current) merge(next);
      if (showError) setError("");
    } catch (cause) {
      if (showError) setError(cause instanceof Error ? cause.message : "Aktive could not load.");
    }
  }, [demo, merge]);

  useEffect(() => {
    void refresh(true);
    const onFocus = () => void refresh();
    const onStorage = (event: StorageEvent) => { if (demo && event.key === demoKey) onFocus(); };
    const interval = window.setInterval(() => { if (!document.hidden) onFocus(); }, 20000);
    window.addEventListener("focus", onFocus);
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [demo, refresh]);

  useEffect(() => {
    if (!historyId) return;
    let current = true;
    loadPack(demo, historyId).then((pack) => {
      if (current) setHistory(pack);
    }).catch((cause: unknown) => {
      if (current) setHistoryError(cause instanceof Error ? cause.message : "Could not load this pack.");
    });
    return () => { current = false; };
  }, [demo, historyId]);

  async function run(pending: Pending) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    setRetry(undefined);
    try {
      const next = await saveCommand(demo, pending.command, pending.id);
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const opening = pending.command.kind === "open" && Boolean(next.active?.cards[0].revealed);
      if (opening && !reduced) {
        setAutoFlip(true);
        await new Promise((resolve) => window.setTimeout(resolve, 625));
      }
      if (pending.animate) {
        setTab("Today");
        setLeaving(true);
        await new Promise((resolve) => window.setTimeout(resolve, reduced ? 100 : FLIGHT_MS));
      }
      merge(next);
      setMessage(pending.after?.(next) || "");
      if (opening && !reduced) await new Promise((resolve) => window.setTimeout(resolve, 920));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The change could not be saved.");
      setRetry(pending);
      if (pending.command.kind === "task-create") input.current?.focus();
    } finally {
      setLeaving(false);
      setBusy(false);
      inFlight.current = false;
    }
  }

  function submit(command: Command, after?: Pending["after"], animate?: boolean) {
    const previous = retry && JSON.stringify(retry.command) === JSON.stringify(command) ? retry.id : undefined;
    void run({ command, id: previous ?? globalThis.crypto.randomUUID(), after, animate });
  }

  const deck = view?.decks.find((item) => item.id === view.deckId);
  const tasks = view?.tasks.filter((task) => task.deckId === deck?.id) ?? [];
  const selectedTask = tasks.find((task) => task.id === selectedTaskId && task.status !== "removed");
  const photoId = selectedTask?.imageId;
  const selectedId = selectedTask?.id;

  useEffect(() => {
    if (!selectedId || !photoId) return;
    let current = true;
    loadTaskPhoto(demo, selectedId).then(({ src }) => {
      if (current) setPreviewPhoto({ id: photoId, src });
    }).catch(() => {
      if (current) setPreviewPhoto({ id: photoId, src: null });
    });
    return () => { current = false; };
  }, [demo, selectedId, photoId]);

  const ready = tasks.filter(isEligible).length;
  const handled = view?.today.flatMap((pack) => pack.cards) ?? [];
  const inProgress = handled.filter((card) => card.outcome === "in progress");
  const doneToday = handled.filter((card) => card.outcome === "done");
  const visibleLog = (tab === "In progress" ? inProgress : tab === "Done today" ? doneToday : handled).slice(-4).reverse();

  function capture(event: FormEvent) {
    event.preventDefault();
    if (!deck || !taskName.trim() || busy) return;
    const savedName = taskName;
    const names = savedName.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    submit({ kind: "task-batch", deckId: deck.id, names }, () => {
      setTaskName((current) => current === savedName ? "" : current);
      requestAnimationFrame(() => input.current?.focus());
      return names.length === 1 ? names[0] + " added to the deck." : names.length + " tasks added to the deck.";
    });
  }

  async function importImage(task: Task, file: File) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setImporting(true);
    setError("");
    setRetry(undefined);
    try {
      const src = await prepareTaskImage(file);
      inFlight.current = false;
      await run({ command: { kind: "task-image", taskId: task.id, src }, id: globalThis.crypto.randomUUID(),
        after: () => "Photo imported for " + task.name + "." });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not read this image.");
    } finally {
      inFlight.current = false;
      setBusy(false);
      setImporting(false);
    }
  }

  function reveal(card: VisibleCard) {
    if (!view?.active || !deck) return;
    const packId = view.active.id;
    submit({ kind: "reveal", deckId: deck.id, packId, cardId: card.id }, (next) => {
      const revealed = next.active?.cards.find((item) => item.id === card.id);
      return revealed?.name ? "Revealed " + revealed.name + "." : undefined;
    });
  }

  function handle(card: VisibleCard, outcome: Outcome) {
    if (!view?.active || !deck) return;
    const packId = view.active.id;
    submit({ kind: "handle", deckId: deck.id, packId, cardId: card.id, outcome }, (next) => {
      if (!next.active) setFinishedDeck(deck.id);
      setTab("Today");
      return card.name + ". " + outcomeLabels[outcome] + ".";
    }, true);
  }

  function openDialog(which: DialogType) {
    setDeckName(which === "new" ? "" : deck?.name ?? "");
    setSize(String(deck?.size ?? 3));
    setZone(view?.zone ?? "");
    setHistoryId("");
    setHistory(undefined);
    setHistoryError("");
    setDialog(which);
  }

  function editTask(task: Task) {
    setEditing({ ...task });
    setDialog("task");
  }

  function saveSettings(event: FormEvent) {
    event.preventDefault();
    if (dialog === "new") submit({ kind: "deck-create", name: deckName }, close);
    if (dialog === "settings" && deck) submit({ kind: "deck-update", deckId: deck.id, name: deckName, size: Number(size) }, close);
    if (dialog === "task" && editing) {
      const { id: taskId, name, weight, paused, daily } = editing;
      submit({ kind: "task-edit", taskId, name, weight, paused, daily }, close);
    }
  }

  function close() { setDialog(undefined); }

  const formDialog = dialog === "new" || dialog === "settings" || dialog === "task";
  const title = dialog === "signin" ? "Sign in" : dialog === "history" ? "Pack history" :
    dialog === "delete" ? "Delete this deck?" : dialog === "new" ? "New deck" : dialog === "task" ? "Edit task" : "Deck settings";

  return (
    <ThemeProvider theme={theme}>
      <aside id="workspace-nav" ref={rail} className={"rail" + (navOpen ? " rail-open" : "") + (suspendRailHover ? " rail-hover-suspended" : "")}
        onPointerLeave={() => setSuspendRailHover(false)} aria-label="Workspace navigation">
        <div className="rail-header">
          <button type="button" className="rail-brand" aria-label="Expand sidebar"
            aria-controls="workspace-nav" aria-expanded={navOpen} onClick={() => { if (window.innerWidth <= 620) setTasksOpen(false); setNavOpen(true); }}>
            <b data-card-destination="brand" aria-hidden="true">✦</b><span>Aktive</span>
          </button>
          {navOpen && <button type="button" className="rail-collapse" aria-label="Collapse sidebar" title="Collapse sidebar"
            onClick={(event) => {
              setSuspendRailHover(event.detail > 0);
              setNavOpen(false);
            }}><span aria-hidden="true" /></button>}
        </div>
        <nav>
          <button type="button" className="rail-link current" onClick={() => { setTab("Today"); if (window.innerWidth <= 620) setNavOpen(false); }} aria-label="Draw a task" title="Draw a task"><i aria-hidden="true">⌂</i><span>Draw a task</span></button>
          <button type="button" className="rail-link" onClick={() => { setTasksOpen(true); requestAnimationFrame(() => input.current?.focus()); if (window.innerWidth <= 620) setNavOpen(false); }} aria-label="Add tasks" title="Add tasks"><i aria-hidden="true">＋</i><span>Add tasks</span></button>
          <button type="button" className="rail-link" onClick={() => { openDialog("history"); setNavOpen(false); }} disabled={!view} aria-label="Pack history" title="Pack history"><i aria-hidden="true">◷</i><span>Pack history</span></button>
          <button type="button" className="rail-link" onClick={() => { openDialog("settings"); setNavOpen(false); }} disabled={!deck} aria-label="Deck settings" title="Deck settings"><i aria-hidden="true">⚙</i><span>Deck settings</span></button>
        </nav>
        <button type="button" className="rail-link rail-log-shortcut" aria-label="Open task log" title="Task log"
          onClick={() => {
            setNavOpen(true);
            requestAnimationFrame(() => rail.current?.querySelector<HTMLElement>("#task-log-heading")?.focus());
          }}>
          <i data-card-destination="shortcut" aria-hidden="true">▤</i>
        </button>
        <div className="rail-detail">
          <section className="rail-decks" aria-labelledby="decks-heading">
            <div className="rail-section-heading">
              <h2 id="decks-heading">My decks</h2>
              <button type="button" className="rail-create" aria-label="New deck" title="New deck" disabled={!view || busy}
                onClick={() => openDialog("new")}>＋</button>
            </div>
            <ul className="deck-list">
              {view?.decks.map((item) => (
                <li key={item.id}>
                  <button type="button" className="deck-link" aria-current={item.id === deck?.id ? "true" : undefined}
                    title={item.name} disabled={busy} onClick={() => {
                      if (item.id !== deck?.id) submit({ kind: "deck-select", deckId: item.id });
                    }}>
                    <span className="deck-icon-stack" aria-hidden="true" /><span>{item.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <section className="activity rail-log" aria-labelledby="task-log-heading">
            <div className="rail-section-heading">
              <h2 id="task-log-heading" tabIndex={-1}>Task log</h2>
            </div>
            <div className="tabs" aria-label="Task log filter">
              {tabs.map((item) => <button type="button" className={tab === item ? "selected" : ""} aria-pressed={tab === item}
                key={item} onClick={() => setTab(item)}>{item}</button>)}
            </div>
            <div className="activity-content">
              <span className="log-drop" data-card-destination="row" aria-hidden="true" />
              {visibleLog.length ? (
                <ol className="recent-cards">{visibleLog.map((card) => <CardRow key={card.id} card={card} />)}</ol>
              ) : <p className="log-empty">{
                tab === "In progress" ? "No cards set aside yet." :
                tab === "Done today" ? "No cards marked done yet." : "Opened cards will land here."
              }</p>}
            </div>
          </section>
        </div>
        <div className="rail-account">
          {accountControl ? <div className="rail-profile">{accountControl}<span>Account</span></div>
            : canSignIn ? <a href="/sign-in" className="rail-link" aria-label="Sign in" title="Sign in"><i aria-hidden="true">◎</i><span>Sign in</span></a>
            : <button type="button" className="rail-link" aria-label="Sign in" title="Sign in" onClick={() => { openDialog("signin"); setNavOpen(false); }}><i aria-hidden="true">◎</i><span>Sign in</span></button>}
        </div>
      </aside>
      {navOpen && <button className="rail-scrim" type="button" aria-label="Close sidebar" onClick={() => setNavOpen(false)} />}

      {tasksOpen && <button className="tasks-scrim" type="button" aria-label="Close tasks" onClick={() => setTasksOpen(false)} />}
      {!navOpen && !tasksOpen && (["left", "right"] as const).map((side) => (
        <div key={side} className={"swipe-edge swipe-edge-" + side} aria-hidden="true"
          onPointerDown={(event) => {
            if (event.pointerType !== "touch" || !event.isPrimary) return;
            edgeStart.current = { x: event.clientX, y: event.clientY };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerCancel={() => { edgeStart.current = null; }}
          onPointerUp={(event) => {
            const start = edgeStart.current;
            edgeStart.current = null;
            if (!start) return;
            const distance = (event.clientX - start.x) * (side === "left" ? 1 : -1);
            if (distance < 45 || distance < 1.3 * Math.abs(event.clientY - start.y)) return;
            if (side === "left") setNavOpen(true);
            else setTasksOpen(true);
          }} />
      ))}
      <main className="workspace">
        <h1 className="sr-only">Draw a task</h1>
        <div role="status" aria-live="polite" className="sr-only">{message}</div>
        <div className={"workspace-grid" + (tasksVisible ? "" : " tasks-collapsed")}>
          <CardStage active={view?.active} size={deck?.size ?? 3} eligible={ready} busy={busy || !deck}
            ended={Boolean(deck && finishedDeck === deck.id)} leaving={leaving} autoFlip={autoFlip} rail={rail}
            onOpen={() => { if (deck) submit({ kind: "open", deckId: deck.id, revealFirst: true, endless: true }, (next) => {
              setFinishedDeck(undefined);
              return next.active?.cards[0].name ? "Revealed " + next.active.cards[0].name + "." : "Pack opened.";
            }); }}
            onReveal={reveal} onHandle={handle} onFinish={() => {
              if (deck && view?.active) submit({ kind: "finish-pack", deckId: deck.id, packId: view.active.id }, () => {
                setFinishedDeck(deck.id);
                return "Session ended.";
              });
            }} />

          <aside className="workbench" aria-label="Task editor"
            onPointerEnter={(event) => {
              if (event.pointerType === "mouse" && window.matchMedia("(min-width: 621px) and (hover: hover)").matches) {
                setTasksHovered(true);
              }
            }}
            onPointerLeave={() => setTasksHovered(false)}>
            <div className="task-panel-heading">
              <button type="button" className="rail-collapse task-panel-toggle"
                aria-label={taskToggleLabel} aria-expanded={tasksVisible}
                aria-controls="task-editor-content" title={taskToggleLabel}
                onClick={() => {
                  if (!tasksOpen && window.innerWidth <= 620) setNavOpen(false);
                  if (tasksOpen) setTasksHovered(false);
                  setTasksOpen(!tasksOpen);
                }}><span aria-hidden="true" /></button>
              {tasksVisible && <h2 id="tasks-heading">Tasks</h2>}
            </div>
            <section id="task-editor-content" className="task-panel" aria-labelledby="tasks-heading" hidden={!tasksVisible}>
              <div className="task-scroll">
              {error && !dialog && <Alert severity="error" className="save-alert" action={
                retry ? <Button onClick={() => void run(retry)}>Retry</Button> : <Button onClick={() => void refresh(true)}>Reload</Button>
              }>{error}</Alert>}
              <ul className="quick-tasks">
                {tasks.filter((task) => task.status !== "removed").map((task) => (
                  <li key={task.id} className={task.id === selectedTaskId ? "selected-task" : undefined}
                    onClick={() => setSelectedTaskId(task.id)}>
                    <input className="quick-name" key={task.name} defaultValue={task.name} maxLength={140}
                      aria-label={"Task name: " + task.name} title={task.paused ? "Paused task" : task.name}
                      onFocus={() => setSelectedTaskId(task.id)}
                      onBlur={(event) => {
                        const field = event.currentTarget;
                        const name = field.value.trim();
                        if (!name) field.value = task.name;
                        else if (name !== task.name) submit({ kind: "task-batch", deckId: task.deckId, replaceTaskId: task.id, names: [name] });
                      }}
                      onKeyDown={(event) => {
                        if (event.nativeEvent.isComposing) return;
                        if (event.key === "Escape") {
                          event.currentTarget.value = task.name;
                          event.currentTarget.blur();
                        }
                        if (event.key === "Enter") {
                          event.preventDefault();
                          const next = event.currentTarget.closest("li")?.nextElementSibling?.querySelector<HTMLInputElement>(".quick-name");
                          (next ?? input.current)?.focus();
                        }
                      }}
                      onPaste={(event) => {
                        const paste = event.clipboardData.getData("text/plain");
                        const names = paste.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
                        if (names.length < 2) return;
                        event.preventDefault();
                        submit({ kind: "task-batch", deckId: task.deckId, replaceTaskId: task.id, names });
                      }} />
                    <input type="text" inputMode="numeric" maxLength={3} className="weight-input"
                      aria-label={"Weight for " + task.name} title="Weight from 0 to 999" defaultValue={task.weight} key={task.weight} disabled={busy}
                      onFocus={(event) => event.currentTarget.select()}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") event.currentTarget.blur();
                        if (event.key === "Escape") { event.currentTarget.value = String(task.weight); event.currentTarget.blur(); }
                      }}
                      onBlur={(event) => {
                        const field = event.currentTarget;
                        if (!/^[0-9]{1,3}$/.test(field.value)) { field.value = String(task.weight); return; }
                        const weight = Number(field.value);
                        field.value = String(weight);
                        if (weight !== task.weight) submit({ kind: "task-weight", taskId: task.id, weight });
                      }} />

                  </li>
                ))}
              </ul>
              <form className="capture" onSubmit={capture}>
                <label htmlFor="task-name" className="sr-only">Add a task or paste a list</label>
                <textarea id="task-name" name="task" placeholder="Add a task or paste a list…" value={taskName}
                  rows={Math.min(4, taskName.split("\n").length)} ref={input} maxLength={7100}
                  onChange={(event) => setTaskName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }} />
                <button type="submit" className="add-button" disabled={!deck || busy || !taskName.trim()} aria-label="Add tasks" title="Add tasks">＋</button>
              </form>
              {(!tasks.length || tasks.every((task) => task.status === "removed")) && <p className="quick-empty">{view ? "Add one task per line." : "Loading tasks…"}</p>}
              {tasks.some((task) => task.status === "removed") && <details className="removed-tasks">
                <summary>Removed tasks</summary>
                {tasks.filter((task) => task.status === "removed").map((task) => <div key={task.id}><span>{task.name}</span><Button size="small"
                  disabled={busy} onClick={() => submit({ kind: "task-restore", taskId: task.id })}>Restore</Button></div>)}
              </details>}
              </div>
              {selectedTask && (
                <section className="task-preview" aria-labelledby="task-preview-heading">
                  <div className="task-preview-heading">
                    <div className="task-preview-caption">
                      <h3 id="task-preview-heading">Card preview</h3>
                      <p className="task-preview-name">{selectedTask.name}</p>
                    </div>
                    <button type="button" className="text-button" onClick={() => editTask(selectedTask)}>Edit task</button>
                  </div>
                  <div className="task-preview-actions">
                    <label className="preview-action preview-photo">
                      <span className="photo-icon" aria-hidden="true" />
                      <span>{selectedTask.imageId ? "Replace photo" : "Import photo"}</span>
                      <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp"
                        aria-label={selectedTask.imageId ? "Replace card photo" : "Import card photo"} disabled={busy || importing}
                        onChange={(event) => {
                          const file = event.currentTarget.files?.[0];
                          event.currentTarget.value = "";
                          if (file) void importImage(selectedTask, file);
                        }} />
                    </label>
                    <div className="preview-style-controls" role="group" aria-label="Card style">
                      <button type="button" className="preview-action preview-shuffle preview-step" aria-label="Previous style"
                        title="Previous style" disabled={busy} onClick={() => submit({ kind: "task-shuffle", taskId: selectedTask.id, direction: -1 })}>
                        <span className="style-chevron" aria-hidden="true" />
                      </button>
                      <button type="button" className="preview-action preview-shuffle" disabled={busy}
                        onClick={() => submit({ kind: "task-shuffle", taskId: selectedTask.id })}>
                        <span className="shuffle-icon" aria-hidden="true" />Shuffle style
                      </button>
                      <button type="button" className="preview-action preview-shuffle preview-step next-style" aria-label="Next style"
                        title="Next style" disabled={busy} onClick={() => submit({ kind: "task-shuffle", taskId: selectedTask.id, direction: 1 })}>
                        <span className="style-chevron" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <div className="task-preview-face">
                    <CardFace {...selectedTask} imageUrl={photoId && previewPhoto?.id === photoId ? previewPhoto.src : null} />
                  </div>
                </section>
              )}
            </section>


          </aside>
        </div>
      </main>

      <Dialog open={Boolean(dialog)} onClose={() => { if (!busy) close(); }} fullWidth maxWidth="sm" aria-labelledby="dialog-title">
        <form onSubmit={saveSettings}>
          <DialogTitle id="dialog-title">{title}</DialogTitle>
          <DialogContent dividers className="dialog-content">
            {error && <Alert severity="error" action={retry && <Button type="button" onClick={() => void run(retry)}>Retry</Button>}>{error}</Alert>}
            {(dialog === "new" || dialog === "settings") && (
              <TextField autoFocus required label="Deck name" value={deckName} onChange={(event) => setDeckName(event.target.value)} slotProps={{ htmlInput: { maxLength: 60 } }} fullWidth />
            )}
            {dialog === "settings" && <>
              {view && deck && <TextField select label="Active deck" value={deck.id} disabled={busy} fullWidth
                onChange={(event) => submit({ kind: "deck-select", deckId: event.target.value }, (next) => {
                  const selected = next.decks.find((item) => item.id === next.deckId);
                  if (selected) { setDeckName(selected.name); setSize(String(selected.size)); }
                })}>
                {view.decks.map((item) => <MenuItem key={item.id} value={item.id}>{item.name}</MenuItem>)}
              </TextField>}
              <TextField select label="Starting stack size" value={size} onChange={(event) => setSize(event.target.value)} fullWidth>
                {Array.from({ length: 9 }, (_, index) => <MenuItem value={String(index + 1)} key={index}>{index + 1}</MenuItem>)}
              </TextField>
              <div className="timezone-row">
                <TextField label="Account time zone" value={zone} onChange={(event) => setZone(event.target.value)}
                  slotProps={{ htmlInput: { maxLength: 100 } }} fullWidth />
                <Button type="button" disabled={busy || zone === view?.zone || !zone.trim()} onClick={() =>
                  submit({ kind: "zone", zone: zone.trim() }, (next) => { setZone(next.zone); return "Time zone saved."; })
                }>Save time zone</Button>
              </div>
              <div className="deck-settings-actions">
                <Button type="button" disabled={busy} onClick={() => openDialog("new")}>New deck</Button>
                <Button type="button" color="error" disabled={busy} onClick={() => openDialog("delete")}>Delete deck</Button>
              </div>
            </>}
            {dialog === "task" && editing && <>
              <TextField autoFocus required label="Task name" value={editing.name}
                onChange={(event) => setEditing({ ...editing, name: event.target.value })} slotProps={{ htmlInput: { maxLength: 140 } }} fullWidth />
              <TextField required label="Weight (HP)" type="number" value={editing.weight}
                onChange={(event) => setEditing({ ...editing, weight: Number(event.target.value) })}
                slotProps={{ htmlInput: { min: 0, max: 999, step: 1, inputMode: "numeric" } }} fullWidth />
              <FormControlLabel label="Pause task" control={<Switch checked={editing.paused} onChange={(_, paused) => setEditing({ ...editing, paused })} />} />
              {editing.imageId && <Button type="button" disabled={busy} onClick={() => submit({ kind: "task-image", taskId: editing.id, src: null }, () => {
                setEditing({ ...editing, imageId: undefined });
                return "Card photo removed.";
              })}>Remove photo</Button>}
              <Button color="error" type="button" disabled={busy} onClick={() => submit({ kind: "task-remove", taskId: editing.id }, close)}>Remove task</Button>
            </>}
            {dialog === "signin" && <p>Sign-in is unavailable in this preview. You can keep using your deck as a guest on this device.</p>}
            {dialog === "delete" && <p>Delete <strong>{deck?.name}</strong> and its task list? Completed packs stay in history.</p>}
            {dialog === "history" && <>
              {historyId ? <>
                <Button type="button" onClick={() => { setHistoryId(""); setHistory(undefined); setHistoryError(""); }}>Back to history</Button>
                {history ? <div><h3>{history.deckName} · {history.endedAt && new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: view?.zone }).format(new Date(history.endedAt))}</h3>
                  <ol className="history-cards">{history.cards.map((card) => <CardRow key={card.id} card={card} />)}</ol></div>
                  : <p>{historyError || "Loading pack…"}</p>}
              </> : view?.history.length ? <ul className="history-packs">{view.history.map((pack) =>
                <li key={pack.id}><Button type="button" fullWidth onClick={() => { setHistoryId(pack.id); setHistory(undefined); setHistoryError(""); }}>
                  <span>{pack.deckName}</span><span>{new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: view.zone }).format(new Date(pack.endedAt!))}</span>
                </Button></li>
              )}</ul> : <p>Completed packs appear here.</p>}
            </>}
          </DialogContent>
          <DialogActions>
            <Button type="button" onClick={close} disabled={busy}>{formDialog || dialog === "delete" ? "Cancel" : "Close"}</Button>
            {formDialog && <Button type="submit" variant="contained" disabled={busy}>{dialog === "new" ? "Create deck" : "Save changes"}</Button>}
            {dialog === "delete" && deck && <Button type="button" color="error" variant="contained" disabled={busy}
              onClick={() => submit({ kind: "deck-delete", deckId: deck.id }, close)}>Delete deck</Button>}
          </DialogActions>
        </form>
      </Dialog>
    </ThemeProvider>
  );
}
