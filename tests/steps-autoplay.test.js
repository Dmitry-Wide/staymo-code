import { describe, it, expect, beforeEach } from "vitest";
import { initStepsAutoplay } from "../src/steps-autoplay.js";

// A fake window: frames run on demand with a given timestamp.
function makeWin({ reduced = false, io = true } = {}) {
  const frames = new Map();
  let id = 0;
  const listeners = new Set();
  const mq = { matches: reduced, addEventListener: (_, f) => listeners.add(f) };
  const ios = [];
  const win = {
    requestAnimationFrame: (f) => (frames.set(++id, f), id),
    setTimeout: (f, ms) => setTimeout(f, ms),
    getSelection: () => document.getSelection(),
    cancelAnimationFrame: (i) => frames.delete(i),
    matchMedia: () => mq,
    // Run the pending frames at time t.
    tick(t) {
      const fs = [...frames.values()];
      frames.clear();
      fs.forEach((f) => f(t));
    },
    // Run frames from `from` to `to` every 16 ms.
    run(from, to) {
      for (let t = from; t <= to; t += 16) win.tick(t);
      win.tick(to);
    },
    pending: () => frames.size,
    setReduced(on) {
      mq.matches = on;
      listeners.forEach((f) => f({ matches: on }));
    },
    visible(on) {
      ios.forEach((o) => o.cb([{ isIntersecting: on }]));
    },
  };
  if (io)
    win.IntersectionObserver = class {
      constructor(cb) {
        this.cb = cb;
        ios.push(this);
      }
      observe() {}
    };
  return win;
}

// Home "how it works": 4 steps, the first holds the address form.
function home({ ms = "", active = 0, pics = true, head = false } = {}) {
  document.body.innerHTML = `
    <section data-steps ${ms ? `data-steps-ms="${ms}"` : ""}>
      <div class="list">${[0, 1, 2, 3]
        .map(
          (i) => `<div data-steps-item class="step${i === active ? " is-active" : ""}">
            <h3 ${head ? "data-steps-head" : ""}>Step ${i + 1}</h3><div class="track"><div data-steps-bar></div></div>
            <div class="panel"><div><p>Text ${i}</p>${
              i === 0 ? `<form><label for="addr">Address</label><input id="addr" name="address"><button>Go</button><a href="/x">More</a></form>` : ""
            }</div></div></div>`,
        )
        .join("")}</div>
      ${pics ? [0, 1, 2, 3].map((i) => `<img data-steps-pic class="${i === active ? "is-active" : ""}" alt="">`).join("") : ""}
    </section>`;
  const root = document.querySelector("[data-steps]");
  return {
    root,
    items: [...root.querySelectorAll("[data-steps-item]")],
    bars: [...root.querySelectorAll("[data-steps-bar]")],
    pics: [...root.querySelectorAll("[data-steps-pic]")],
  };
}

const activeIdx = (els) => els.findIndex((el) => el.classList.contains("is-active"));
const scale = (bar) => {
  const m = /scaleX\(([-\d.e]+)\)/.exec(bar.style.transform);
  return m ? +m[1] : NaN;
};
const flush = () => new Promise((r) => setTimeout(r, 0));
const mouse = (el, type) => {
  const e = new window.PointerEvent(type, { pointerType: "mouse", bubbles: type === "pointerover" });
  el.dispatchEvent(e);
};

let win;
beforeEach(() => {
  win = makeWin();
});

describe("init", () => {
  it("marks ready, sets roles and ARIA, keeps the markup's active step", () => {
    const { root, items, bars, pics } = home({ active: 0 });
    initStepsAutoplay(document, win);
    expect(root.hasAttribute("data-steps-ready")).toBe(true);
    expect(root.hasAttribute("data-steps-reduced")).toBe(false);
    items.forEach((it, i) => {
      expect(it.getAttribute("role")).toBe("button");
      expect(it.getAttribute("tabindex")).toBe("0");
      expect(it.getAttribute("aria-expanded")).toBe(String(i === 0));
    });
    expect(activeIdx(items)).toBe(0);
    expect(activeIdx(pics)).toBe(0);
    bars.forEach((b) => {
      expect(b.style.transformOrigin).toBe("left");
      expect(scale(b)).toBe(0);
    });
    initStepsAutoplay(document, win); // idempotent
    expect(win.pending()).toBe(1);
  });

  it("starts from the item marked .is-active, else the first", () => {
    let s = home({ active: 2 });
    initStepsAutoplay(document, win);
    expect(activeIdx(s.items)).toBe(2);
    expect(activeIdx(s.pics)).toBe(2);
    s = home({ active: -1 });
    initStepsAutoplay(document, makeWin());
    expect(activeIdx(s.items)).toBe(0);
    expect(activeIdx(s.pics)).toBe(0);
  });

  it("works without photos; ignores a nested [data-steps]", () => {
    document.body.innerHTML = `<div data-steps id="a"><div data-steps-item>
      <div data-steps id="b"><div data-steps-item><div data-steps-bar id="inner-bar"></div></div><div data-steps-item></div></div>
      <div data-steps-bar id="outer-bar"></div></div>
      <div data-steps-item><div data-steps-bar></div></div></div>`;
    initStepsAutoplay(document, win);
    const a = document.getElementById("a");
    const b = document.getElementById("b");
    expect(a.querySelectorAll(":scope > [data-steps-item]").length).toBe(2);
    expect([...a.querySelectorAll(":scope > [data-steps-item]")].map((x) => x.getAttribute("aria-expanded"))).toEqual([
      "true",
      "false",
    ]);
    expect([...b.querySelectorAll("[data-steps-item]")].map((x) => x.getAttribute("aria-expanded"))).toEqual([
      "true",
      "false",
    ]);
    b.querySelectorAll("[data-steps-item]")[1].click(); // inner pick leaves the outer root alone
    const outer = [...a.querySelectorAll(":scope > [data-steps-item]")];
    expect(outer.map((x) => x.classList.contains("is-active"))).toEqual([true, false]);
    expect(win.pending()).toBe(2); // one loop per root
    win.tick(0);
    win.run(0, 7000);
    expect(outer.map((x) => x.classList.contains("is-active"))).toEqual([false, true]);
    // the outer root's bar list has only its own bars
    expect(document.getElementById("outer-bar").style.transform).toBe("scaleX(0)");
    win.run(7000, 7000 + 3500);
    expect(document.getElementById("inner-bar").style.transform).toBe("scaleX(0.5)"); // inner wrapped to step 1, not overwritten by the outer root
    expect(document.getElementById("outer-bar").style.transform).toBe("scaleX(0)"); // outer step 2 active
  });

  it("a single step never advances; a missing bar is fine", () => {
    document.body.innerHTML = `<div data-steps><div data-steps-item class="is-active">Only</div></div>`;
    initStepsAutoplay(document, win);
    expect(win.pending()).toBe(0);
    document.querySelector("[data-steps-item]").click();
    expect(win.pending()).toBe(0);
  });

  it("with [data-steps-head], the head gets the button role, the item none", () => {
    const { items } = home({ head: true });
    initStepsAutoplay(document, win);
    items.forEach((it, i) => {
      const h = it.querySelector("[data-steps-head]");
      expect(it.hasAttribute("role")).toBe(false);
      expect(it.hasAttribute("tabindex")).toBe(false);
      expect(h.getAttribute("role")).toBe("button");
      expect(h.getAttribute("tabindex")).toBe("0");
      expect(h.getAttribute("aria-expanded")).toBe(String(i === 0));
    });
    const e = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    items[2].querySelector("[data-steps-head]").dispatchEvent(e);
    expect(activeIdx(items)).toBe(2);
    expect(items[2].querySelector("[data-steps-head]").getAttribute("aria-expanded")).toBe("true");
    items[3].querySelector("p").click(); // the whole item still opens on click
    expect(activeIdx(items)).toBe(3);
  });

  it("a root without items is left alone", () => {
    document.body.innerHTML = `<div data-steps></div>`;
    initStepsAutoplay(document, win);
    expect(document.querySelector("[data-steps]").hasAttribute("data-steps-ready")).toBe(false);
  });
});

describe("autoplay", () => {
  it("fills the bar linearly over 7000 ms, then opens the next step", () => {
    const { items, bars, pics } = home();
    initStepsAutoplay(document, win);
    win.tick(0);
    win.run(0, 3500);
    expect(scale(bars[0])).toBeCloseTo(0.5, 5);
    win.run(3500, 6984);
    expect(activeIdx(items)).toBe(0);
    win.run(6984, 7000);
    expect(activeIdx(items)).toBe(1);
    expect(activeIdx(pics)).toBe(1);
    expect(items[1].getAttribute("aria-expanded")).toBe("true");
    expect(items[0].getAttribute("aria-expanded")).toBe("false");
    expect(scale(bars[0])).toBe(0);
    expect(scale(bars[1])).toBe(0);
    win.run(7000, 7000 + 1750);
    expect(scale(bars[1])).toBeCloseTo(0.25, 5);
  });

  it("wraps from the last step to the first", () => {
    const { items } = home({ active: 3 });
    initStepsAutoplay(document, win);
    win.tick(0);
    win.run(0, 7000);
    expect(activeIdx(items)).toBe(0);
  });

  it("data-steps-ms overrides the step time", () => {
    const { items, bars } = home({ ms: "2000" });
    initStepsAutoplay(document, win);
    win.tick(0);
    win.run(0, 1000);
    expect(scale(bars[0])).toBeCloseTo(0.5, 5);
    win.run(1000, 2000);
    expect(activeIdx(items)).toBe(1);
  });

  it("does not count time while frames stall for long (clamped)", () => {
    const { bars } = home();
    initStepsAutoplay(document, win);
    win.tick(0);
    win.tick(60000); // one huge gap counts at most 500 ms
    expect(scale(bars[0])).toBeCloseTo(500 / 7000, 5);
  });
});

describe("click and keys", () => {
  it("click opens that step and restarts its count", () => {
    const { items, bars, pics } = home();
    initStepsAutoplay(document, win);
    win.tick(0);
    win.run(0, 5000);
    items[2].querySelector("h3").click();
    expect(activeIdx(items)).toBe(2);
    expect(activeIdx(pics)).toBe(2);
    expect(scale(bars[0])).toBe(0);
    expect(scale(bars[2])).toBe(0);
    win.run(5000, 5000 + 3500);
    expect(scale(bars[2])).toBeCloseTo(0.5, 5);
    win.run(8500, 12000);
    expect(activeIdx(items)).toBe(3);
  });

  it("click on the active step (outside its controls) restarts its count", () => {
    const { items, bars } = home();
    initStepsAutoplay(document, win);
    win.tick(0);
    win.run(0, 3500);
    items[0].querySelector("p").click();
    expect(activeIdx(items)).toBe(0);
    expect(scale(bars[0])).toBe(0);
  });

  it("clicks on the active step's own controls change nothing", () => {
    const { items, bars } = home();
    initStepsAutoplay(document, win);
    win.tick(0);
    win.run(0, 3500);
    items[0].querySelector("form").addEventListener("submit", (e) => e.preventDefault());
    for (const q of ["input", "button", "a", "label"]) {
      const el = items[0].querySelector(q);
      el.addEventListener("click", (e) => e.preventDefault(), { once: true });
      el.click();
      expect(activeIdx(items)).toBe(0);
      expect(scale(bars[0])).toBeCloseTo(0.5, 5);
    }
  });

  it.each(["Enter", " "])("%j on a focused step opens it", (key) => {
    const { items } = home();
    initStepsAutoplay(document, win);
    const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    items[1].dispatchEvent(e);
    expect(activeIdx(items)).toBe(1);
    expect(e.defaultPrevented).toBe(true);
  });

  it("keys typed in the address field never reach the step", () => {
    const { items } = home();
    initStepsAutoplay(document, win);
    items[0].querySelector("h3").click();
    const input = items[0].querySelector("input");
    for (const key of [" ", "Enter"]) {
      const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      input.dispatchEvent(e);
      expect(e.defaultPrevented).toBe(false);
    }
    expect(activeIdx(items)).toBe(0);
  });
});

describe("pause", () => {
  it("mouse over a step freezes the bar; leaving the root resumes where it was", () => {
    const { root, items, bars } = home();
    initStepsAutoplay(document, win);
    win.tick(0);
    win.run(0, 3500);
    mouse(items[0].querySelector("h3"), "pointerover");
    expect(win.pending()).toBe(0);
    win.run(3500, 20000);
    expect(scale(bars[0])).toBeCloseTo(0.5, 5);
    expect(activeIdx(items)).toBe(0);
    mouse(root, "pointerleave");
    win.tick(20000); // first frame after resume only starts timing
    win.run(20000, 21750);
    expect(scale(bars[0])).toBeCloseTo(0.75, 5);
  });

  it("mouse over a photo does not pause; moving from a step to a photo resumes", () => {
    const { items, bars, pics } = home();
    initStepsAutoplay(document, win);
    win.tick(0);
    mouse(pics[0], "pointerover");
    win.run(0, 1750);
    expect(scale(bars[0])).toBeCloseTo(0.25, 5);
    mouse(items[0], "pointerover");
    expect(win.pending()).toBe(0);
    win.run(1750, 20000);
    expect(scale(bars[0])).toBeCloseTo(0.25, 5);
    mouse(pics[0], "pointerover");
    win.tick(20000); // first frame after resume only starts timing
    win.run(20000, 21750);
    expect(scale(bars[0])).toBeCloseTo(0.5, 5);
  });

  it("touch and pen pointers do not pause", () => {
    const { items, bars } = home();
    initStepsAutoplay(document, win);
    win.tick(0);
    for (const pointerType of ["touch", "pen"])
      items[0].dispatchEvent(new window.PointerEvent("pointerover", { pointerType, bubbles: true }));
    win.run(0, 3500);
    expect(scale(bars[0])).toBeCloseTo(0.5, 5);
  });

  it("a click while hovered opens the step and keeps it frozen at 0", () => {
    const { root, items, bars } = home();
    initStepsAutoplay(document, win);
    win.tick(0);
    mouse(items[0], "pointerover");
    items[1].click();
    expect(activeIdx(items)).toBe(1);
    expect(win.pending()).toBe(0);
    expect(scale(bars[1])).toBe(0);
  });

  it("off screen pauses (IntersectionObserver)", () => {
    const { bars } = home();
    initStepsAutoplay(document, win);
    win.visible(true);
    win.tick(0);
    win.run(0, 1750);
    win.visible(false);
    win.run(1750, 30000);
    expect(scale(bars[0])).toBeCloseTo(0.25, 5);
    win.visible(true);
    win.tick(30000);
    win.run(30000, 31750);
    expect(scale(bars[0])).toBeCloseTo(0.5, 5);
  });

  it("hidden tab pauses", () => {
    const { bars } = home();
    initStepsAutoplay(document, win);
    win.tick(0);
    win.run(0, 1750);
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
    win.run(1750, 30000);
    expect(scale(bars[0])).toBeCloseTo(0.25, 5);
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    document.dispatchEvent(new Event("visibilitychange"));
    win.tick(30000);
    win.run(30000, 31750);
    expect(scale(bars[0])).toBeCloseTo(0.5, 5);
  });

  it("focus in the address field pauses; leaving it restarts the step's count", async () => {
    const { items, bars } = home();
    initStepsAutoplay(document, win);
    win.tick(0);
    win.run(0, 6000);
    const input = items[0].querySelector("input");
    input.focus();
    win.run(6000, 30000);
    expect(scale(bars[0])).toBeCloseTo(6000 / 7000, 5);
    input.blur(); // e.g. a suggestion picked from the dropdown outside the root
    await flush();
    expect(scale(bars[0])).toBe(0);
    win.tick(30000);
    win.run(30000, 31750);
    expect(scale(bars[0])).toBeCloseTo(0.25, 5);
    expect(activeIdx(items)).toBe(0);
  });

  it("the window losing focus keeps a focused field's pause", async () => {
    const { items, bars } = home();
    initStepsAutoplay(document, win);
    win.tick(0);
    win.run(0, 1750);
    const input = items[0].querySelector("input");
    input.focus();
    const hasFocus = document.hasFocus;
    document.hasFocus = () => false;
    try {
      // what a browser fires on alt-tab: focusout with no relatedTarget, activeElement kept
      input.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
      await flush();
      win.run(1750, 30000);
      expect(scale(bars[0])).toBeCloseTo(0.25, 5);
      expect(win.pending()).toBe(0);
    } finally {
      document.hasFocus = hasFocus;
    }
  });

  it("keyboard focus on a control in a closed step opens that step", () => {
    const { items } = home({ active: 2 });
    initStepsAutoplay(document, win);
    items[0].querySelector("a").focus();
    expect(activeIdx(items)).toBe(0);
  });

  it("focus on a step (not a field) does not pause", () => {
    const { items, bars } = home();
    initStepsAutoplay(document, win);
    win.tick(0);
    // a tap/click focus is not :focus-visible (happy-dom matches it always)
    const m = items[0].matches.bind(items[0]);
    items[0].matches = (q) => (q === ":focus-visible" ? false : m(q));
    items[0].focus();
    win.run(0, 1750);
    expect(scale(bars[0])).toBeCloseTo(0.25, 5);
  });

  it("keyboard focus (:focus-visible) on a step pauses", () => {
    const { items, bars } = home();
    initStepsAutoplay(document, win);
    win.tick(0);
    win.run(0, 1750);
    const m = items[1].matches.bind(items[1]);
    items[1].matches = (q) => (q === ":focus-visible" ? true : m(q));
    items[1].focus();
    win.run(1750, 30000);
    expect(scale(bars[0])).toBeCloseTo(0.25, 5);
    expect(activeIdx(items)).toBe(0); // focusing a head does not open it
  });

  it("works without IntersectionObserver", () => {
    win = makeWin({ io: false });
    const { items } = home();
    initStepsAutoplay(document, win);
    win.tick(0);
    win.run(0, 7000);
    expect(activeIdx(items)).toBe(1);
  });
});

describe("prefers-reduced-motion", () => {
  it("no autoplay, bars hidden at 0, clicks still work", () => {
    win = makeWin({ reduced: true });
    const { root, items, bars } = home();
    initStepsAutoplay(document, win);
    expect(root.hasAttribute("data-steps-reduced")).toBe(true);
    expect(win.pending()).toBe(0);
    bars.forEach((b) => {
      expect(b.style.visibility).toBe("hidden");
      expect(scale(b)).toBe(0);
    });
    items[2].click();
    expect(activeIdx(items)).toBe(2);
    expect(win.pending()).toBe(0);
    expect(scale(bars[2])).toBe(0);
  });

  it("is followed live", () => {
    const { root, items, bars } = home();
    initStepsAutoplay(document, win);
    win.tick(0);
    win.run(0, 3500);
    win.setReduced(true);
    expect(root.hasAttribute("data-steps-reduced")).toBe(true);
    expect(win.pending()).toBe(0);
    expect(scale(bars[0])).toBe(0);
    expect(bars[0].style.visibility).toBe("hidden");
    win.setReduced(false);
    expect(root.hasAttribute("data-steps-reduced")).toBe(false);
    expect(bars[0].style.visibility).toBe("");
    win.tick(50000);
    win.run(50000, 57000);
    expect(activeIdx(items)).toBe(1);
  });
});
