import { describe, it, expect, beforeEach, vi } from "vitest";
import { initKeyboardScroll } from "../src/keyboard-scroll.js";

beforeEach(() => {
  document.body.innerHTML = "";
});

// happy-dom has no layout, so the widths are given by hand.
function size(el, scroll, client) {
  Object.defineProperty(el, "scrollWidth", { value: scroll, configurable: true });
  Object.defineProperty(el, "clientWidth", { value: client, configurable: true });
}

function article(inner = "<table></table>", attrs = "") {
  document.body.innerHTML = `
    <h2>Intro</h2>
    <div class="bp--rich"><h3>What it
      costs</h3><div><div class="bl-tbl__wrap" ${attrs}>${inner}</div></div><h3>After</h3></div>`;
  return document.querySelector(".bl-tbl__wrap");
}
const attrs = (el) => ["tabindex", "role", "aria-label"].map((n) => el.getAttribute(n));

describe("scrolling boxes", () => {
  it("makes an overflowing box a named Tab stop", () => {
    const el = article();
    size(el, 600, 335);
    initKeyboardScroll();
    expect(attrs(el)).toEqual(["0", "region", "What it costs"]);
  });

  it("leaves a box that fits alone, and follows the window as it is resized", () => {
    const el = article();
    size(el, 335, 335);
    initKeyboardScroll();
    expect(attrs(el)).toEqual([null, null, null]);
    size(el, 600, 335);
    window.dispatchEvent(new Event("resize"));
    expect(attrs(el)).toEqual(["0", "region", "What it costs"]);
    size(el, 600, 600);
    window.dispatchEvent(new Event("resize"));
    expect(attrs(el)).toEqual([null, null, null]);
  });

  it("skips a box with a link inside: the link already takes the focus", () => {
    const el = article('<a href="/x">x</a>');
    size(el, 600, 335);
    initKeyboardScroll();
    expect(attrs(el)).toEqual([null, null, null]);
  });

  it("skips a box whose markup already has a tabindex", () => {
    const el = article("", 'tabindex="-1"');
    size(el, 600, 335);
    initKeyboardScroll();
    expect(attrs(el)).toEqual(["-1", null, null]);
  });

  it("falls back to a plain name when no heading comes before", () => {
    document.body.innerHTML = '<div class="sl-vs__scroll"></div><h2>Later</h2>';
    const el = document.querySelector(".sl-vs__scroll");
    size(el, 600, 335);
    initKeyboardScroll();
    expect(el.getAttribute("aria-label")).toBe("Scrollable content");
  });
});

describe("blog filter", () => {
  function filter(keyboard) {
    document.body.innerHTML =
      '<form fs-list-element="filters"><label><input type="radio"><span>News</span></label></form>';
    const label = document.querySelector("label");
    const input = document.querySelector("input");
    label.scrollIntoView = vi.fn();
    input.matches = (s) => (s === ":focus-visible" ? keyboard : Element.prototype.matches.call(input, s));
    initKeyboardScroll();
    input.dispatchEvent(new Event("focusin", { bubbles: true }));
    return label.scrollIntoView;
  }

  it("brings the focused category into view for the keyboard", () => {
    expect(filter(true)).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
  });

  it("does not move the row on a mouse click", () => {
    expect(filter(false)).not.toHaveBeenCalled();
  });
});
