/* Header nav morph — one shared backdrop behind the desktop dropdown panels.

   Webflow owns open/close (w-dropdown, click only: toggle, another toggle, outside
   click, Esc; header-address.js initNavScrollClose closes on scroll). This module only
   watches it and reports state for the CSS (the staymo-site header embed), which owns
   every timing, easing and offset. Webflow-owned markup, so classes, not data-*:
     nav.hdr__nav > div.hdr__dd.w-dropdown > nav.hdr__list.w-dropdown-list > div.hdr__mega
   (direct children only; the Pricing link is not a .hdr__dd and is ignored). Lists are
   taken in DOM order — that order is the left → right travel order.

   State API (desktop, ≥768px):
   - <div class="hdr__morph" aria-hidden="true"> inserted once as the first child of
     .hdr__nav (the backdrop; CSS paints it).
   - .hdr__nav[data-morph]: "closed" (nothing open), "fresh" (opened from closed, or any
     switch under prefers-reduced-motion: the box takes the new size at once), "swap"
     (switched from one open panel to another: the box morphs).
   - .hdr__nav[data-morph-dir]: only with "swap" — "r" when the new panel is to the right
     of the old one (backdrop travels right), "l" when it is to the left.
   - .hdr__nav style --morph-x / --morph-y / --morph-w / --morph-h (px): the open
     .hdr__mega box relative to .hdr__nav's padding box, layout only (transforms such as
     the list's own drop are ignored). Kept after close so the backdrop fades in place.
   - .hdr__list[data-morph-side="l"|"r"] on every closed list while one is open: which
     side of the open one it sits on (CSS parks its content there). The open list has
     none; all are cleared when nothing is open. During a swap the old list flips to the
     side opposite the travel and the new one loses its side, so a CSS transition on the
     content gives "old slides out away from travel, new slides in from the travel side".
   - "fresh" is written in the same frame as the new box, so CSS can drop the box
     transition for it.
   Switches: Webflow may close the old list and open the new one in separate mutations;
   they are read once per animation frame, so a switch is never seen as close + open.
   Re-measured while open on window resize and on any .hdr__mega / .hdr__nav size change
   (ResizeObserver: web fonts, images) and when document.fonts finishes loading.
   Scroll close (moved here from header-address.js initNavScrollClose, which the site no
   longer loads; rule: staymo-site site/components/header/panels-click.md): while a panel
   is open, a page scroll of NAV_CLOSE_SCROLL px from where it opened closes it through
   Webflow's own API, jQuery(dd).triggerHandler("w-close.w-dropdown"), so w--open and aria
   stay Webflow's and the morph goes to "closed". A switch to another panel resets the
   start point. A smooth-scroll glide (Lenis) still running when the panel opens moves the
   start point along with it until scroll events pause NAV_SETTLE_GAP_MS (at most
   NAV_SETTLE_MAX_MS), so only a scroll started after the open closes it. The passive
   scroll listener exists only while a panel is open; no jQuery → no scroll close.
   Divider snap: the 1px column dividers (.hdr__mega > .hdr__mdiv) of the open panel must
   look identical at any DPR. Chromium paints a 1-css-px box at a whole css px P (its
   layout x rounded), so at DPR 2.625–3.5 the lines land on different device-pixel
   phases and one looks darker/thicker. Whenever a panel opens, swaps or is re-measured,
   each divider whose DPR is not a whole number gets inline transform-origin 0 0 and
   transform: translateX(round(P·dpr)/dpr − P) scaleX(round(dpr)/dpr) — its left edge on
   a device pixel, exactly round(dpr) device px wide. Width stays 1px, so layout and the
   box vars do not move. P is read with the divider's own transform off and with the
   list's and the mega's transforms (drop, swap slide) taken out. At DPR 1 and 2 nothing
   is set (already crisp). Left in place on close; cleared at ≤767.
   ≤767px (the burger drawer's accordions): nothing — no element, no attributes, and
   anything set at desktop is removed when the viewport crosses the breakpoint (the
   inserted backdrop element stays; CSS hides it there). */

export const MORPH_DESKTOP_QUERY = "(min-width: 768px)";
export const MORPH_REDUCED_QUERY = "(prefers-reduced-motion: reduce)";
export const NAV_CLOSE_SCROLL = 8;
export const NAV_SETTLE_GAP_MS = 100;
export const NAV_SETTLE_MAX_MS = 1000;
const OPEN = "w--open";
const VARS = ["--morph-x", "--morph-y", "--morph-w", "--morph-h"];

/* Horizontal translation of el's own transform + translate (computed, so mid-transition
   values count). Translations only: the header never scales or rotates these. */
export function translateX(el, win = window) {
  if (typeof win.getComputedStyle !== "function") return 0;
  const cs = win.getComputedStyle(el);
  let x = 0;
  const t = cs.transform;
  if (t && t !== "none") {
    const n = t.slice(t.indexOf("(") + 1, -1).split(",").map(parseFloat);
    x += (t.startsWith("matrix3d") ? n[12] : n[4]) || 0;
  }
  const tr = cs.translate;
  if (tr && tr !== "none") x += parseFloat(tr) || 0;
  return x;
}

/* Transform for a 1-css-px line whose untransformed viewport x is `left`: Chromium paints
   it at P = round(left); move that edge onto a device pixel and scale it to round(dpr)
   device px. "" when nothing is needed (whole-number DPR). */
export function snapLine(left, dpr) {
  const d = dpr > 0 ? dpr : 1;
  const n = Math.max(1, Math.round(d));
  if (n === d) return "";
  const P = Math.round(left);
  const dx = Math.round(P * d) / d - P;
  const r = (v) => Math.round(v * 1e6) / 1e6;
  return `translateX(${r(dx)}px) scaleX(${r(n / d)})`;
}

const childrenWith = (el, cls) => Array.from(el.children).filter((c) => c.classList.contains(cls));

/* Box of el relative to nav's padding box, from offsets (ignores transforms). Falls
   back to client rects when nav is not on el's offsetParent chain. */
export function boxIn(el, nav) {
  let x = 0;
  let y = 0;
  let n = el;
  while (n && n !== nav) {
    x += n.offsetLeft;
    y += n.offsetTop;
    n = n.offsetParent;
  }
  if (n !== nav) {
    const a = el.getBoundingClientRect();
    const b = nav.getBoundingClientRect();
    x = a.left - b.left - nav.clientLeft;
    y = a.top - b.top - nav.clientTop;
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}

export function initNavMorph(win = window, doc = document) {
  const nav = doc.querySelector(".hdr__nav");
  if (!nav || typeof win.MutationObserver !== "function") return null;
  const lists = childrenWith(nav, "hdr__dd")
    .map((dd) => childrenWith(dd, "hdr__list")[0])
    .filter(Boolean);
  if (!lists.length) return null;

  const mm = (q) => (typeof win.matchMedia === "function" ? win.matchMedia(q) : null);
  const desktopMq = mm(MORPH_DESKTOP_QUERY);
  const reducedMq = mm(MORPH_REDUCED_QUERY);
  const isDesktop = () => Boolean(desktopMq && desktopMq.matches);
  const isReduced = () => Boolean(reducedMq && reducedMq.matches);
  const raf = typeof win.requestAnimationFrame === "function"
    ? (fn) => win.requestAnimationFrame(fn)
    : (fn) => win.setTimeout(fn, 16);

  let current = -1; // index of the open list, -1 = none
  let active = false; // state attributes are on the nav (desktop)
  let pending = false;
  let backdrop = null;
  let held = null; // { dd, y, at, last, settling } while a panel is open (scroll close)
  let listening = false;

  function onScroll() {
    if (!held || !isDesktop()) return;
    const y = win.scrollY || 0;
    if (held.settling) {
      const now = Date.now();
      if (now - held.last < NAV_SETTLE_GAP_MS && now - held.at < NAV_SETTLE_MAX_MS) {
        held.y = y;
        held.last = now;
        return;
      }
      held.settling = false;
    }
    if (Math.abs(y - held.y) < NAV_CLOSE_SCROLL) return;
    const { dd } = held;
    held = null;
    const jq = win.jQuery;
    if (typeof jq === "function") jq(dd).triggerHandler("w-close.w-dropdown");
  }

  function listen(on) {
    if (on === listening) return;
    listening = on;
    if (on) win.addEventListener("scroll", onScroll, { passive: true });
    else win.removeEventListener("scroll", onScroll, { passive: true });
  }

  function hold(i) {
    if (i < 0 || typeof win.jQuery !== "function") {
      held = null;
      return listen(false);
    }
    const now = Date.now();
    held = { dd: lists[i].parentElement, y: win.scrollY || 0, at: now, last: now, settling: true };
    listen(true);
  }

  const megaOf = (i) => childrenWith(lists[i], "hdr__mega")[0] || null;

  function ensureBackdrop() {
    if (backdrop) return;
    backdrop = childrenWith(nav, "hdr__morph")[0];
    if (!backdrop) {
      backdrop = doc.createElement("div");
      backdrop.className = "hdr__morph";
      backdrop.setAttribute("aria-hidden", "true");
      nav.insertBefore(backdrop, nav.firstChild);
    }
  }

  const divsOf = (mega) => childrenWith(mega, "hdr__mdiv");

  function snapDividers(i) {
    const mega = megaOf(i);
    if (!mega) return;
    const divs = divsOf(mega);
    if (!divs.length) return;
    const dpr = win.devicePixelRatio || 1;
    // Transforms of the list and the mega shift every divider alike: take them out once.
    const shift = translateX(lists[i], win) + translateX(mega, win);
    divs.forEach((d) => {
      d.style.transform = "";
      const t = snapLine(d.getBoundingClientRect().left - shift, dpr);
      d.style.transformOrigin = t ? "0 0" : "";
      d.style.transform = t;
    });
  }

  function measure() {
    if (current < 0) return;
    const mega = megaOf(current);
    if (!mega) return;
    snapDividers(current);
    const b = boxIn(mega, nav);
    const s = nav.style;
    s.setProperty("--morph-x", `${b.x}px`);
    s.setProperty("--morph-y", `${b.y}px`);
    s.setProperty("--morph-w", `${b.w}px`);
    s.setProperty("--morph-h", `${b.h}px`);
  }

  function setSides() {
    lists.forEach((l, i) => {
      if (current < 0 || i === current) l.removeAttribute("data-morph-side");
      else l.setAttribute("data-morph-side", i < current ? "l" : "r");
    });
  }

  function reset() {
    active = false;
    current = -1;
    hold(-1);
    nav.removeAttribute("data-morph");
    nav.removeAttribute("data-morph-dir");
    VARS.forEach((v) => nav.style.removeProperty(v));
    lists.forEach((l) => l.removeAttribute("data-morph-side"));
    lists.forEach((_, i) => {
      const m = megaOf(i);
      if (m) divsOf(m).forEach((d) => (d.style.transform = d.style.transformOrigin = ""));
    });
  }

  /* Which list is open now. Mid-switch both may carry w--open: prefer the one that
     is not the current panel (the newcomer). */
  function openIndex() {
    const open = lists.map((l, i) => (l.classList.contains(OPEN) ? i : -1)).filter((i) => i >= 0);
    if (!open.length) return -1;
    return open.find((i) => i !== current) ?? open[0];
  }

  function apply() {
    pending = false;
    if (!isDesktop()) {
      if (active) reset();
      return;
    }
    ensureBackdrop();
    const next = openIndex();
    if (active && next === current) {
      measure();
      return;
    }
    const prev = active ? current : -1;
    active = true;
    current = next;
    if (next < 0) {
      nav.setAttribute("data-morph", "closed");
      nav.removeAttribute("data-morph-dir");
    } else if (prev < 0 || isReduced()) {
      nav.setAttribute("data-morph", "fresh");
      nav.removeAttribute("data-morph-dir");
    } else {
      nav.setAttribute("data-morph", "swap");
      nav.setAttribute("data-morph-dir", next > prev ? "r" : "l");
    }
    measure();
    setSides();
    hold(next);
  }

  function schedule() {
    if (pending) return;
    pending = true;
    raf(apply);
  }

  const observer = new win.MutationObserver(schedule);
  lists.forEach((l) => observer.observe(l, { attributes: true, attributeFilter: ["class"] }));

  const onResize = () => {
    if (active && current >= 0) schedule();
  };
  win.addEventListener("resize", onResize, { passive: true });
  let ro = null;
  if (typeof win.ResizeObserver === "function") {
    ro = new win.ResizeObserver(onResize);
    ro.observe(nav);
    lists.forEach((_, i) => {
      const m = megaOf(i);
      if (m) ro.observe(m);
    });
  }
  const fonts = doc.fonts;
  if (fonts && fonts.ready && typeof fonts.ready.then === "function") fonts.ready.then(onResize, () => {});
  if (fonts && typeof fonts.addEventListener === "function") fonts.addEventListener("loadingdone", onResize);

  const onMedia = () => schedule();
  [desktopMq, reducedMq].forEach((q) => {
    if (!q) return;
    if (typeof q.addEventListener === "function") q.addEventListener("change", onMedia);
    else if (typeof q.addListener === "function") q.addListener(onMedia);
  });

  if (isDesktop()) apply();

  return {
    sync: apply,
    disconnect() {
      observer.disconnect();
      listen(false);
      if (ro) ro.disconnect();
      win.removeEventListener("resize", onResize, { passive: true });
      if (fonts && typeof fonts.removeEventListener === "function") fonts.removeEventListener("loadingdone", onResize);
      [desktopMq, reducedMq].forEach((q) => {
        if (!q) return;
        if (typeof q.removeEventListener === "function") q.removeEventListener("change", onMedia);
        else if (typeof q.removeListener === "function") q.removeListener(onMedia);
      });
    },
  };
}

if (typeof window !== "undefined") {
  window.addEventListener("DOMContentLoaded", () => initNavMorph());
}
