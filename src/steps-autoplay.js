/* Steps with autoplay: an accordion of steps (home "how it works") where one
   step is open at a time and the open one advances by itself, a progress bar
   showing the time left. The module manages state and the bar only; opening
   and closing are CSS keyed on .is-active. No dependencies, no GSAP; any number
   of roots per page.

   Markup (data-* contract):
     [data-steps]                    root; data-steps-ms="7000" = time per step
                                     in ms (default 7000)
       [data-steps-item] ×N          steps, in order (not those of a nested
                                     [data-steps])
         [data-steps-head]           optional, recommended: the step's header
                                     (title row); gets the button role below.
                                     Without it the whole item does, and then
                                     a form inside the step is hidden from
                                     screen readers (children of a button are
                                     presentational)
         [data-steps-bar]            the progress fill inside the step
       [data-steps-pic] ×N           optional: photos, same order as the steps
   The item with .is-active in markup starts active, else the first. Without JS
   nothing changes (Webflow puts .is-active on item 1, so it stays open).

   What the module sets:
     root    data-steps-ready        on init
             data-steps-reduced      while prefers-reduced-motion: reduce (no
                                     autoplay; followed live) — hide the bars'
                                     track with it if wanted
     item    .is-active on one
     head    role=button, tabindex=0, aria-expanded (on the item itself when it
             has no [data-steps-head])
     pic     .is-active on the active step's photo
     bar     inline transform-origin: left and transform: scaleX(0…1): the
             active bar fills linearly over the step's time, every other bar
             is scaleX(0); under reduced motion all bars are scaleX(0) and
             visibility: hidden. Give the bar no CSS transition on transform.

   Behaviour:
     Autoplay: each step runs data-steps-ms, then the next opens (last → first).
     A single step never advances.
     Click on a step, or Enter/Space on a focused head, opens it and restarts
     its count. Clicks on controls (input, button, a, select, textarea, label,
     contenteditable) inside the active step do nothing here, nor does the
     click that ends a text selection; keys pressed inside controls never
     reach the step. Keyboard focus landing on a control inside a closed step
     opens that step.
     Paused (the bar freezes, resumes where it was): while a mouse pointer is
     over one of the steps ([data-steps-item]; not the photos or the rest of
     the root; pointerType "mouse", touch and pen do not pause), while the
     root is off screen (IntersectionObserver), while the tab is hidden, and
     while focus inside the root is on a text field or came from the keyboard
     (:focus-visible) — typing an address must not be cut off by the next
     step (WCAG 2.2.2). When focus leaves a text field, the step's count
     restarts (time to press the button after picking a suggestion); a field
     keeps the pause while the window itself loses focus.

   Required CSS (Webflow side; class names are examples):
     .step-panel { display: grid; grid-template-rows: 0fr;
       transition: grid-template-rows .45s cubic-bezier(.22,1,.36,1); }
     .is-active > .step-panel { grid-template-rows: 1fr; }
     .step-panel > * { overflow: hidden; min-height: 0; }
     [data-steps-pic] { opacity: 0; transition: opacity .5s cubic-bezier(.22,1,.36,1); }
     [data-steps-pic].is-active { opacity: 1; }
*/

const sel = "[data-steps]";
const DEFAULT_MS = 7000;
const CONTROLS = "input, button, a[href], select, textarea, label, [contenteditable]:not([contenteditable='false'])";
const FIELDS = "input, select, textarea, [contenteditable]:not([contenteditable='false'])";

const own = (root, q) => Array.from(root.querySelectorAll(q)).filter((el) => el.closest(sel) === root);

function setup(root, win, doc) {
  const items = own(root, "[data-steps-item]");
  if (!items.length) return;
  const pics = own(root, "[data-steps-pic]");
  const bars = items.map((it) => own(root, "[data-steps-bar]").find((b) => it.contains(b)) || null);
  const heads = items.map((it) => own(root, "[data-steps-head]").find((h) => it.contains(h)) || it);
  root.setAttribute("data-steps-ready", "");

  const ms = () => {
    const v = Number(root.getAttribute("data-steps-ms"));
    return v > 0 ? v : DEFAULT_MS;
  };
  const reduce = typeof win.matchMedia === "function" ? win.matchMedia("(prefers-reduced-motion: reduce)") : null;
  const reduced = () => !!(reduce && reduce.matches);
  const raf = typeof win.requestAnimationFrame === "function" ? win.requestAnimationFrame.bind(win) : null;
  const caf = typeof win.cancelAnimationFrame === "function" ? win.cancelAnimationFrame.bind(win) : () => {};

  let idx = Math.max(0, items.findIndex((it) => it.classList.contains("is-active")));
  let elapsed = 0; // ms of the active step already run
  let last = null; // timestamp of the previous frame while running
  let frame = 0;
  const pause = { hover: false, offscreen: false, hidden: !!doc.hidden, field: false };

  function look() {
    const r = reduced();
    if (r) root.setAttribute("data-steps-reduced", "");
    else root.removeAttribute("data-steps-reduced");
    bars.forEach((b) => {
      if (!b) return;
      b.style.transformOrigin = "left";
      b.style.visibility = r ? "hidden" : "";
    });
  }

  function paint() {
    const r = reduced();
    bars.forEach((b, i) => {
      if (!b) return;
      const k = !r && i === idx ? Math.min(1, elapsed / ms()) : 0;
      b.style.transform = `scaleX(${k})`;
    });
  }

  function show(i) {
    idx = i;
    elapsed = 0;
    items.forEach((it, j) => {
      it.classList.toggle("is-active", j === i);
      heads[j].setAttribute("aria-expanded", String(j === i));
    });
    pics.forEach((p, j) => p.classList.toggle("is-active", j === i));
    paint();
  }

  const running = () => !!raf && items.length > 1 && !reduced() && !pause.hover && !pause.offscreen && !pause.hidden && !pause.field;

  function tick(ts) {
    frame = 0;
    if (!running()) return;
    if (last !== null) elapsed += Math.min(Math.max(ts - last, 0), 500);
    last = ts;
    if (elapsed >= ms()) show((idx + 1) % items.length);
    else paint();
    frame = raf(tick);
  }

  // Start or stop the loop to match the pause state; a resume starts timing
  // from its first frame, so paused time never counts.
  function sync() {
    if (running()) {
      if (!frame) {
        last = null;
        frame = raf(tick);
      }
    } else if (frame) {
      caf(frame);
      frame = 0;
    }
  }

  heads.forEach((h) => {
    h.setAttribute("role", "button");
    h.setAttribute("tabindex", "0");
  });
  look();
  show(idx);

  function pick(i) {
    show(i);
    last = null;
    sync();
  }

  root.addEventListener("click", (e) => {
    const t = e.target;
    const it = t && t.closest ? t.closest("[data-steps-item]") : null;
    const i = items.indexOf(it);
    if (i < 0) return;
    if (i === idx) {
      const c = t.closest(CONTROLS);
      if (c && c !== it && it.contains(c)) return;
      const s = win.getSelection ? win.getSelection() : null;
      if (s && !s.isCollapsed && s.anchorNode && it.contains(s.anchorNode)) return;
    }
    pick(i);
  });

  root.addEventListener("keydown", (e) => {
    const i = heads.indexOf(e.target);
    if (i < 0) return; // keys inside the step's own controls are theirs
    if (e.key !== "Enter" && e.key !== " " && e.key !== "Spacebar") return;
    e.preventDefault();
    pick(i);
  });

  root.addEventListener("pointerover", (e) => {
    if (e.pointerType !== "mouse") return;
    pause.hover = items.some((it) => it.contains(e.target));
    sync();
  });
  root.addEventListener("pointerleave", () => {
    pause.hover = false;
    sync();
  });

  const isField = (el) => !!(el && el.matches && el.matches(FIELDS));
  const keyFocus = (el) => {
    try {
      return !!(el && el.matches && el.matches(":focus-visible"));
    } catch {
      return false;
    }
  };
  let wasField = false;

  // Focus state from the element that has focus now (null: none in root).
  function focusState(el) {
    const inRoot = !!(el && el !== root && root.contains(el));
    const field = inRoot && isField(el);
    pause.field = field || (inRoot && keyFocus(el));
    if (wasField && !field && !pause.field) {
      elapsed = 0; // left a field: give the step its full time again
      paint();
    }
    wasField = field;
    sync();
  }

  root.addEventListener("focusin", (e) => {
    const t = e.target;
    const it = t && t.closest ? t.closest("[data-steps-item]") : null;
    const i = items.indexOf(it);
    if (i >= 0 && i !== idx && t !== heads[i]) show(i);
    focusState(t);
  });
  root.addEventListener("focusout", (e) => {
    if (e.relatedTarget) return focusState(e.relatedTarget);
    // No new target: focus went to nothing, or the window lost focus (the
    // field keeps it then). Decide once activeElement has settled.
    win.setTimeout(() => {
      if (doc.hasFocus && !doc.hasFocus() && root.contains(doc.activeElement)) return;
      focusState(doc.activeElement);
    }, 0);
  });

  doc.addEventListener("visibilitychange", () => {
    pause.hidden = !!doc.hidden;
    sync();
  });

  if (typeof win.IntersectionObserver === "function") {
    new win.IntersectionObserver((entries) => {
      const e = entries[entries.length - 1];
      if (!e) return;
      pause.offscreen = !e.isIntersecting;
      sync();
    }).observe(root);
  }

  reduce?.addEventListener?.("change", () => {
    look();
    elapsed = 0;
    paint();
    sync();
  });

  sync();
}

export function initStepsAutoplay(doc = document, win = window) {
  doc.querySelectorAll(`${sel}:not([data-steps-ready])`).forEach((r) => setup(r, win, doc));
}

if (typeof window !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => initStepsAutoplay());
  else initStepsAutoplay();
}
