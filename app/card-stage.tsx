"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import type { Outcome, View, VisibleCard } from "../lib/model";
import catalog from "../lib/catalog.json";

export const outcomeLabels: Record<Outcome, string> = {
  discarded: "Discarded", done: "Done", "in progress": "In progress",
};
export const FLIGHT_MS = 560;
const back = "/cards/47b29604b63ce97ded5373d545cf8c3a5cf03f37445ed2c3bd0a88f550a7899b.png";
const artLayouts = new Map(catalog.map(({ id, subtype }) => [id, subtype]));

export function Art({ template, className = "" }: { template: string; className?: string }) {
  return <img className={"card-art " + className} src={"/cards/" + template + ".png"} alt="" draggable={false} />;
}

export function CardFace({ name, weight, template, imageUrl }: {
  name: string; weight: number; template: string; imageUrl?: string | null;
}) {
  return (
    <article className="face-card" data-layout={artLayouts.get(template)} aria-label={name + ", HP " + weight}>
      {imageUrl && <img className="task-image" src={imageUrl} alt="" draggable={false} />}
      <Art template={template} />
      <div className="card-title"><strong>{name}</strong><span>HP <b>{weight}</b></span></div>
    </article>
  );
}

function point(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== "mouse") return;
  const item = event.currentTarget;
  const rect = item.getBoundingClientRect();
  const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
  item.style.setProperty("--tilt-x", (0.5 - y) * 12 + "deg");
  item.style.setProperty("--tilt-y", (x - 0.5) * 15 + "deg");
}

function reset(event: PointerEvent<HTMLElement>) {
  for (const property of ["--tilt-x", "--tilt-y"]) {
    event.currentTarget.style.removeProperty(property);
  }
}

function Back({ className = "" }: { className?: string }) {
  return <img src={back} className={"back-art " + className} alt="" draggable={false} />;
}

export default function CardStage({
  active, eligible, size, busy, ended, leaving, autoFlip, rail, onOpen, onReveal, onHandle, onFinish,
}: {
  active: View["active"]; eligible: number; size: number; busy: boolean; ended: boolean; leaving: boolean;
  autoFlip: boolean; rail: RefObject<HTMLElement | null>;
  onOpen: () => void; onFinish: () => void; onReveal: (card: VisibleCard) => void;
  onHandle: (card: VisibleCard, outcome: Outcome) => void;
}) {
  const [pull, setPull] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [tearing, setTearing] = useState(false);
  const [swipe, setSwipe] = useState(0);
  const foilStart = useRef<number | null>(null);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const opening = useRef<number | null>(null);
  const control = useRef<HTMLButtonElement>(null);
  const face = useRef<HTMLDivElement>(null);
  const previous = useRef<string | undefined>(undefined);
  const card = active?.cards.find((item) => !item.outcome);
  const stageId = card ? card.id + "/" + card.revealed : undefined;
  const animatingFirst = autoFlip && Boolean(card?.revealed && active?.cards[0].id === card.id);

  useEffect(() => {
    if (busy || previous.current === stageId) return;
    if (card || ended) control.current?.focus({ preventScroll: true });
    previous.current = stageId;
  }, [busy, card, ended, stageId]);

  useEffect(() => () => { if (opening.current !== null) window.clearTimeout(opening.current); }, []);

  useEffect(() => {
    const item = face.current;
    if (!leaving || !item || typeof item.animate !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const from = item.getBoundingClientRect();
    const sidebar = rail.current;
    const details = sidebar?.querySelector(".rail-detail")?.getBoundingClientRect();
    const targets = ["row", "shortcut", "brand"] as const;
    const to = targets.flatMap((target) => {
      const element = sidebar?.querySelector('[data-card-destination="' + target + '"]');
      if (!element || !element.getClientRects().length || getComputedStyle(element).visibility !== "visible") return [];
      const rect = element.getBoundingClientRect();
      if (target === "row" && details && (rect.bottom > details.bottom || rect.top < details.top)) return [];
      return [rect];
    })[0];
    const x = (to ? to.left + to.width / 2 : 28) - (from.left + from.width / 2);
    const y = (to ? Math.min(window.innerHeight - 27, Math.max(27, to.top + to.height / 2)) : 30) - (from.top + from.height / 2);
    const animation = item.animate([
      { transform: "translate(0, 0) scale(1)", offset: 0 },
      { transform: "translate(" + x * .28 + "px, " + (y * .12 - 44) + "px) rotate(7deg) scale(.83)", offset: .3 },
      { transform: "translate(" + x + "px, " + y + "px) rotate(0deg) scale(.105)", offset: .91 },
      { transform: "translate(" + x + "px, " + y + "px) scale(.09)", opacity: 0 },
    ], { duration: FLIGHT_MS, easing: "cubic-bezier(.18,.65,.28,1)", fill: "forwards" });
    return () => animation.cancel();
  }, [leaving, rail]);

  function startOpen() {
    if (busy || tearing || !eligible) return;
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setTearing(true);
      opening.current = window.setTimeout(() => { setTearing(false); opening.current = null; }, 680);
    }
    onOpen();
  }

  function endPull(event: PointerEvent<HTMLDivElement>, canceled = false) {
    if (foilStart.current === null) return;
    const distance = event.clientX - foilStart.current;
    foilStart.current = null;
    setDragging(false);
    setPull(0);
    if (!canceled && distance >= 55) startOpen();
  }

  function endSwipe(event: PointerEvent<HTMLDivElement>, canceled = false) {
    const start = swipeStart.current;
    swipeStart.current = null;
    setSwipe(0);
    if (!start || canceled || !card || busy) return;
    const x = event.clientX - start.x;
    const y = event.clientY - start.y;
    if (Math.abs(x) >= 48 && Math.abs(x) > Math.abs(y) * 1.25) onHandle(card, x < 0 ? "discarded" : "done");
  }

  function shortcut(event: KeyboardEvent<HTMLElement>) {
    if (!card?.revealed || busy || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      onHandle(card, event.key === "ArrowLeft" ? "discarded" : "done");
    }
  }

  const count = active?.cards.length ?? size;
  const position = active && card ? active.cards.findIndex((item) => item.id === card.id) + 1 : 0;
  const cardsBehind = Math.min(Math.max(count - position, 0), 8);

  return (
    <section className={"stage" + (leaving ? " flight-active" : "")} aria-label="Pack opening" onKeyDown={shortcut}>
      <div className="spotlight">
        {card ? (
          <div className={"draw-stack" + (card.revealed ? " revealed" : "") + (animatingFirst ? " auto-reveal" : "")}
            key={active?.id}>
            <div className="stack-shadow" aria-hidden="true" />
            {Array.from({ length: cardsBehind }, (_, index) => {
              const depth = cardsBehind - index;
              return <Back className={"stack-layer depth-" + depth} key={depth} />;
            })}
            <div className={"flight-shell" + (leaving ? " leaving" : "")} ref={face} key={card.id}>
              <div className="card-offset" style={{ "--swipe": swipe + "px" } as CSSProperties}
                onPointerDown={(event) => {
                  if (!card.revealed || busy || event.pointerType === "mouse" || !event.isPrimary) return;
                  swipeStart.current = { x: event.clientX, y: event.clientY };
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => {
                  if (swipeStart.current) setSwipe((event.clientX - swipeStart.current.x) * .67);
                }}
                onPointerUp={(event) => endSwipe(event)}
                onPointerCancel={(event) => endSwipe(event, true)}
                onLostPointerCapture={(event) => { if (swipeStart.current) endSwipe(event, true); }}>
                <div className="card-pointer" onPointerMove={point} onPointerLeave={reset}>
                  {card.revealed && card.template ? (
                    <div className="flip-card">
                      <Back className="flip-back" />
                      <CardFace name={card.name!} weight={card.weight!} template={card.template} imageUrl={card.imageUrl} />
                    </div>
                  ) : <button ref={control} className="card-back" disabled={busy} onClick={() => onReveal(card)} aria-label="Reveal top card"><Back /></button>}
                </div>
              </div>
              {Math.abs(swipe) > 19 && <span className={"swipe-state" + (swipe > 0 ? " swipe-done" : "")}>{swipe > 0 ? "Mark done" : "Trash card"}</span>}
            </div>
          </div>
        ) : (
          <div className={"pack-scene" + (tearing ? " tearing" : "")} onPointerMove={point} onPointerLeave={reset}>
            <div className="pack-shadow" aria-hidden="true" />
            <div className={"wrapper" + (tearing ? " tearing" : "") + (dragging ? " pulling" : "")}
              style={{ "--pull": pull + "px", "--pull-angle": (pull * -.045) + "deg" } as CSSProperties}>
              <button className="wrapper-body" aria-label="Open task pack"
                disabled={busy || !eligible} onClick={startOpen}>
                <span className="pack-topline">TASK PICKER</span>
                <span className="pack-word">Aktive<span>✦</span></span>
                <span className="pack-sub">Draw what’s next</span>
                <span className="pack-orbit" aria-hidden="true" />
                <span className="pack-light" aria-hidden="true" />
                <span className="pack-footer">ENDLESS DRAW</span>
              </button>
              <div className="wrapper-strip" aria-hidden="true"
                onPointerDown={(event) => {
                  if (busy || !eligible || !event.isPrimary || event.button !== 0) return;
                  foilStart.current = event.clientX;
                  event.currentTarget.setPointerCapture(event.pointerId);
                  setDragging(true);
                }}
                onPointerMove={(event) => {
                  if (foilStart.current !== null) setPull(Math.min(126, Math.max(-8, event.clientX - foilStart.current)));
                }}
                onPointerUp={(event) => {
                  if (foilStart.current !== null && Math.abs(event.clientX - foilStart.current) < 5) startOpen();
                  endPull(event);
                }}
                onPointerCancel={(event) => endPull(event, true)}
                onLostPointerCapture={(event) => endPull(event, true)}><span>TEAR HERE</span><span>››</span></div>
            </div>
          </div>
        )}
      </div>
      <div className={"stage-controls" + (card?.revealed ? " revealed-controls" : "")}>
        {card?.revealed ? (
          <>
            <div className="card-actions">
              <button className="trash-action" ref={control} disabled={busy} onClick={() => onHandle(card, "discarded")}
                aria-label="Trash card" title="Trash card" aria-keyshortcuts="ArrowLeft" aria-describedby="discard-help"><span aria-hidden="true">×</span></button>
              <button className="done-action" disabled={busy} onClick={() => onHandle(card, "done")}
                aria-label="Mark done" title="Mark done" aria-keyshortcuts="ArrowRight"><span className="action-check" aria-hidden="true" /></button>
            </div>
            <span id="discard-help" className="sr-only">Trashing this card keeps the task in your deck.</span>
          </>
         ) : !card && (
          <>
            <button className="stage-text-button" ref={control} disabled={busy || !eligible} onClick={startOpen}>
              {ended ? "Open another pack" : "Tap to open"}
            </button>
            <p>{eligible ? "Tap the pack or pull the foil strip" : "Give a task a weight above 0 to open the pack"}</p>
          </>
        )}
      </div>
      {card && <button type="button" className="text-button end-session" disabled={busy} onClick={onFinish}>End session</button>}
    </section>
  );
}
