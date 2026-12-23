/* Keyboard access to areas that scroll sideways.

   1. Tables and card rows. Chrome (132+) and Firefox let Tab stop on a
      scrolling box and the arrow keys scroll it; Safari does not. While such a
      box overflows and holds nothing focusable of its own, it gets
      tabindex="0", role="region" and a name: the nearest heading before it.
      When it stops overflowing (a wider window) the three are taken off again,
      so there is no empty Tab stop on desktop. A box whose markup already has a
      tabindex is left alone.
   2. The blog category filter ([fs-list-element="filters"]). When the keyboard
      moves to a category that is only half in view on a phone, the browser does
      not scroll the row, so this script brings the whole label into view.
      Showing the radios to the keyboard is CSS on the page, not here.

   The focus ring is the site's own :focus-visible rule.

   Binds to classes, not data-* (the repo rule): most of the boxes sit in CMS
   article bodies, where every edit goes straight to production. */

const BOXES = [
  ".bp--rich .bl-tbl__wrap",
  '.bp--rich div[style*="overflow-x"]',
  ".apm--06__rail",
  ".srv-amn__row",
  ".sell-owners__track",
  ".grl-who__rail",
  ".sl-vs__scroll"
].join(",");
const FOCUSABLE = "a[href],button,input,select,textarea,[tabindex]";
const FILTERS = '[fs-list-element="filters"]';

// Text of the nearest h2–h4 that comes before the element in the document.
export function headingBefore(el) {
  let name = "";
  for (const h of el.ownerDocument.querySelectorAll("h2,h3,h4")) {
    if (!(h.compareDocumentPosition(el) & 4)) break; // 4 = el follows h
    name = h.textContent.trim().replace(/\s+/g, " ") || name;
  }
  return name || "Scrollable content";
}

export function initKeyboardScroll(doc = document) {
  const win = doc.defaultView;
  const boxes = [...doc.querySelectorAll(BOXES)].filter(
    (el) => !el.hasAttribute("tabindex") && !el.querySelector(FOCUSABLE)
  );

  const update = () =>
    boxes.forEach((el) => {
      if (el.scrollWidth > el.clientWidth + 1) {
        if (el.hasAttribute("tabindex")) return;
        el.setAttribute("tabindex", "0");
        el.setAttribute("role", "region");
        el.setAttribute("aria-label", headingBefore(el));
      } else {
        ["tabindex", "role", "aria-label"].forEach((name) => el.removeAttribute(name));
      }
    });

  if (boxes.length) {
    update();
    win.addEventListener("load", update);
    win.addEventListener("resize", update);
  }

  doc.querySelectorAll(FILTERS).forEach((filters) =>
    filters.addEventListener("focusin", (e) => {
      const label = e.target.matches(":focus-visible") && e.target.closest("label");
      if (label) label.scrollIntoView({ block: "nearest", inline: "nearest" });
    })
  );
}

if (typeof window !== "undefined") {
  window.addEventListener("DOMContentLoaded", () => initKeyboardScroll());
}
