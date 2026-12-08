import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { initNavMorph, boxIn } from "../src/nav-morph.js";

// Markup mirrors staging (staymo.webflow.io): three Webflow dropdowns and the Pricing
// link inside nav.hdr__nav; each list holds one .hdr__mega whose box is the panel's.
const BOXES = [
  { list: [0, 50], mega: [0, 0, 400, 220] },
  { list: [120, 50], mega: [0, 0, 640, 260] },
  { list: [240, 50], mega: [0, 0, 900, 300] },
];

function fixture() {
  document.body.innerHTML = `
    <nav class="hdr__nav">
      ${BOXES.map((_, i) => `
        <div class="hdr__dd w-dropdown"><div class="hdr__toggle w-dropdown-toggle">T${i}</div>
          <nav class="hdr__list w-dropdown-list"><div class="hdr__mega">P${i}</div></nav></div>`).join("")}
      <a class="hdr__toggle is-link" href="/pricing">Pricing</a>
    </nav>`;
  const nav = document.querySelector(".hdr__nav");
  const lists = [...nav.querySelectorAll(".hdr__list")];
  // happy-dom has no layout: give each element the offsets a browser would.
  const def = (el, o) => Object.entries(o).forEach(([k, v]) => Object.defineProperty(el, k, { configurable: true, get: () => (typeof v === "function" ? v() : v) }));
  lists.forEach((l, i) => {
    const b = BOXES[i];
    def(l, { offsetLeft: () => b.list[0], offsetTop: () => b.list[1], offsetParent: nav });
    def(l.firstElementChild, { offsetLeft: () => b.mega[0], offsetTop: () => b.mega[1], offsetWidth: () => b.mega[2], offsetHeight: () => b.mega[3], offsetParent: l });
  });
  return { nav, lists };
}

function makeWin({ desktop = true, reduced = false, jq = false } = {}) {
  const frames = [];
  const listeners = {};
  const mqs = {};
  const media = (q, matches) => {
    const l = new Set();
    return (mqs[q] = { matches, addEventListener: (_, f) => l.add(f), removeEventListener: (_, f) => l.delete(f), fire() { l.forEach((f) => f()); } });
  };
  media("(min-width: 768px)", desktop);
  media("(prefers-reduced-motion: reduce)", reduced);
  const ros = [];
  const closed = [];
  return {
    closed,
    scrollY: 100,
    // Webflow's w-close: removes w--open from the dropdown's toggle and list.
    jQuery: jq
      ? (dd) => ({
          triggerHandler: (ev) => {
            closed.push([[...dd.parentElement.querySelectorAll(":scope > .hdr__dd")].indexOf(dd), ev]);
            dd.querySelectorAll(".w--open").forEach((el) => el.classList.remove("w--open"));
          },
        })
      : undefined,
    frames,
    mqs,
    ros,
    listeners,
    matchMedia: (q) => mqs[q],
    MutationObserver: window.MutationObserver,
    requestAnimationFrame: (fn) => frames.push(fn),
    setTimeout: (fn) => frames.push(fn),
    ResizeObserver: class {
      constructor(cb) { this.cb = cb; this.els = []; ros.push(this); }
      observe(el) { this.els.push(el); }
      disconnect() {}
    },
    addEventListener: (n, f) => (listeners[n] ||= new Set()).add(f),
    removeEventListener: (n, f) => listeners[n] && listeners[n].delete(f),
  };
}

// MutationObserver delivers in a microtask; then run one animation frame.
const mutations = () => new Promise((r) => setTimeout(r, 0));
async function frame(win) {
  await mutations();
  const fns = win.frames.splice(0);
  fns.forEach((f) => f());
  return fns.length;
}
const open = (l) => l.classList.add("w--open");
const close = (l) => l.classList.remove("w--open");
const st = (nav) => ({
  morph: nav.getAttribute("data-morph"),
  dir: nav.getAttribute("data-morph-dir"),
  x: nav.style.getPropertyValue("--morph-x"),
  y: nav.style.getPropertyValue("--morph-y"),
  w: nav.style.getPropertyValue("--morph-w"),
  h: nav.style.getPropertyValue("--morph-h"),
});
const sides = (lists) => lists.map((l) => l.getAttribute("data-morph-side"));

let nav, lists;
beforeEach(() => ({ nav, lists } = fixture()));

describe("setup", () => {
  it("inserts one aria-hidden backdrop as the first child and starts closed", () => {
    const win = makeWin();
    initNavMorph(win, document);
    initNavMorph(win, document); // a second init reuses it
    const b = nav.querySelectorAll(":scope > .hdr__morph");
    expect(b.length).toBe(1);
    expect(nav.firstElementChild).toBe(b[0]);
    expect(b[0].getAttribute("aria-hidden")).toBe("true");
    expect(st(nav).morph).toBe("closed");
    expect(sides(lists)).toEqual([null, null, null]);
  });

  it("no-op without the nav or its lists", () => {
    document.body.innerHTML = `<nav class="hdr__nav"><a href="/pricing">Pricing</a></nav>`;
    expect(initNavMorph(makeWin(), document)).toBe(null);
    document.body.innerHTML = "";
    expect(initNavMorph(makeWin(), document)).toBe(null);
  });
});

describe("fresh open, swap, close", () => {
  it("first open is fresh with the panel's box, set in one frame; sides mark the rest", async () => {
    const win = makeWin();
    initNavMorph(win, document);
    open(lists[1]);
    expect(await frame(win)).toBe(1);
    expect(st(nav)).toEqual({ morph: "fresh", dir: null, x: "120px", y: "50px", w: "640px", h: "260px" });
    expect(sides(lists)).toEqual(["l", null, "r"]);
  });

  it("switching right is a swap with dir r; left is dir l; the box follows", async () => {
    const win = makeWin();
    initNavMorph(win, document);
    open(lists[0]);
    await frame(win);
    close(lists[0]);
    open(lists[2]);
    await frame(win);
    expect(st(nav)).toEqual({ morph: "swap", dir: "r", x: "240px", y: "50px", w: "900px", h: "300px" });
    expect(sides(lists)).toEqual(["l", "l", null]);

    close(lists[2]);
    open(lists[1]);
    await frame(win);
    expect(st(nav)).toMatchObject({ morph: "swap", dir: "l", x: "120px", w: "640px" });
    expect(sides(lists)).toEqual(["l", null, "r"]);
  });

  it("close keeps the last box, drops dir and sides; the next open is fresh again", async () => {
    const win = makeWin();
    initNavMorph(win, document);
    open(lists[0]);
    await frame(win);
    close(lists[0]);
    open(lists[1]);
    await frame(win);
    close(lists[1]);
    await frame(win);
    expect(st(nav)).toEqual({ morph: "closed", dir: null, x: "120px", y: "50px", w: "640px", h: "260px" });
    expect(sides(lists)).toEqual([null, null, null]);
    open(lists[2]);
    await frame(win);
    expect(st(nav)).toMatchObject({ morph: "fresh", dir: null, x: "240px" });
  });
});

describe("coalescing", () => {
  it("close of the old and open of the new in separate mutations are one swap", async () => {
    const win = makeWin();
    initNavMorph(win, document);
    open(lists[0]);
    await frame(win);
    close(lists[0]);
    await mutations(); // observer fires for the close alone…
    expect(st(nav).morph).toBe("fresh"); // …but nothing is written before the frame
    open(lists[1]);
    await mutations();
    expect(await frame(win)).toBe(1); // one frame scheduled for both
    expect(st(nav)).toMatchObject({ morph: "swap", dir: "r", x: "120px" });
  });

  it("new opened before the old closes (both open at once) still reads as the new", async () => {
    const win = makeWin();
    initNavMorph(win, document);
    open(lists[2]);
    await frame(win);
    open(lists[0]);
    await frame(win);
    expect(st(nav)).toMatchObject({ morph: "swap", dir: "l", x: "0px" });
    close(lists[2]);
    await frame(win);
    expect(st(nav)).toMatchObject({ morph: "swap", dir: "l", x: "0px" });
    expect(sides(lists)).toEqual([null, "r", "r"]);
  });
});

describe("reduced motion", () => {
  it("a switch is fresh (box jumps), with no dir", async () => {
    const win = makeWin({ reduced: true });
    initNavMorph(win, document);
    open(lists[0]);
    await frame(win);
    close(lists[0]);
    open(lists[2]);
    await frame(win);
    expect(st(nav)).toMatchObject({ morph: "fresh", dir: null, x: "240px" });
    expect(sides(lists)).toEqual(["l", "l", null]);
  });
});

describe("re-measure", () => {
  it("resize while open updates the box and keeps the state", async () => {
    const win = makeWin();
    initNavMorph(win, document);
    open(lists[0]);
    await frame(win);
    close(lists[0]);
    open(lists[1]);
    await frame(win);
    BOXES[1].mega[2] = 700;
    BOXES[1].list[0] = 100;
    win.listeners.resize.forEach((f) => f());
    await frame(win);
    expect(st(nav)).toMatchObject({ morph: "swap", dir: "r", x: "100px", w: "700px" });
    BOXES[1].mega[2] = 640;
    BOXES[1].list[0] = 120;
  });

  it("a panel's ResizeObserver (font load) re-measures; nothing scheduled while closed", async () => {
    const win = makeWin();
    initNavMorph(win, document);
    const ro = win.ros[0];
    expect(ro.els).toContain(lists[2].firstElementChild);
    ro.cb();
    expect(await frame(win)).toBe(0);
    open(lists[2]);
    await frame(win);
    BOXES[2].mega[3] = 320;
    ro.cb();
    await frame(win);
    expect(st(nav)).toMatchObject({ morph: "fresh", h: "320px" });
    BOXES[2].mega[3] = 300;
  });
});

describe("phone (≤767)", () => {
  it("does nothing: no backdrop, no attributes, no frames", async () => {
    const win = makeWin({ desktop: false });
    initNavMorph(win, document);
    open(lists[1]);
    await frame(win);
    expect(nav.querySelector(".hdr__morph")).toBe(null);
    expect(nav.hasAttribute("data-morph")).toBe(false);
    expect(nav.getAttribute("style")).toBeFalsy();
    expect(sides(lists)).toEqual([null, null, null]);
  });

  it("crossing to phone clears everything; back to desktop reads the open panel fresh", async () => {
    const win = makeWin();
    initNavMorph(win, document);
    open(lists[0]);
    await frame(win);
    win.mqs["(min-width: 768px)"].matches = false;
    win.mqs["(min-width: 768px)"].fire();
    await frame(win);
    expect(nav.hasAttribute("data-morph")).toBe(false);
    expect(nav.style.getPropertyValue("--morph-w")).toBe("");
    expect(sides(lists)).toEqual([null, null, null]);
    win.mqs["(min-width: 768px)"].matches = true;
    win.mqs["(min-width: 768px)"].fire();
    await frame(win);
    expect(st(nav)).toMatchObject({ morph: "fresh", x: "0px", w: "400px" });
  });
});

describe("boxIn", () => {
  it("sums offsets up to the nav, ignoring transforms", () => {
    const mega = lists[2].firstElementChild;
    expect(boxIn(mega, nav)).toEqual({ x: 240, y: 50, w: 900, h: 300 });
  });
});

describe("scroll close (desktop)", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());
  const idle = () => vi.setSystemTime(Date.now() + 200); // past the settle window
  const tick = (ms) => vi.setSystemTime(Date.now() + ms);
  const scrollTo = (win, y) => {
    win.scrollY = y;
    [...(win.listeners.scroll || [])].forEach((f) => f());
  };
  const scrollers = (win) => win.listeners.scroll?.size || 0;

  it("closes the open panel via Webflow after 8px from where it opened; the morph goes closed", async () => {
    const win = makeWin({ jq: true });
    initNavMorph(win, document);
    expect(scrollers(win)).toBe(0);
    open(lists[1]);
    await frame(win);
    expect(scrollers(win)).toBe(1);
    idle();
    scrollTo(win, 107);
    expect(win.closed).toEqual([]);
    scrollTo(win, 108);
    expect(win.closed).toEqual([[1, "w-close.w-dropdown"]]);
    expect(lists[1].classList.contains("w--open")).toBe(false);
    await frame(win);
    expect(st(nav).morph).toBe("closed");
    expect(scrollers(win)).toBe(0);
  });

  it("scroll up counts too", async () => {
    const win = makeWin({ jq: true });
    win.scrollY = 300;
    initNavMorph(win, document);
    open(lists[0]);
    await frame(win);
    idle();
    scrollTo(win, 293);
    expect(win.closed).toEqual([]);
    scrollTo(win, 292);
    expect(win.closed).toEqual([[0, "w-close.w-dropdown"]]);
  });

  it("a switch to another panel resets the start point", async () => {
    const win = makeWin({ jq: true });
    initNavMorph(win, document);
    open(lists[0]);
    await frame(win);
    idle();
    scrollTo(win, 105);
    close(lists[0]);
    open(lists[2]);
    await frame(win);
    idle();
    scrollTo(win, 112);
    expect(win.closed).toEqual([]);
    scrollTo(win, 113);
    expect(win.closed).toEqual([[2, "w-close.w-dropdown"]]);
  });

  it("a smooth-scroll glide running at the open does not close it; a new scroll does", async () => {
    const win = makeWin({ jq: true });
    initNavMorph(win, document);
    open(lists[0]);
    await frame(win);
    for (const y of [110, 118, 125, 131, 136, 140]) {
      tick(16);
      scrollTo(win, y);
    }
    expect(win.closed).toEqual([]);
    tick(150);
    scrollTo(win, 147);
    expect(win.closed).toEqual([]);
    scrollTo(win, 148);
    expect(win.closed).toEqual([[0, "w-close.w-dropdown"]]);
  });

  it("a scroll that never pauses still closes after the settle cap", async () => {
    const win = makeWin({ jq: true });
    initNavMorph(win, document);
    open(lists[0]);
    await frame(win);
    let y = 100;
    for (let t = 0; t < 1100 && !win.closed.length; t += 50) {
      tick(50);
      scrollTo(win, (y += 5));
    }
    expect(win.closed).toEqual([[0, "w-close.w-dropdown"]]);
  });

  it("never at ≤767, and no listener without jQuery", async () => {
    const phone = makeWin({ jq: true, desktop: false });
    initNavMorph(phone, document);
    open(lists[0]);
    await frame(phone);
    scrollTo(phone, 500);
    expect(phone.closed).toEqual([]);
    expect(scrollers(phone)).toBe(0);

    ({ nav, lists } = fixture());
    const noJq = makeWin();
    initNavMorph(noJq, document);
    open(lists[0]);
    await frame(noJq);
    expect(scrollers(noJq)).toBe(0);
  });

  it("crossing to phone while open drops the listener", async () => {
    const win = makeWin({ jq: true });
    initNavMorph(win, document);
    open(lists[0]);
    await frame(win);
    expect(scrollers(win)).toBe(1);
    win.mqs["(min-width: 768px)"].matches = false;
    win.mqs["(min-width: 768px)"].fire();
    await frame(win);
    expect(scrollers(win)).toBe(0);
  });
});

describe("divider snap", () => {
  // Dividers at fractional layout x, as on staging. getBoundingClientRect includes the
  // list/mega transforms and the divider's own translateX.
  function withDividers(lefts, { listTx = 0, megaTx = 0 } = {}) {
    const mega = lists[1].firstElementChild;
    const own = (d) => parseFloat((d.style.transform.match(/translateX\(([-\d.]+)px\)/) || [])[1]) || 0;
    const divs = lefts.map((left) => {
      const d = document.createElement("div");
      d.className = "hdr__mdiv";
      d.getBoundingClientRect = () => ({ left: left + listTx + megaTx + own(d) });
      mega.appendChild(d);
      return d;
    });
    const tx = new Map([[lists[1], listTx], [mega, megaTx]]);
    const gcs = (el) => ({ transform: tx.get(el) ? `matrix(1, 0, 0, 1, ${tx.get(el)}, 8)` : "none", translate: "none" });
    return { divs, gcs };
  }
  const st2 = (d) => ({ t: d.style.transform, o: d.style.transformOrigin, w: d.style.width });
  async function run(lefts, dpr, opts) {
    const { divs, gcs } = withDividers(lefts, opts);
    const win = Object.assign(makeWin(), { devicePixelRatio: dpr, getComputedStyle: gcs });
    initNavMorph(win, document);
    open(lists[1]);
    await frame(win);
    return { divs, win };
  }

  it.each([1, 2])("DPR %s: nothing set (already crisp)", async (dpr) => {
    const { divs } = await run([364.594, 601.203], dpr);
    divs.forEach((d) => expect(st2(d)).toEqual({ t: "", o: "", w: "" }));
  });

  it.each([2.625, 3.5, 1.5])("DPR %s: edge of the painted px P on a device pixel, round(dpr) device px wide", async (dpr) => {
    const lefts = [364.594, 601.203];
    const { divs } = await run(lefts, dpr);
    divs.forEach((d, k) => {
      const m = d.style.transform.match(/^translateX\(([-\d.]+)px\) scaleX\(([\d.]+)\)$/);
      expect(m).not.toBe(null);
      expect(d.style.transformOrigin).toBe("0 0");
      const P = Math.round(lefts[k]);
      const edge = (P + parseFloat(m[1])) * dpr;
      expect(Math.abs(edge - Math.round(edge))).toBeLessThan(1e-4);
      expect(parseFloat(m[2]) * dpr).toBeCloseTo(Math.round(dpr), 4);
      expect(d.style.width).toBe("");
    });
  });

  it("ignores the list's drop and the swap slide, and its own previous transform", async () => {
    const { divs: plain } = await run([364.594], 3.5);
    const expected = st2(plain[0]);
    ({ nav, lists } = fixture());
    const { divs, win } = await run([364.594], 3.5, { listTx: 3.3, megaTx: 24 });
    expect(st2(divs[0])).toEqual(expected);
    win.listeners.resize.forEach((f) => f());
    await frame(win);
    expect(st2(divs[0])).toEqual(expected);
  });

  it("cleared when crossing to phone", async () => {
    const { divs, win } = await run([364.594], 2.625);
    expect(divs[0].style.transform).not.toBe("");
    win.mqs["(min-width: 768px)"].matches = false;
    win.mqs["(min-width: 768px)"].fire();
    await frame(win);
    expect(st2(divs[0])).toEqual({ t: "", o: "", w: "" });
  });
});
