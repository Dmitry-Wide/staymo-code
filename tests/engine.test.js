import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  isFilled,
  isResolvedAddress,
  validateStartInputs,
  isValidEmail,
  validateContact,
  validateStep3,
  progressWidth,
  hasStartPrefill,
  initStepper,
  keyboardButton,
  isCovered,
  READY_GUARD_MS,
} from "../src/engine.js";

describe("isValidEmail", () => {
  it("accepts well-formed, rejects malformed", () => {
    expect(isValidEmail("a@b.io")).toBe(true);
    expect(isValidEmail("nope")).toBe(false);
    expect(isValidEmail("a@b")).toBe(false);
    expect(isValidEmail("")).toBe(false);
  });
});

describe("validateContact (aka validateStep3)", () => {
  it("is the same function under both names", () => {
    expect(validateStep3).toBe(validateContact);
  });
  it("false until name+email+phone+consent valid", () => {
    document.body.innerHTML = `<div id="s">
      <input data-input="full-name"><input data-input="email">
      <input data-input="phone"><input type="checkbox" data-input="consent"></div>`;
    const s = document.getElementById("s");
    expect(validateContact(s)).toBe(false);
    s.querySelector('[data-input="full-name"]').value = "Jane";
    s.querySelector('[data-input="email"]').value = "jane@x.io";
    s.querySelector('[data-input="phone"]').value = "07700900123";
    s.querySelector('[data-input="consent"]').checked = true;
    expect(validateContact(s)).toBe(true);
  });
});

beforeEach(() => {
  document.body.innerHTML = "";
  delete window.estGoTo;
  window.history.pushState({}, "", "/"); // reset URL prefill params between tests
  document.documentElement.classList.remove("est-prefill", "est-ready");
});

describe("hasStartPrefill", () => {
  it("true only when address + postal-code + beds are all present", () => {
    expect(hasStartPrefill("?address=a&postal-code=SW1A1AA&beds=2")).toBe(true);
    expect(hasStartPrefill("?address=a&beds=2")).toBe(false);
    expect(hasStartPrefill("?postal-code=SW1A1AA&beds=2")).toBe(false);
    expect(hasStartPrefill("")).toBe(false);
  });
});

describe("isFilled", () => {
  it("true when value present, false when empty/null", () => {
    const i = document.createElement("input");
    i.value = "x";
    expect(isFilled(i)).toBe(true);
    i.value = "  ";
    expect(isFilled(i)).toBe(false);
    expect(isFilled(null)).toBe(false);
  });
});

describe("isResolvedAddress", () => {
  it("true only for a dropdown pick or a resolved postcode; false for bare text", () => {
    const a = document.createElement("input");
    expect(isResolvedAddress(a, null)).toBe(false); // empty
    a.value = "123123";
    expect(isResolvedAddress(a, null)).toBe(false); // typed junk, no postcode
    const p = document.createElement("input");
    p.value = "SW1V 1AE";
    expect(isResolvedAddress(a, p)).toBe(true); // resolved postcode
    p.value = "";
    a.dataset.placeSelected = "1";
    expect(isResolvedAddress(a, p)).toBe(true); // dropdown pick, no postcode needed
  });
});

describe("validateStartInputs", () => {
  it("marks invalid and returns false until address is resolved + beds filled", () => {
    const a = document.createElement("input");
    const r = document.createElement("input");
    const p = document.createElement("input");
    expect(validateStartInputs(a, r, p)).toBe(false);
    expect(a.getAttribute("data-invalid")).toBe("true");
    // bare address text is not enough — needs a resolved postcode or a dropdown pick
    a.value = "addr";
    r.value = "2";
    expect(validateStartInputs(a, r, p)).toBe(false);
    expect(a.getAttribute("data-invalid")).toBe("true");
    p.value = "SW1V 1AE";
    expect(validateStartInputs(a, r, p)).toBe(true);
    expect(a.getAttribute("data-invalid")).toBe(null);
  });
});

describe("progressWidth", () => {
  it("maps 0-based step to width within count", () => {
    expect(progressWidth(0, 4)).toBe("25%");
    expect(progressWidth(1, 4)).toBe("50%");
    expect(progressWidth(3, 4)).toBe("100%");
    expect(progressWidth(2, 6)).toBe("50%");
  });
});

// Data-driven fixture: address step (start-start-button) + (nSteps-2) radio steps +
// contact step (start-ready-button). All steps carry a bare `start-step`.
function funnelFixture(nSteps = 4) {
  const photos = Array.from(
    { length: nSteps },
    (_, i) => `<span start-photo data-step="${i}"></span>`
  ).join("");
  const mid = Array.from(
    { length: nSteps - 2 },
    () =>
      `<div start-step><label><input type="radio" name="r"></label><button start-next></button><button start-step-back></button><div start-step-error></div></div>`
  ).join("");
  document.body.innerHTML = `
    <div start-frame>
      ${photos}
      <div start-step>
        <input start-start-button type="button">
        <input data-input-id="address-search"><input data-input-id="postal-code-result"><input data-rooms-input>
      </div>
      ${mid}
      <div start-step>
        <input data-input="full-name"><input data-input="email"><input data-input="phone">
        <input type="checkbox" data-input="consent">
        <button start-ready-button></button><button start-step-back></button><div start-step-error></div>
      </div>
      <span start-progress-fill></span><span start-step-counter></span>
    </div>
    <div start-loading><span start-loading-step></span><span start-loading-step></span></div>
    <div start-result><button start-restart></button></div>
    <div start-noresults></div>`;
}

const steps = () => document.querySelectorAll("[start-frame] [start-step]");
const stepEl = (i) => steps()[i];
const stepActive = (i) => stepEl(i).classList.contains("is-active");
const active = (sel) => document.querySelector(sel).classList.contains("is-active");
const width = () => document.querySelector("[start-progress-fill]").style.width;

function fillAddress() {
  document.querySelector('[data-input-id="address-search"]').value = "addr";
  // a resolved postcode marks the address as real (soft gate)
  document.querySelector('[data-input-id="postal-code-result"]').value = "SW1V 1AE";
  document.querySelector("[data-rooms-input]").value = "2";
}
function fillContact() {
  document.querySelector('[data-input="full-name"]').value = "Jane Doe";
  document.querySelector('[data-input="email"]').value = "jane@x.io";
  document.querySelector('[data-input="phone"]').value = "07700900123";
  document.querySelector('[data-input="consent"]').checked = true;
}

describe("initStepper — funnel flow", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("starts on step0: frame + step0 + photo0 active, progress 25%", () => {
    funnelFixture();
    initStepper();
    expect(active("[start-frame]")).toBe(true);
    expect(stepActive(0)).toBe(true);
    expect(active('[start-photo][data-step="0"]')).toBe(true);
    expect(stepActive(1)).toBe(false);
    expect(width()).toBe("25%");
  });

  it("marks the initially active frame/step/photo with data-est-still (no entrance replay)", () => {
    funnelFixture();
    initStepper();
    const still = (el) => el.hasAttribute("data-est-still");
    expect(still(document.querySelector("[start-frame]"))).toBe(true);
    expect(still(stepEl(0))).toBe(true);
    expect(still(document.querySelector('[start-photo][data-step="0"]'))).toBe(true);
    expect(still(stepEl(1))).toBe(false);
    expect(still(document.querySelector('[start-photo][data-step="1"]'))).toBe(false);
    expect(still(document.querySelector("[start-loading]"))).toBe(false);
    expect(document.documentElement.classList.contains("est-ready")).toBe(true);
  });

  it("drops data-est-still on a real state change; unchanged frame keeps it", () => {
    funnelFixture();
    fillAddress();
    initStepper();
    const still = (el) => el.hasAttribute("data-est-still");
    document.querySelector("[start-start-button]").click();
    expect(stepActive(1)).toBe(true);
    expect(still(stepEl(0))).toBe(false);
    expect(still(stepEl(1))).toBe(false);
    expect(still(document.querySelector('[start-photo][data-step="0"]'))).toBe(false);
    expect(still(document.querySelector("[start-frame]"))).toBe(true);
  });

  it("showFinal drops the frame marker; going back re-animates the frame", () => {
    funnelFixture();
    initStepper();
    const frame = document.querySelector("[start-frame]");
    window.estGoTo("result");
    expect(active("[start-result]")).toBe(true);
    expect(frame.hasAttribute("data-est-still")).toBe(false);
    expect(document.querySelector("[start-result]").hasAttribute("data-est-still")).toBe(false);
    window.estGoTo(0);
    expect(active("[start-frame]")).toBe(true);
    expect(frame.hasAttribute("data-est-still")).toBe(false);
  });

  it("pushes funnel events to dataLayer: steps, submit, outcome; no personal data", () => {
    funnelFixture();
    fillAddress();
    delete window.dataLayer;
    initStepper();
    document.querySelector("[start-start-button]").click();
    stepEl(1).querySelector("[start-next]").click(); // no radio -> stays, no event
    stepEl(1).querySelector('input[type="radio"]').click();
    vi.advanceTimersByTime(200);
    stepEl(2).querySelector('input[type="radio"]').click();
    vi.advanceTimersByTime(200);
    fillContact();
    vi.advanceTimersByTime(READY_GUARD_MS);
    document.querySelector("[start-ready-button]").click();
    window.estGoTo("result");
    window.estGoTo("result"); // same screen again -> no duplicate
    expect(window.dataLayer).toEqual([
      { event: "est_step", step: 1, steps: 4 },
      { event: "est_step", step: 2, steps: 4 },
      { event: "est_step", step: 3, steps: 4 },
      { event: "est_step", step: 4, steps: 4 },
      { event: "est_loading" },
      { event: "est_result" },
    ]);
  });

  it("blocks step0 -> step1 when inputs empty", () => {
    funnelFixture();
    initStepper();
    document.querySelector("[start-start-button]").click();
    expect(stepActive(1)).toBe(false);
    expect(
      document.querySelector('[data-input-id="address-search"]').getAttribute("data-invalid")
    ).toBe("true");
  });

  it("blocks step0 -> step1 when address is typed but not resolved (e.g. '123123')", () => {
    funnelFixture();
    document.querySelector('[data-input-id="address-search"]').value = "123123";
    document.querySelector("[data-rooms-input]").value = "2";
    // no postcode filled, no dropdown pick -> not a real address
    initStepper();
    document.querySelector("[start-start-button]").click();
    expect(stepActive(1)).toBe(false);
    expect(
      document.querySelector('[data-input-id="address-search"]').getAttribute("data-invalid")
    ).toBe("true");
  });

  it("advances step0 -> step1 when filled: step1 + photo1 active, progress 50%, counter", () => {
    funnelFixture();
    fillAddress();
    initStepper();
    document.querySelector("[start-start-button]").click();
    expect(stepActive(1)).toBe(true);
    expect(stepActive(0)).toBe(false);
    expect(active('[start-photo][data-step="1"]')).toBe(true);
    expect(width()).toBe("50%");
    expect(document.querySelector("[start-step-counter]").textContent).toBe("2 of 4 steps");
  });

  it("starts past the address step when arriving with a full URL prefill (no flash)", () => {
    funnelFixture();
    window.history.pushState({}, "", "/?address=10+Downing+St&postal-code=SW1A+2AA&beds=2");
    initStepper();
    expect(stepActive(0)).toBe(false);
    expect(stepActive(1)).toBe(true);
    expect(width()).toBe("50%");
    expect(document.documentElement.classList.contains("est-ready")).toBe(true);
  });

  it("starts on step0 when the URL prefill is incomplete", () => {
    funnelFixture();
    window.history.pushState({}, "", "/?address=10+Downing+St"); // no postal-code/beds
    initStepper();
    expect(stepActive(0)).toBe(true);
    expect(stepActive(1)).toBe(false);
  });

  it("auto-advances step1 -> step2 -> step3 on radio change", () => {
    funnelFixture();
    fillAddress();
    initStepper();
    document.querySelector("[start-start-button]").click();
    const r1 = stepEl(1).querySelector('input[type="radio"]');
    r1.checked = true;
    r1.dispatchEvent(new Event("change", { bubbles: true }));
    vi.advanceTimersByTime(200);
    expect(stepActive(2)).toBe(true);
    const r2 = stepEl(2).querySelector('input[type="radio"]');
    r2.checked = true;
    r2.dispatchEvent(new Event("change", { bubbles: true }));
    vi.advanceTimersByTime(200);
    expect(stepActive(3)).toBe(true);
    expect(width()).toBe("100%");
  });

  it("derives count from DOM: 6 steps => step1 shows '2 of 6 steps'", () => {
    funnelFixture(6);
    fillAddress();
    initStepper();
    document.querySelector("[start-start-button]").click();
    expect(stepActive(1)).toBe(true);
    expect(document.querySelector("[start-step-counter]").textContent).toBe("2 of 6 steps");
    // last step is the contact step regardless of count
    for (let i = 1; i < 5; i++) {
      const r = stepEl(i).querySelector('input[type="radio"]');
      r.checked = true;
      r.dispatchEvent(new Event("change", { bubbles: true }));
      vi.advanceTimersByTime(200);
    }
    expect(stepActive(5)).toBe(true);
    expect(width()).toBe("100%");
    fillContact();
    vi.advanceTimersByTime(READY_GUARD_MS);
    document.querySelector("[start-ready-button]").click();
    expect(active("[start-loading]")).toBe(true);
  });

  it("contact submit (valid) shows loading and deactivates the frame", () => {
    funnelFixture();
    initStepper();
    window.estGoTo(3);
    fillContact();
    vi.advanceTimersByTime(READY_GUARD_MS);
    document.querySelector("[start-ready-button]").click();
    expect(active("[start-loading]")).toBe(true);
    expect(active("[start-frame]")).toBe(false);
  });

  it("Next without a selection shows error and does not advance", () => {
    funnelFixture();
    initStepper();
    window.estGoTo(1);
    stepEl(1).querySelector("[start-next]").click();
    expect(stepActive(2)).toBe(false);
    expect(stepEl(1).querySelector("[start-step-error]").classList.contains("is-active")).toBe(true);
  });

  it("contact submit (invalid) blocks loading and marks fields", () => {
    funnelFixture();
    initStepper();
    window.estGoTo(3);
    vi.advanceTimersByTime(READY_GUARD_MS);
    document.querySelector("[start-ready-button]").click();
    expect(active("[start-loading]")).toBe(false);
    expect(stepActive(3)).toBe(true);
    expect(document.querySelector('[data-input="email"]').getAttribute("data-invalid")).toBe("true");
    expect(document.querySelector('[data-input="consent"]').getAttribute("data-invalid")).toBe("true");
  });

  it("estGoTo drives result / noresults for the valuation module", () => {
    funnelFixture();
    initStepper();
    expect(typeof window.estGoTo).toBe("function");
    window.estGoTo("result");
    expect(active("[start-result]")).toBe(true);
    expect(active("[start-frame]")).toBe(false);
    window.estGoTo("noresults");
    expect(active("[start-result]")).toBe(false);
    expect(active("[start-noresults]")).toBe(true);
  });

  it("loading checklist reveals items one by one", () => {
    funnelFixture();
    initStepper();
    window.estGoTo("loading");
    const items = document.querySelectorAll("[start-loading-step]");
    vi.advanceTimersByTime(0);
    expect(items[0].classList.contains("is-active")).toBe(true);
    expect(items[1].classList.contains("is-active")).toBe(false);
    vi.advanceTimersByTime(700);
    expect(items[1].classList.contains("is-active")).toBe(true);
  });

  it("Next button advances even when the radio is already checked (post-Back)", () => {
    funnelFixture();
    initStepper();
    window.estGoTo(1);
    const r1 = stepEl(1).querySelector('input[type="radio"]');
    r1.checked = true;
    r1.dispatchEvent(new Event("change", { bubbles: true }));
    vi.advanceTimersByTime(200); // auto-advanced to step2
    stepEl(2).querySelector("[start-step-back]").click(); // back to step1
    expect(stepActive(1)).toBe(true);
    // radio still checked -> re-click fires no change; Next must still advance
    stepEl(1).querySelector("[start-next]").click();
    expect(stepActive(2)).toBe(true);
  });

  it("Start again from result returns to step0", () => {
    funnelFixture();
    initStepper();
    window.estGoTo("result");
    document.querySelector("[start-restart]").click();
    expect(stepActive(0)).toBe(true);
    expect(active("[start-frame]")).toBe(true);
    expect(active("[start-result]")).toBe(false);
  });

  it("back button returns step1 -> step0", () => {
    funnelFixture();
    initStepper();
    window.estGoTo(1);
    stepEl(1).querySelector("[start-step-back]").click();
    expect(stepActive(0)).toBe(true);
    expect(stepActive(1)).toBe(false);
  });
});

describe("keyboard access for div buttons", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const key = (el, k) =>
    el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));

  it("keyboardButton: role/tabindex + Enter/Space click; native controls untouched", () => {
    document.body.innerHTML = `<div id="d"></div><button id="b"></button>`;
    const d = document.getElementById("d");
    const b = document.getElementById("b");
    const onClick = vi.fn();
    d.addEventListener("click", onClick);
    keyboardButton(d);
    keyboardButton(d); // idempotent: no double binding
    keyboardButton(b);
    expect(d.getAttribute("role")).toBe("button");
    expect(d.getAttribute("tabindex")).toBe("0");
    expect(b.hasAttribute("tabindex")).toBe(false);
    key(d, "Enter");
    key(d, " ");
    key(d, "a");
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("div-based funnel passes by keyboard: Next/Back/restart get role+tabindex, Enter works", () => {
    funnelFixture();
    // live markup: the buttons are <div>s
    document.querySelectorAll("[start-next], [start-step-back], [start-ready-button], [start-restart]").forEach((el) => {
      const div = document.createElement("div");
      for (const a of el.attributes) div.setAttribute(a.name, a.value);
      el.replaceWith(div);
    });
    initStepper();
    const sels = ["[start-next]", "[start-step-back]", "[start-ready-button]", "[start-restart]"];
    sels.forEach((s) =>
      document.querySelectorAll(s).forEach((el) => {
        expect(el.getAttribute("role")).toBe("button");
        expect(el.getAttribute("tabindex")).toBe("0");
      })
    );
    window.estGoTo(1);
    stepEl(1).querySelector('input[type="radio"]').checked = true;
    key(stepEl(1).querySelector("[start-next]"), "Enter");
    expect(stepActive(2)).toBe(true);
    key(stepEl(2).querySelector("[start-step-back]"), " ");
    expect(stepActive(1)).toBe(true);
    window.estGoTo("result");
    key(document.querySelector("[start-restart]"), "Enter");
    expect(stepActive(0)).toBe(true);
  });
});

describe("isCovered", () => {
  it("covers inner London areas, whatever the postcode's shape", () => {
    for (const p of ["SW1V 1LW", "sw1v1lw", "E14", "e1 6an", "EC1A 1BB", "WC2N 5DU", "N1 9GU", "NW1", "SE1", "W1K 1AA"]) {
      expect(isCovered(p), p).toBe(true);
    }
  });
  it("covers the listed districts only, not their neighbours", () => {
    for (const p of ["EN3 4AA", "TW8 0AA", "HA9 0AA", "SL4", "GL5 1AA"]) expect(isCovered(p), p).toBe(true);
    for (const p of ["EN1 1AA", "TW1 1AA", "HA1 1AA", "SL1", "GL50 1AA", "CR0 1AA", "M1 1AE", "BR1", "WD6 1AA", "NG1 1AA"]) {
      expect(isCovered(p), p).toBe(false);
    }
  });
  it("leaves anything that is not a postcode to the service", () => {
    for (const p of ["", null, undefined, "London", "12345", "Test Street 5"]) expect(isCovered(p)).toBe(true);
  });
});

describe("coverage, failure screen, field errors, tap guard", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    window.history.pushState({}, "", "/");
    document.documentElement.classList.remove("est-prefill", "est-ready");
  });

  function newMarkup() {
    funnelFixture();
    document.querySelector("[start-noresults]").innerHTML = '<span data-output="address"></span><div start-restart></div>';
    document.body.insertAdjacentHTML("beforeend", "<div start-failed><div start-retry></div></div>");
    const contact = stepEl(3);
    for (const k of ["full-name", "email", "email-format", "phone", "phone-format", "consent"]) {
      contact.insertAdjacentHTML("beforeend", `<div start-field-error="${k}"></div>`);
    }
  }
  const put = (postcode) => {
    fillAddress();
    document.querySelector('[data-input-id="address-search"]').value = "1 High Street, Croydon";
    document.querySelector('[data-input-id="postal-code-result"]').value = postcode;
  };
  const errors = () =>
    [...document.querySelectorAll("[start-field-error].is-active")].map((e) => e.getAttribute("start-field-error"));
  const press = () => document.querySelector("[start-ready-button]").click();
  const set = (key, value) => {
    const el = document.querySelector(`[data-input="${key}"]`);
    el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const atContact = () => {
    initStepper();
    window.estGoTo(3);
    vi.advanceTimersByTime(READY_GUARD_MS);
  };

  it("an address outside the zone is refused at once, with the address shown", () => {
    newMarkup();
    put("CR0 1AA");
    initStepper();
    document.querySelector("[start-start-button]").click();
    expect(active("[start-noresults]")).toBe(true);
    expect(active("[start-frame]")).toBe(false);
    expect(document.querySelector('[start-noresults] [data-output="address"]').textContent).toBe("1 High Street, Croydon");
    document.querySelector("[start-restart]").click();
    expect(stepActive(0)).toBe(true);
  });

  it("an address outside the zone in the link is refused at once too", () => {
    newMarkup();
    window.history.pushState({}, "", "/?address=1+High+Street&postal-code=CR0+1AA&beds=2");
    document.documentElement.classList.add("est-prefill");
    initStepper();
    expect(active("[start-noresults]")).toBe(true);
    expect(active("[start-frame]")).toBe(false);
    expect(document.querySelector('[start-noresults] [data-output="address"]').textContent).toBe("1 High Street");
  });

  it("a covered address without an estimate shows the failure screen; Try again keeps the contacts", () => {
    newMarkup();
    put("SW1V 1AE");
    atContact();
    fillContact();
    press();
    expect(active("[start-loading]")).toBe(true);
    window.estGoTo("noresults");
    expect(active("[start-failed]")).toBe(true);
    expect(active("[start-noresults]")).toBe(false);
    document.querySelector("[start-retry]").click();
    expect(stepActive(3)).toBe(true);
    expect(active("[start-failed]")).toBe(false);
    expect(document.querySelector('[data-input="email"]').value).toBe("jane@x.io");
  });

  it("each field shows its own error, nothing else", () => {
    newMarkup();
    atContact();
    press();
    expect(errors()).toEqual(["full-name", "email", "phone", "consent"]);
    expect(stepEl(3).querySelector("[start-step-error]").classList.contains("is-active")).toBe(false);
    set("full-name", "Jane Doe");
    set("email", "jane@");
    set("phone", "0770");
    document.querySelector('[data-input="consent"]').checked = true;
    press();
    expect(errors()).toEqual(["email-format", "phone-format"]);
    expect(active("[start-loading]")).toBe(false);
  });

  it("editing a field clears only its own error", () => {
    newMarkup();
    atContact();
    press();
    set("email", "j");
    expect(errors()).toEqual(["full-name", "phone", "consent"]);
    expect(document.querySelector('[data-input="email"]').getAttribute("data-invalid")).toBe(null);
    const consent = document.querySelector('[data-input="consent"]');
    consent.checked = true;
    consent.dispatchEvent(new Event("change", { bubbles: true }));
    expect(errors()).toEqual(["full-name", "phone"]);
  });

  it("a press right after the contact step appears does nothing: no errors, no request", () => {
    newMarkup();
    initStepper();
    const later = vi.fn();
    document.querySelector("[start-ready-button]").addEventListener("click", later);
    window.estGoTo(3);
    fillContact();
    vi.advanceTimersByTime(READY_GUARD_MS - 1);
    press();
    expect(later).not.toHaveBeenCalled();
    expect(errors()).toEqual([]);
    expect(active("[start-loading]")).toBe(false);
    vi.advanceTimersByTime(1);
    press();
    expect(later).toHaveBeenCalledTimes(1);
    expect(active("[start-loading]")).toBe(true);
  });
});
