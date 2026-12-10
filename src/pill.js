/* Sliding pill for segmented switches — a highlighted "pill" that travels
   between the options of a switch (pricing period, plan tabs) instead of the
   active background jumping. The module only measures and moves; every look
   is CSS keyed on the attributes below. No dependencies; any number of roots
   per page. It never touches focus, roles or ARIA state, so it coexists with
   whatever drives the switch (tabs.js on the same element, a page script).

   Markup (data-* contract):
     [data-pill]                     the track; data-pill-ms="400" = duration
                                     of a move in ms (default 400);
                                     data-pill-ms-sm="300" = the duration while
                                     (max-width: 767px) matches (absent or not
                                     a number ≥ 0 → data-pill-ms / default; an
                                     empty value counts as 0 = no motion, as
                                     for data-pill-ms);
                                     data-pill-style="stretch" = opt-in stretch
                                     motion within a row (see Motion);
                                     data-pill-ease=".4,0,.2,1" = the default
                                     tween's curve, four numbers as in CSS
                                     cubic-bezier() (x1, x2 within 0…1);
                                     missing or invalid → .22,1,.36,1;
                                     data-pill-mask = opt-in "white exactly
                                     under the pill" labels (see Mask)
       button ×N                     options: the track's element children that
                                     are buttons — or, when any is present,
       [data-pill-item] ×N           the [data-pill-item] elements inside it
                                     (not those of a nested [data-pill])
   Active option: the first option with aria-pressed="true",
   aria-selected="true" or class .is-active. Without JS nothing changes.

   What the module sets:
     track   data-pill-ready         on init
     <span data-pill-ind aria-hidden="true">   inserted as the track's first
             child; inline style: position:absolute; top:0; left:0;
             pointer-events:none, and its geometry only — transform:
             translate(x,y), width, height (the active option's border box,
             relative to the track's padding box, so the gap to the track edge
             equals the track's padding on every side). No active option →
             width and height 0.

   Motion (each change of the active option, or of its box):
     default    one box tween: translate, width and height together on
                cubic-bezier(.22,1,.36,1) — fast start, slow end (or the
                data-pill-ease curve, read at the start of each move); same row
                and across rows (e.g. a 2×2 grid on phones) alike. Under
                stretch, a move across rows uses this tween too.
     stretch    only with data-pill-style="stretch", and only within a row
                (another row still tweens): the two edges move separately —
                the leading edge (right when moving right, left when moving
                left) runs easeOutQuart over the first 55% of the duration, the
                trailing edge easeOutQuart from 25% to the end.
     A change mid-move starts from the box on screen, never jumps.
     Placed without motion: the first placement, size changes
     (ResizeObserver; during a move they retarget it instead), fonts loaded,
     and everything under prefers-reduced-motion: reduce (followed live).

   Mask (only with data-pill-mask; without it nothing below exists):
     <span data-pill-mask-layer aria-hidden="true" inert> inserted right after
     the indicator (so the first two children are the module's: :last-child
     rules on options are untouched, but :nth-child and span :first-of-type
     counts shift by one more than without the mask): inline display:block; position:absolute;
     top:0; left:0; z-index:2; pointer-events:none; width/height = the track's
     scroll size (a sideways-scrolling row of pills is covered), and
     clip-path: inset(… round <the pill's border-radius; a single % value is
     turned into px of the pill's box, mixed per-corner values use the first>) = the pill's box on screen, updated every frame with it
     (at rest: the active option). It holds a copy of each option (deep clone;
     removed: id, name, form, for, tabindex, accesskey, autofocus, role,
     aria-*, data-*, on*; classes .is-active and .w--current dropped; a copied
     <button> gets type="button" so it is never a form's default button), each
     in a wrapper placed exactly over its original (same border box: 2×2 rows
     and two-line labels wrap the same way). The copies are rebuilt on resize,
     when fonts load, and on every change of the options (active marker,
     options added or removed — the pill's own layer changes are ignored), so
     a transform on the track (e.g. an entrance scale) settles at the next
     change. So the labels' copies show only inside the pill and their edge
     moves with it. Colour is page CSS, e.g.
       [data-pill-mask-layer] * { color: #fff; background: transparent;
                                  border-color: transparent; box-shadow: none; }
     (a selector on the copies themselves: an option class that sets its own
     colour would beat a colour merely inherited from the layer). Text changes
     inside an option are not followed.

   Required CSS (Webflow side; class names are examples):
     [data-pill-ready] { position: relative; }        the pill's containing block
     [data-pill-ind] { z-index: 0; border-radius: 999px; background: #0f172a; }
     [data-pill-ready] > :not([data-pill-ind]) { position: relative; z-index: 1; }
     [data-pill-ready] .opt[aria-pressed="true"] { background: transparent; }
                                     the option's own active background goes,
                                     its active text colour stays
   Since the indicator is the first child, :first-child rules on options
   should become :first-of-type or a class.
*/

const sel = "[data-pill]";
const DEFAULT_MS = 400;

const easeOutQuart = (x) => 1 - (1 - x) ** 4;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

// cubic-bezier(x1,y1,x2,y2) as a function of progress, like CSS.
export function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = (t) => ((ax * t + bx) * t + cx) * t;
  const Y = (t) => ((ay * t + by) * t + cy) * t;
  const dX = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const e = X(t) - x;
      if (Math.abs(e) < 1e-6) return Y(t);
      const d = dX(t);
      if (Math.abs(d) < 1e-6) break;
      t -= e / d;
    }
    let lo = 0, hi = 1;
    t = x;
    for (let i = 0; i < 30; i++) {
      if (X(t) < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return Y(t);
  };
}
const easeRow = bezier(0.22, 1, 0.36, 1);

// data-pill-ease="x1,y1,x2,y2" → [x1,y1,x2,y2], or null when missing/invalid
// (not exactly four finite numbers, or x1/x2 outside 0…1 as CSS requires).
export function parseEase(v) {
  if (v == null) return null;
  const parts = String(v).split(",").map((t) => t.trim());
  if (parts.length !== 4 || parts.some((t) => t === "")) return null;
  const n = parts.map(Number);
  if (n.some((x) => !Number.isFinite(x))) return null;
  if (n[0] < 0 || n[0] > 1 || n[2] < 0 || n[2] > 1) return null;
  return n;
}

const easeCache = new Map();
function easeFor(track) {
  const v = track.getAttribute("data-pill-ease");
  const n = parseEase(v);
  if (!n) return easeRow;
  const key = n.join(",");
  if (!easeCache.has(key)) easeCache.set(key, bezier(...n));
  return easeCache.get(key);
}

// Box of the stretch at k ∈ [0,1] from box a to box b (same row).
export function stretchAt(a, b, k) {
  const lead = easeOutQuart(clamp01(k / 0.55));
  const trail = easeOutQuart(clamp01((k - 0.25) / 0.75));
  const right = a.x + a.w < b.x + b.w || (a.x + a.w === b.x + b.w && a.x < b.x);
  const pl = right ? trail : lead;
  const pr = right ? lead : trail;
  const l = a.x + (b.x - a.x) * pl;
  const r = a.x + a.w + (b.x + b.w - (a.x + a.w)) * pr;
  return { x: l, y: a.y + (b.y - a.y) * lead, w: r - l, h: a.h + (b.h - a.h) * lead };
}

function tweenAt(a, b, k, ease = easeRow) {
  const p = ease(k);
  return { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, w: a.w + (b.w - a.w) * p, h: a.h + (b.h - a.h) * p };
}

const same = (a, b) => !!a && !!b && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5;

function options(track) {
  const items = Array.from(track.querySelectorAll("[data-pill-item]")).filter((el) => el.closest(sel) === track);
  if (items.length) return items;
  return Array.from(track.children).filter((el) => el.tagName === "BUTTON");
}

const isActive = (el) =>
  el.getAttribute("aria-pressed") === "true" || el.getAttribute("aria-selected") === "true" || el.classList.contains("is-active");

function setup(track, win, doc) {
  const ind = doc.createElement("span");
  ind.setAttribute("data-pill-ind", "");
  ind.setAttribute("aria-hidden", "true");
  ind.style.position = "absolute";
  ind.style.top = "0";
  ind.style.left = "0";
  ind.style.pointerEvents = "none";
  track.insertBefore(ind, track.firstChild);
  track.setAttribute("data-pill-ready", "");

  const small = typeof win.matchMedia === "function" ? win.matchMedia("(max-width: 767px)") : null;
  // Same rule as before for both: present and Number(value) >= 0.
  const msAttr = (name) => {
    const n = Number(track.getAttribute(name));
    return track.hasAttribute(name) && n >= 0 ? n : null;
  };
  // Read at the start of each move: data-pill-ms-sm on phones, else data-pill-ms.
  const ms = () => {
    const sm = small && small.matches ? msAttr("data-pill-ms-sm") : null;
    if (sm !== null) return sm;
    const v = msAttr("data-pill-ms");
    return v !== null ? v : DEFAULT_MS;
  };
  const reduce = typeof win.matchMedia === "function" ? win.matchMedia("(prefers-reduced-motion: reduce)") : null;
  const now = () => (win.performance && win.performance.now ? win.performance.now() : Date.now());

  let cur = null; // box on screen
  let anim = null; // { from, to, start, dur, tween, frame }

  // --- Mask: white copies of the labels, clipped to the pill's box ---
  let mask = null; // { layer, w, h, radius }
  if (track.hasAttribute("data-pill-mask")) {
    const layer = doc.createElement("span");
    layer.setAttribute("data-pill-mask-layer", "");
    layer.setAttribute("aria-hidden", "true");
    layer.setAttribute("inert", "");
    Object.assign(layer.style, { display: "block", position: "absolute", top: "0", left: "0", zIndex: "2", pointerEvents: "none" });
    mask = { layer, w: 0, h: 0, radius: "0px" };
  }

  const DROP = /^(id|name|form|for|tabindex|accesskey|autofocus|role|aria-.*|data-.*|on.*)$/i;
  const strip = (el) => {
    [...el.attributes].forEach((a) => DROP.test(a.name) && el.removeAttribute(a.name));
    el.classList?.remove("is-active", "w--current");
    if (el.tagName === "BUTTON") el.setAttribute("type", "button");
    [...el.children].forEach(strip);
  };

  // (Re)build the copies over the options' current boxes; also refreshes the
  // layer size and the pill's radius used by the clip.
  function layoutMask() {
    if (!mask) return;
    const tr = track.getBoundingClientRect();
    if (!tr.width && !tr.height) return;
    const { layer } = mask;
    layer.textContent = "";
    for (const el of options(track)) {
      const r = el.getBoundingClientRect();
      const wrap = doc.createElement("div");
      Object.assign(wrap.style, {
        position: "absolute",
        left: `${r.left - tr.left - track.clientLeft + track.scrollLeft}px`,
        top: `${r.top - tr.top - track.clientTop + track.scrollTop}px`,
        width: `${r.width}px`,
        height: `${r.height}px`,
      });
      const copy = el.cloneNode(true);
      strip(copy); // no ids, ARIA, data-*, handlers or active-option styles
      // Same border box as the original, whatever its CSS sizing.
      Object.assign(copy.style, { width: "100%", height: "100%", margin: "0", boxSizing: "border-box" });
      wrap.appendChild(copy);
      layer.appendChild(wrap);
    }
    if (!layer.parentNode) track.insertBefore(layer, ind.nextSibling);
    // Measure without the layer's own size, or the track could never shrink.
    layer.style.width = layer.style.height = "0px";
    mask.w = track.scrollWidth || track.clientWidth || tr.width - track.clientLeft * 2;
    mask.h = track.scrollHeight || track.clientHeight || tr.height - track.clientTop * 2;
    layer.style.width = `${mask.w}px`;
    layer.style.height = `${mask.h}px`;
    const cs = typeof win.getComputedStyle === "function" ? win.getComputedStyle(ind) : null;
    mask.radius = (cs && cs.borderRadius) || "0px";
    clip(cur);
  }

  function clip(b) {
    if (!mask) return;
    const st = mask.layer.style;
    if (!b || !b.w || !b.h) {
      st.clipPath = "inset(0 0 100% 0)";
      return;
    }
    const r = Math.max(0, mask.w - (b.x + b.w));
    const bt = Math.max(0, mask.h - (b.y + b.h));
    // In clip-path a % radius would be of the whole layer: make it the pill's.
    const p = parseFloat(mask.radius) / 100;
    const rad = /%/.test(mask.radius) ? `${p * b.w}px / ${p * b.h}px` : mask.radius; // like CSS: % of width / height
    st.clipPath = `inset(${b.y}px ${r}px ${bt}px ${b.x}px round ${rad})`;
  }

  function render(b) {
    cur = b;
    ind.style.transform = `translate(${b.x}px, ${b.y}px)`;
    ind.style.width = `${b.w}px`;
    ind.style.height = `${b.h}px`;
    clip(b);
  }

  // Active option's border box in the track's padding-box coordinates.
  function target() {
    const el = options(track).find(isActive);
    if (!el) return null;
    const tr = track.getBoundingClientRect();
    if (!tr.width && !tr.height) return undefined; // not rendered: wait for a resize
    const r = el.getBoundingClientRect();
    return {
      x: r.left - tr.left - track.clientLeft + track.scrollLeft,
      y: r.top - tr.top - track.clientTop + track.scrollTop,
      w: r.width,
      h: r.height,
    };
  }

  function stop() {
    if (anim) win.cancelAnimationFrame?.(anim.frame);
    anim = null;
  }

  function frame(ts) {
    if (!anim) return;
    const t = typeof ts === "number" ? ts : now();
    const k = anim.dur > 0 ? clamp01((t - anim.start) / anim.dur) : 1;
    if (k >= 1) {
      const to = anim.to;
      anim = null;
      render(to);
      return;
    }
    render(anim.tween ? tweenAt(anim.from, anim.to, k, anim.ease) : stretchAt(anim.from, anim.to, k));
    anim.frame = win.requestAnimationFrame(frame);
  }

  // animate: true for a change of the active option; false for layout
  // changes (placed directly, or retargeting a move already running).
  function update(animate) {
    const to = target();
    if (to === undefined) return;
    if (to === null) {
      stop();
      cur = null;
      ind.style.width = ind.style.height = "0px";
      clip(null);
      return;
    }
    if (anim) {
      if (same(anim.to, to)) return;
      if (!animate) {
        anim.to = to;
        return;
      }
    } else if (same(cur, to)) return;
    const motion = animate && cur && !(reduce && reduce.matches) && ms() > 0 && typeof win.requestAnimationFrame === "function";
    if (!motion) {
      stop();
      render(to);
      return;
    }
    const from = cur;
    stop();
    const tween =
      track.getAttribute("data-pill-style") !== "stretch" ||
      Math.abs(from.y - to.y) >= Math.max(1, Math.min(from.h, to.h) / 2);
    anim = { from, to, start: now(), dur: ms(), tween, ease: easeFor(track), frame: 0 };
    anim.frame = win.requestAnimationFrame(frame);
  }

  let ro = null;
  const MO = win.MutationObserver || (typeof MutationObserver === "function" ? MutationObserver : null);
  if (MO) {
    new MO((records) => {
      // Option changes (active marker, options added/removed) rebuild the
      // copies; the module's own layer and indicator changes do not.
      if (mask) {
        const own = (n) => n === mask.layer || n === ind || mask.layer.contains(n);
        const relevant = records.some(
          (r) =>
            !own(r.target) &&
            (r.type !== "childList" || [...r.addedNodes, ...r.removedNodes].some((n) => !own(n)))
        );
        if (relevant) {
          layoutMask();
          if (ro) options(track).forEach((el) => ro.observe(el)); // new options too
        }
      }
      update(true);
    }).observe(track, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-pressed", "aria-selected", "class"],
    });
  }

  if (typeof win.ResizeObserver === "function") {
    ro = new win.ResizeObserver(() => {
      layoutMask();
      update(false);
    });
    ro.observe(track);
    options(track).forEach((el) => ro.observe(el));
  }

  doc.fonts?.ready?.then?.(() => {
    layoutMask();
    update(false);
  });

  reduce?.addEventListener?.("change", () => {
    if (reduce.matches && anim) {
      const to = anim.to;
      stop();
      render(to);
    }
  });

  update(false);
  layoutMask();
}

export function initPill(doc = document, win = window) {
  doc.querySelectorAll(`${sel}:not([data-pill-ready])`).forEach((t) => setup(t, win, doc));
}

if (typeof window !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => initPill());
  else initPill();
}
