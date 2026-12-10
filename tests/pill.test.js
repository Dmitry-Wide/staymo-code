import { describe, it, expect, beforeEach } from "vitest";
import { initPill, stretchAt, bezier, parseEase } from "../src/pill.js";

// happy-dom has no layout: every element gets the viewport rect we give it.
const def = (el, k, f) => Object.defineProperty(el, k, { configurable: true, get: f });
function rect(el, box) {
  el._box = box;
  el.getBoundingClientRect = () => {
    const [left, top, width, height] = el._box;
    return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top };
  };
}

// A fake window: frames run on demand with a given timestamp.
function makeWin({ reduced = false } = {}) {
  const frames = new Map();
  let id = 0;
  const listeners = new Set();
  const mq = { matches: reduced, addEventListener: (_, f) => listeners.add(f) };
  const ros = [];
  const win = {
    t: 1000,
    performance: { now: () => win.t },
    requestAnimationFrame: (f) => (frames.set(++id, f), id),
    cancelAnimationFrame: (i) => frames.delete(i),
    matchMedia: () => mq,
    MutationObserver: window.MutationObserver,
    ResizeObserver: class {
      constructor(cb) {
        this.cb = cb;
        this.els = [];
        ros.push(this);
      }
      observe(el) {
        this.els.push(el);
      }
    },
    // Advance time to t and run the pending frames.
    tick(t) {
      win.t = t;
      const fs = [...frames.values()];
      frames.clear();
      fs.forEach((f) => f(t));
    },
    pending: () => frames.size,
    setReduced(on) {
      mq.matches = on;
      listeners.forEach((f) => f({ matches: on }));
    },
    resize: () => ros.forEach((r) => r.cb([])),
  };
  return win;
}

const flush = () => new Promise((r) => setTimeout(r, 0));

// /pricing: track at (100,50), 1px border, padding 6, gap 4; three options.
function pricing({ active = 0, marker = "aria-pressed", style = "", extra = "" } = {}) {
  const attr = (i) =>
    marker === "class" ? (i === active ? 'class="opt is-active"' : 'class="opt"') : `${marker}="${i === active}"`;
  document.body.innerHTML = `<div data-pill ${style ? `data-pill-style="${style}"` : ""} ${extra} role="group">${[0, 1, 2]
    .map((i) => `<button ${attr(i)}>Opt ${i}</button>`)
    .join("")}</div>`;
  const track = document.querySelector("[data-pill]");
  rect(track, [100, 50, 1 + 6 + 3 * 80 + 2 * 4 + 6 + 1, 1 + 6 + 40 + 6 + 1]);
  def(track, "clientLeft", () => 1);
  def(track, "clientTop", () => 1);
  const opts = [...track.querySelectorAll("button")];
  opts.forEach((b, i) => rect(b, [100 + 1 + 6 + i * 84, 50 + 1 + 6, 80, 40]));
  return { track, opts };
}

const ind = (track) => track.querySelector("[data-pill-ind]");
function box(track) {
  const s = ind(track).style;
  const m = /translate\(([-\d.e]+)px, ([-\d.e]+)px\)/.exec(s.transform);
  return { x: +m[1], y: +m[2], w: parseFloat(s.width), h: parseFloat(s.height) };
}
function press(opts, i, attr = "aria-pressed") {
  opts.forEach((b, j) => b.setAttribute(attr, String(i === j)));
}

let win;
beforeEach(() => {
  win = makeWin();
});

describe("init", () => {
  it("inserts the indicator first, marks the track ready, sets only geometry", () => {
    const { track } = pricing();
    initPill(document, win);
    const el = track.firstElementChild;
    expect(el.hasAttribute("data-pill-ind")).toBe(true);
    expect(el.getAttribute("aria-hidden")).toBe("true");
    expect(track.hasAttribute("data-pill-ready")).toBe(true);
    expect(el.style.position).toBe("absolute");
    expect(el.style.pointerEvents).toBe("none");
    expect(el.style.background).toBe("");
    initPill(document, win); // idempotent
    expect(track.querySelectorAll("[data-pill-ind]").length).toBe(1);
  });

  it("measures from the padding box: inset = padding on every side, despite the border", () => {
    const { track, opts } = pricing({ active: 2 });
    initPill(document, win);
    const b = box(track);
    expect(b).toEqual({ x: 6 + 2 * 84, y: 6, w: 80, h: 40 });
    // right gap: padding-box width (track width - 2 borders) - right edge = 6
    const inner = track.getBoundingClientRect().width - 2;
    expect(inner - (b.x + b.w)).toBe(6);
    expect(track.getBoundingClientRect().height - 2 - (b.y + b.h)).toBe(6);
    expect(opts[2].getAttribute("aria-pressed")).toBe("true"); // ARIA untouched
  });

  it.each([
    ["aria-pressed", "aria-pressed"],
    ["aria-selected", "aria-selected"],
    ["class", ".is-active"],
  ])("finds the active option by %s", (marker) => {
    const { track } = pricing({ active: 1, marker });
    initPill(document, win);
    expect(box(track).x).toBe(6 + 84);
  });

  it("uses [data-pill-item] when present", () => {
    document.body.innerHTML = `<div data-pill><a data-pill-item>A</a><a data-pill-item class="is-active">B</a><button aria-pressed="true">X</button></div>`;
    const track = document.querySelector("[data-pill]");
    rect(track, [0, 0, 300, 50]);
    const [a, b] = track.querySelectorAll("[data-pill-item]");
    rect(a, [10, 5, 100, 40]);
    rect(b, [120, 5, 100, 40]);
    initPill(document, win);
    expect(box(track)).toEqual({ x: 120, y: 5, w: 100, h: 40 });
  });

  it("no active option → zero size", () => {
    const { track } = pricing({ active: -1 });
    initPill(document, win);
    expect(ind(track).style.width).toBe("0px");
    expect(ind(track).style.height).toBe("0px");
  });

  it("first placement has no animation", () => {
    pricing();
    initPill(document, win);
    expect(win.pending()).toBe(0);
  });
});

describe("moves", () => {
  it("default: a mutation of the active marker tweens the whole box on cubic-bezier(.22,1,.36,1)", async () => {
    const { track, opts } = pricing();
    initPill(document, win);
    press(opts, 2);
    await flush();
    expect(win.pending()).toBe(1);
    expect(box(track).x).toBe(6); // nothing jumped yet
    win.tick(1000 + 100);
    const p = bezier(0.22, 1, 0.36, 1)(0.25);
    const b = box(track);
    expect(b.x).toBeCloseTo(6 + 168 * p);
    expect(b.w).toBeCloseTo(80); // one box, no stretch
    win.tick(1000 + 400);
    expect(box(track)).toEqual({ x: 174, y: 6, w: 80, h: 40 });
    expect(win.pending()).toBe(0);
  });

  it("default tween also follows a width change", async () => {
    const { track, opts } = pricing();
    rect(opts[2], [100 + 1 + 6 + 2 * 84, 57, 120, 40]);
    initPill(document, win);
    press(opts, 2);
    await flush();
    win.tick(1000 + 100);
    const p = bezier(0.22, 1, 0.36, 1)(0.25);
    expect(box(track).w).toBeCloseTo(80 + 40 * p);
  });

  it("stretch (opt-in): a mutation animates the two edges and ends on the target", async () => {
    const { track, opts } = pricing({ style: "stretch" });
    initPill(document, win);
    press(opts, 2);
    await flush();
    expect(win.pending()).toBe(1);
    expect(box(track).x).toBe(6); // nothing jumped yet
    win.tick(1000 + 100); // k = .25: right (leading) edge well ahead, left (trailing) not moved
    let b = box(track);
    expect(b.x).toBeCloseTo(6);
    expect(b.x + b.w).toBeGreaterThan(86 + (174 + 80 - 86) * 0.8);
    win.tick(1000 + 220); // k = .55: leading edge arrived
    b = box(track);
    expect(b.x + b.w).toBeCloseTo(6 + 2 * 84 + 80);
    expect(b.x).toBeGreaterThan(6);
    expect(b.x).toBeLessThan(174);
    win.tick(1000 + 400);
    expect(box(track)).toEqual({ x: 174, y: 6, w: 80, h: 40 });
    expect(win.pending()).toBe(0);
  });

  it("stretch: moving left leads with the left edge", async () => {
    const { track, opts } = pricing({ active: 2, style: "stretch" });
    initPill(document, win);
    press(opts, 0);
    await flush();
    win.tick(1000 + 100);
    const b = box(track);
    expect(b.x + b.w).toBeCloseTo(174 + 80); // right edge still home
    expect(b.x).toBeLessThan(174 - 0.8 * 168);
  });

  it("follows tabs.js-style changes (aria-selected + .is-active together)", async () => {
    const { track, opts } = pricing({ marker: "aria-selected" });
    initPill(document, win);
    opts.forEach((b, j) => {
      b.setAttribute("aria-selected", String(j === 1));
      b.classList.toggle("is-active", j === 1);
    });
    await flush();
    win.tick(1000 + 400);
    expect(box(track).x).toBe(90);
  });

  it("data-pill-ms sets the duration", async () => {
    const { track, opts } = pricing();
    track.setAttribute("data-pill-ms", "200");
    initPill(document, win);
    press(opts, 1);
    await flush();
    win.tick(1000 + 200);
    expect(box(track).x).toBe(90);
    expect(win.pending()).toBe(0);
  });

  it("an interruption starts from the box on screen", async () => {
    const { track, opts } = pricing();
    initPill(document, win);
    press(opts, 2);
    await flush();
    win.tick(1000 + 150);
    const mid = box(track);
    win.t = 1150;
    press(opts, 0);
    await flush();
    expect(box(track)).toEqual(mid); // no jump on the change itself
    win.tick(1150 + 1); // first frame of the new move is next to mid
    const b = box(track);
    expect(Math.abs(b.x - mid.x)).toBeLessThan(5);
    expect(Math.abs(b.x + b.w - (mid.x + mid.w))).toBeLessThan(5);
    win.tick(1150 + 400);
    expect(box(track).x).toBe(6);
  });

  it("prefers-reduced-motion: jumps, followed live", async () => {
    const { track, opts } = pricing();
    win.setReduced(true);
    initPill(document, win);
    press(opts, 1);
    await flush();
    expect(win.pending()).toBe(0);
    expect(box(track).x).toBe(90);
    win.setReduced(false);
    press(opts, 2);
    await flush();
    expect(win.pending()).toBe(1);
    win.tick(1000 + 100);
    win.setReduced(true); // mid-move → lands at once
    expect(box(track).x).toBe(174);
    expect(win.pending()).toBe(0);
  });

  it("a resize places without animation", () => {
    const { track, opts } = pricing({ active: 1 });
    initPill(document, win);
    opts.forEach((b, i) => rect(b, [100 + 7 + i * 100, 57, 96, 40]));
    win.resize();
    expect(win.pending()).toBe(0);
    expect(box(track)).toEqual({ x: 106, y: 6, w: 96, h: 40 });
  });
});

describe("rows (home 2×2 grid on phones)", () => {
  function grid(style = "") {
    document.body.innerHTML = `<div data-pill ${style ? `data-pill-style="${style}"` : ""} data-tabs-list>${[0, 1, 2, 3]
      .map((i) => `<button data-tabs-tab aria-selected="${i === 0}" class="${i === 0 ? "is-active" : ""}">T${i}</button>`)
      .join("")}</div>`;
    const track = document.querySelector("[data-pill]");
    rect(track, [0, 0, 8 + 150 + 8 + 150 + 8, 8 + 44 + 8 + 44 + 8]);
    const opts = [...track.querySelectorAll("button")];
    opts.forEach((b, i) => rect(b, [8 + (i % 2) * 158, 8 + Math.floor(i / 2) * 52, 150, 44]));
    return { track, opts };
  }
  const sel = (opts, i) =>
    opts.forEach((b, j) => {
      b.setAttribute("aria-selected", String(i === j));
      b.classList.toggle("is-active", i === j);
    });

  it.each(["", "stretch"])("moves to another row with one eased translate (style=%j)", async (style) => {
    const { track, opts } = grid(style);
    initPill(document, win);
    expect(box(track)).toEqual({ x: 8, y: 8, w: 150, h: 44 });
    sel(opts, 3);
    await flush();
    win.tick(1000 + 100);
    const b = box(track);
    const p = bezier(0.22, 1, 0.36, 1)(0.25);
    expect(b.x).toBeCloseTo(8 + 158 * p);
    expect(b.y).toBeCloseTo(8 + 52 * p);
    expect(b.w).toBeCloseTo(150); // width tweened, not stretched
    win.tick(1000 + 400);
    expect(box(track)).toEqual({ x: 166, y: 60, w: 150, h: 44 });
  });

  it.each(["", "stretch"])("across rows the tween takes data-pill-ease (style=%j)", async (style) => {
    const { track, opts } = grid(style);
    track.setAttribute("data-pill-ease", ".4,0,.2,1");
    initPill(document, win);
    sel(opts, 3);
    await flush();
    win.tick(1000 + 100);
    const p = bezier(0.4, 0, 0.2, 1)(0.25);
    expect(box(track).x).toBeCloseTo(8 + 158 * p);
    expect(box(track).y).toBeCloseTo(8 + 52 * p);
  });

  it("within a row: tween by default, stretch when opted in", async () => {
    let { track, opts } = grid();
    initPill(document, win);
    sel(opts, 1);
    await flush();
    win.tick(1000 + 100);
    expect(box(track).w).toBeCloseTo(150);
    ({ track, opts } = grid("stretch"));
    win = makeWin();
    initPill(document, win);
    sel(opts, 1);
    await flush();
    win.tick(1000 + 100);
    expect(box(track).w).toBeGreaterThan(200);
  });
});

describe("data-pill-ms-sm", () => {
  // matchMedia per query: phone width and reduced motion separately.
  function phone(on) {
    let w = on;
    win.matchMedia = (q) => ({
      get matches() {
        return q.includes("max-width: 767px") ? w : false;
      },
      addEventListener() {},
    });
    return (v) => (w = v);
  }
  const at = async (extra, isPhone, t) => {
    const set = phone(isPhone);
    const { track, opts } = pricing({ extra });
    initPill(document, win);
    press(opts, 2);
    await flush();
    win.tick(1000 + t);
    return { track, opts, set };
  };

  it("on phones the move takes data-pill-ms-sm", async () => {
    const { track } = await at('data-pill-ms="550" data-pill-ms-sm="300"', true, 300);
    expect(box(track).x).toBe(174); // done at 300
    expect(win.pending()).toBe(0);
  });

  it("on wider screens data-pill-ms still rules", async () => {
    const { track } = await at('data-pill-ms="550" data-pill-ms-sm="300"', false, 300);
    expect(box(track).x).toBeLessThan(174);
    win.tick(1000 + 550);
    expect(box(track).x).toBe(174);
  });

  it.each([
    ["absent", 'data-pill-ms="550"', 550],
    ["invalid", 'data-pill-ms="550" data-pill-ms-sm="fast"', 550],
    ["negative", 'data-pill-ms="550" data-pill-ms-sm="-1"', 550],
    ["absent, no data-pill-ms", "", 400],
  ])("on phones, %s → falls back (%s)", async (_, extra, dur) => {
    const { track } = await at(extra, true, dur - 1);
    expect(box(track).x).toBeLessThan(174);
    win.tick(1000 + dur);
    expect(box(track).x).toBe(174);
  });

  it.each([
    ['data-pill-ms=""', 0],
    ['data-pill-ms="abc"', 400],
    ['data-pill-ms="-5"', 400],
    ['data-pill-ms=" 300 "', 300],
  ])("without -sm, old data-pill-ms values keep their meaning: %s → %i ms", async (extra, dur) => {
    phone(false);
    const { track, opts } = pricing({ extra });
    initPill(document, win);
    press(opts, 2);
    await flush();
    if (dur === 0) {
      expect(win.pending()).toBe(0);
      expect(box(track).x).toBe(174);
      return;
    }
    win.tick(1000 + dur - 1);
    expect(box(track).x).toBeLessThan(174);
    win.tick(1000 + dur);
    expect(box(track).x).toBe(174);
  });

  it.each([
    ["missing", undefined],
    ["returning null", () => null],
  ])("matchMedia %s → data-pill-ms", async (_, mm) => {
    win.matchMedia = mm;
    const { track, opts } = pricing({ extra: 'data-pill-ms="550" data-pill-ms-sm="300"' });
    initPill(document, win);
    press(opts, 2);
    await flush();
    win.tick(1000 + 300);
    expect(box(track).x).toBeLessThan(174);
    win.tick(1000 + 550);
    expect(box(track).x).toBe(174);
  });

  it("0 on phones = no motion", async () => {
    phone(true);
    const { track, opts } = pricing({ extra: 'data-pill-ms-sm="0"' });
    initPill(document, win);
    press(opts, 2);
    await flush();
    expect(win.pending()).toBe(0);
    expect(box(track).x).toBe(174);
  });

  it("is read at the start of each move (rotating a tablet)", async () => {
    const { track, opts, set } = await at('data-pill-ms="550" data-pill-ms-sm="300"', true, 300);
    expect(box(track).x).toBe(174);
    set(false);
    win.t = 2000;
    press(opts, 0);
    await flush();
    win.tick(2000 + 300);
    expect(box(track).x).toBeGreaterThan(6); // still moving: 550 now
  });
});

describe("data-pill-ease", () => {
  it("home preset: 550 ms on cubic-bezier(.4,0,.2,1)", async () => {
    const { track, opts } = pricing({ extra: 'data-pill-ms="550" data-pill-ease=".4,0,.2,1"' });
    initPill(document, win);
    press(opts, 2);
    await flush();
    win.tick(1000 + 137.5); // k = .25
    const p = bezier(0.4, 0, 0.2, 1)(0.25);
    expect(p).not.toBeCloseTo(bezier(0.22, 1, 0.36, 1)(0.25), 2);
    expect(box(track).x).toBeCloseTo(6 + 168 * p);
    win.tick(1000 + 549);
    expect(box(track).x).toBeLessThan(174);
    win.tick(1000 + 550);
    expect(box(track)).toEqual({ x: 174, y: 6, w: 80, h: 40 });
  });

  it.each([
    ["missing", ""],
    ["three numbers", 'data-pill-ease=".4,0,.2"'],
    ["five numbers", 'data-pill-ease=".4,0,.2,1,1"'],
    ["text", 'data-pill-ease="ease-in-out"'],
    ["x1 out of range", 'data-pill-ease="1.5,0,.2,1"'],
    ["x2 out of range", 'data-pill-ease=".4,0,-.1,1"'],
    ["empty part", 'data-pill-ease=".4,,.2,1"'],
  ])("%s → the default curve, unchanged", async (_, extra) => {
    const { track, opts } = pricing({ extra });
    initPill(document, win);
    press(opts, 2);
    await flush();
    win.tick(1000 + 100);
    expect(box(track).x).toBeCloseTo(6 + 168 * bezier(0.22, 1, 0.36, 1)(0.25));
  });

  it("is read at the start of each move", async () => {
    const { track, opts } = pricing();
    initPill(document, win);
    track.setAttribute("data-pill-ease", "0,0,1,1"); // linear
    press(opts, 2);
    await flush();
    win.tick(1000 + 100);
    expect(box(track).x).toBeCloseTo(6 + 168 * 0.25);
  });

  it("stretch within a row ignores it (across rows: see the rows tests)", async () => {
    const { track, opts } = pricing({ style: "stretch", extra: 'data-pill-ease="0,0,1,1"' });
    initPill(document, win);
    press(opts, 2);
    await flush();
    win.tick(1000 + 100);
    expect(box(track).x).toBeCloseTo(6); // stretch: trailing edge not moved yet
  });

  it("parseEase", () => {
    expect(parseEase(".4,0,.2,1")).toEqual([0.4, 0, 0.2, 1]);
    expect(parseEase(" 0.22 , 1 , 0.36 , 1 ")).toEqual([0.22, 1, 0.36, 1]);
    expect(parseEase("0,-1,1,2")).toEqual([0, -1, 1, 2]); // y may overshoot, as in CSS
    expect(parseEase(null)).toBe(null);
    expect(parseEase("1,2,3")).toBe(null);
    expect(parseEase("a,b,c,d")).toBe(null);
  });
});

describe("data-pill-mask", () => {
  // /pricing track: padding box 260×52 (262×54 minus the 1px border).
  function masked(opts = {}) {
    const r = pricing({ ...opts, extra: `data-pill-mask ${opts.extra || ""}` });
    def(r.track, "clientWidth", () => 260);
    def(r.track, "clientHeight", () => 52);
    win.getComputedStyle = (el) => ({ borderRadius: el.hasAttribute("data-pill-ind") ? "999px" : "0px" });
    return r;
  }
  const layer = (track) => track.querySelector("[data-pill-mask-layer]");

  it("absent → no layer, nothing else changes", () => {
    const { track } = pricing();
    initPill(document, win);
    expect(layer(track)).toBe(null);
    expect(track.children.length).toBe(4); // indicator + 3 options
  });

  it("builds an inert, hidden, unclickable layer of stripped copies over the options", () => {
    document.body.innerHTML = "";
    const { track, opts } = masked({ active: 1 });
    opts[1].id = "opt1";
    opts[1].setAttribute("data-tabs-tab", "");
    opts[1].setAttribute("tabindex", "0");
    opts[1].innerHTML = `<span class="lbl" data-x="1">Opt 1</span><small>2 lines</small>`;
    initPill(document, win);
    const l = layer(track);
    expect(l.getAttribute("aria-hidden")).toBe("true");
    expect(l.hasAttribute("inert")).toBe(true);
    expect(l.style.pointerEvents).toBe("none");
    expect(l.style.position).toBe("absolute");
    expect(l.style.zIndex).toBe("2");
    const wraps = [...l.children];
    expect(wraps.length).toBe(3);
    wraps.forEach((w, i) => {
      expect(w.style.left).toBe(`${6 + i * 84}px`);
      expect(w.style.top).toBe("6px");
      expect(w.style.width).toBe("80px");
      expect(w.style.height).toBe("40px");
    });
    const copy = wraps[1].firstElementChild;
    expect(copy.textContent).toBe("Opt 12 lines");
    expect(copy.className).toBe(""); // no class on the source → none
    expect(copy.hasAttribute("id")).toBe(false);
    expect(copy.hasAttribute("aria-pressed")).toBe(false);
    expect(copy.hasAttribute("data-tabs-tab")).toBe(false);
    expect(copy.hasAttribute("tabindex")).toBe(false);
    expect(copy.querySelector(".lbl").hasAttribute("data-x")).toBe(false);
    expect(copy.style.width).toBe("100%");
    // the copies are not options: nothing else finds them
    expect(document.querySelectorAll("[data-tabs-tab], #opt1, [aria-pressed]").length).toBe(3); // the 3 originals only
  });

  it("copies keep classes but drop .is-active", () => {
    const { track } = masked({ active: 2, marker: "class" });
    initPill(document, win);
    const copies = [...layer(track).children].map((w) => w.firstElementChild);
    expect(copies.map((c) => c.className)).toEqual(["opt", "opt", "opt"]);
  });

  it("at rest the clip is the active option's box, rounded like the pill", () => {
    const { track } = masked({ active: 1 });
    initPill(document, win);
    // box {x:90, y:6, w:80, h:40}; right = 260-170, bottom = 52-46
    expect(layer(track).style.clipPath).toBe("inset(6px 90px 6px 90px round 999px)");
  });

  it("follows the pill every frame and ends on the target", async () => {
    const { track, opts } = masked();
    initPill(document, win);
    press(opts, 2);
    await flush();
    win.tick(1000 + 100);
    const b = box(track);
    const m = /inset\(([\d.e-]+)px ([\d.e-]+)px ([\d.e-]+)px ([\d.e-]+)px round 999px\)/.exec(layer(track).style.clipPath);
    expect(+m[4]).toBeCloseTo(b.x);
    expect(+m[2]).toBeCloseTo(260 - (b.x + b.w));
    expect(+m[1]).toBeCloseTo(b.y);
    win.tick(1000 + 400);
    expect(layer(track).style.clipPath).toBe("inset(6px 6px 6px 174px round 999px)");
  });

  it("reduced motion: jumps, clip still right", async () => {
    win = makeWin({ reduced: true });
    const { track, opts } = masked();
    initPill(document, win);
    press(opts, 2);
    await flush();
    expect(win.pending()).toBe(0);
    expect(layer(track).style.clipPath).toBe("inset(6px 6px 6px 174px round 999px)");
  });

  it("no active option → nothing shows", () => {
    const { track } = masked({ active: -1 });
    initPill(document, win);
    expect(layer(track).style.clipPath).toBe("inset(0 0 100% 0)");
  });

  it("re-places the copies on resize (e.g. 2×2 on phones)", () => {
    const { track, opts } = masked();
    initPill(document, win);
    rect(opts[2], [100 + 1 + 6, 50 + 1 + 6 + 44, 80, 40]); // wrapped to a second row
    win.resize();
    const w = layer(track).children[2];
    expect(w.style.left).toBe("6px");
    expect(w.style.top).toBe("50px");
    expect(layer(track).children.length).toBe(3);
  });

  it("the layer sits right after the indicator: :last-child stays on the last option", () => {
    const { track, opts } = masked();
    initPill(document, win);
    expect(track.children[0].hasAttribute("data-pill-ind")).toBe(true);
    expect(track.children[1].hasAttribute("data-pill-mask-layer")).toBe(true);
    expect(track.lastElementChild).toBe(opts[2]);
    expect(layer(track).tagName).toBe("SPAN");
  });

  it("covers a sideways-scrolling track (scroll size, not the visible width)", () => {
    const { track, opts } = masked({ active: 2 });
    def(track, "scrollWidth", () => 408);
    def(track, "scrollLeft", () => 146);
    // scrolled 146px: the third option is at 6+168-146 on screen
    opts.forEach((b, i) => rect(b, [100 + 1 + 6 + i * 84 - 146, 57, 80, 40]));
    initPill(document, win);
    const l = layer(track);
    expect(l.style.width).toBe("408px");
    expect(l.children[2].style.left).toBe("174px");
    expect(l.style.clipPath).toBe("inset(6px 154px 6px 174px round 999px)");
  });

  it("measures the scroll size without the layer, so the track can shrink", () => {
    const { track, opts } = masked();
    let content = 408;
    // like a browser: an explicitly sized layer counts in the scroll size
    def(track, "scrollWidth", () => Math.max(content, parseFloat(layer(track)?.style.width) || 0));
    initPill(document, win);
    expect(layer(track).style.width).toBe("408px");
    content = 260; // the row got narrower
    win.resize();
    expect(layer(track).style.width).toBe("260px");
  });

  it("options added or removed later rebuild the copies", async () => {
    const { track } = masked();
    initPill(document, win);
    const b = document.createElement("button");
    b.textContent = "Opt 3";
    b.setAttribute("aria-pressed", "false");
    rect(b, [100 + 1 + 6 + 3 * 84, 57, 80, 40]);
    track.appendChild(b);
    await flush();
    expect(layer(track).children.length).toBe(4);
    expect(layer(track).children[3].style.left).toBe(`${6 + 3 * 84}px`);
    b.remove();
    await flush();
    expect(layer(track).children.length).toBe(3);
  });

  it("copies are never a form's submit button, and keep what draws the label", () => {
    document.body.innerHTML = `<form><input name="q"><div data-pill data-pill-mask>
      <button type="button" aria-pressed="true" class="opt w--current" data-x onclick="x()"><svg viewBox="0 0 8 8"><path d="M0 0h8"></path></svg><span hidden>sr</span>A</button>
      <button aria-pressed="false" class="opt">B</button></div></form>`;
    const track = document.querySelector("[data-pill]");
    rect(track, [0, 0, 200, 50]);
    track.querySelectorAll("button").forEach((b, i) => rect(b, [5 + i * 95, 5, 90, 40]));
    initPill(document, win);
    const copies = [...layer(track).querySelectorAll("button")];
    expect(copies.map((c) => c.getAttribute("type"))).toEqual(["button", "button"]);
    expect(copies[0].className).toBe("opt");
    expect(copies[0].hasAttribute("onclick")).toBe(false);
    expect(copies[0].hasAttribute("data-x")).toBe(false);
    expect(copies[0].querySelector("svg").getAttribute("viewBox")).toBe("0 0 8 8");
    expect(copies[0].querySelector("path").getAttribute("d")).toBe("M0 0h8");
    expect(copies[0].querySelector("span").hasAttribute("hidden")).toBe(true);
    // the form's default button is still the original
    expect(document.querySelector("form").querySelector('button:not([type="button"])')).toBe(
      track.querySelectorAll(":scope > button")[1]
    );
  });

  it("a % pill radius becomes px of the pill's box", () => {
    const { track } = masked({ active: 1 });
    win.getComputedStyle = () => ({ borderRadius: "50%" });
    initPill(document, win);
    expect(layer(track).style.clipPath).toBe("inset(6px 90px 6px 90px round 40px / 20px)");
  });

  it("the layer is not an option and does not trigger moves", async () => {
    const { track, opts } = masked();
    initPill(document, win);
    win.resize(); // rebuilds copies (childList mutations)
    await flush();
    expect(win.pending()).toBe(0);
    expect(box(track).x).toBe(6);
    press(opts, 1);
    await flush();
    win.tick(1000 + 400);
    expect(box(track).x).toBe(90);
  });
});

describe("curves", () => {
  it("stretch: edges at k=0 and k=1, width never negative", () => {
    const a = { x: 0, y: 0, w: 80, h: 40 };
    const b = { x: 168, y: 0, w: 80, h: 40 };
    expect(stretchAt(a, b, 0)).toEqual(a);
    expect(stretchAt(a, b, 1)).toEqual(b);
    for (let k = 0; k <= 1; k += 0.05) expect(stretchAt(a, b, k).w).toBeGreaterThanOrEqual(80 - 1e-9);
  });

  it("bezier matches CSS end points and is monotonic", () => {
    const f = bezier(0.22, 1, 0.36, 1);
    expect(f(0)).toBe(0);
    expect(f(1)).toBe(1);
    let prev = 0;
    for (let x = 0.01; x < 1; x += 0.01) {
      const y = f(x);
      expect(y).toBeGreaterThanOrEqual(prev);
      prev = y;
    }
    expect(f(0.5)).toBeGreaterThan(0.85); // strong ease-out
  });
});
