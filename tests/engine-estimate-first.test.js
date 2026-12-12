import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  initStepper,
  isValidPhone,
  isValidName,
  allAnswered,
  readAnswers,
  LOADING_MIN_MS,
  LOADING_MIN_MS_RM,
  PREFILL_WAIT_MS,
} from "../src/engine.js";

// Estimate-first funnel: address -> (loading) -> email step -> two questions -> call -> result.
function fixture({ consent = false } = {}) {
  const photos = [0, 1, 2, 3].map((i) => `<span start-photo data-step="${i}"></span>`).join("");
  const radios = (name, values) =>
    values.map((v) => `<label><input type="radio" name="${name}" value="${v}">${v}</label>`).join("");
  document.body.innerHTML = `
    <div start-frame>
      ${photos}
      <div start-step>
        <div start-start-button></div>
        <input data-input-id="address-search"><input data-input-id="postal-code-result"><input data-rooms-input>
      </div>
      <div start-step>
        <span data-output="estimate-range">Calculating…</span>
        <input type="email" data-input="email"><div start-field-error="email"></div>
        ${consent ? '<input type="checkbox" data-input="consent">' : ""}
        <div start-step-error></div>
        <div start-email-button><span class="inner">Show</span></div><div start-step-back></div>
      </div>
      <div start-step>
        ${radios("rental_duration", ["short_term", "mid_term"])}
        ${radios("hosting_readiness", ["now", "not_sure"])}
        <div start-skip></div><div start-step-back></div>
      </div>
      <div start-step>
        <input data-input="full-name"><div start-field-error="full-name"></div>
        <input type="tel" data-input="phone"><div start-field-error="phone"></div>
        <div start-call-button></div><div start-decline></div><div start-step-back></div>
      </div>
    </div>
    <div start-loading><span start-loading-step></span></div>
    <div start-result><div start-restart></div></div>
    <div start-noresults><div start-restart></div></div>`;
}

const stepEl = (i) => document.querySelectorAll("[start-frame] [start-step]")[i];
const stepActive = (i) => stepEl(i).classList.contains("is-active");
const active = (sel) => document.querySelector(sel).classList.contains("is-active");
const events = () => window.dataLayer.map((e) => e.event);
const $ = (s) => document.querySelector(s);

function fillAddress() {
  $('[data-input-id="address-search"]').value = "75 Marsh Wall";
  $('[data-input-id="postal-code-result"]').value = "E14 9WS";
  $("[data-rooms-input]").value = "1";
}
const flush = async () => {
  await vi.advanceTimersByTimeAsync(0);
};
function pick(name, value) {
  const r = $(`input[name="${name}"][value="${value}"]`);
  r.checked = true;
  r.dispatchEvent(new Event("change", { bubbles: true }));
}

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = "";
  delete window.estGoTo;
  window.dataLayer = [];
  window.history.pushState({}, "", "/");
});
afterEach(() => vi.useRealTimers());

describe("validators", () => {
  it("phone needs 9+ digits whatever the spacing; name 2+ chars", () => {
    expect(isValidPhone("07700 900123")).toBe(true);
    expect(isValidPhone("+44 7700 900")).toBe(true);
    expect(isValidPhone("0770 09")).toBe(false);
    expect(isValidPhone("")).toBe(false);
    expect(isValidName(" Jo ")).toBe(true);
    expect(isValidName("J")).toBe(false);
  });

  it("allAnswered: every radio group needs a pick; readAnswers gives values", () => {
    fixture();
    const s = stepEl(2);
    expect(allAnswered(s)).toBe(false);
    $('input[value="mid_term"]').checked = true;
    expect(allAnswered(s)).toBe(false);
    $('input[value="now"]').checked = true;
    expect(allAnswered(s)).toBe(true);
    expect(readAnswers(s)).toEqual({ rental_duration: "mid_term", hosting_readiness: "now" });
  });
});

describe("initStepper — estimate-first flow", () => {
  it("address -> loading + one staymo:address-ready, even on a double click", async () => {
    fixture();
    fillAddress();
    const ready = vi.fn();
    window.addEventListener("staymo:address-ready", ready);
    initStepper();
    $("[start-start-button]").click();
    $("[start-start-button]").click();
    await flush();
    expect(active("[start-loading]")).toBe(true);
    expect(active("[start-frame]")).toBe(false);
    expect(ready).toHaveBeenCalledTimes(1);
    expect(events()).toContain("est_loading");
    window.removeEventListener("staymo:address-ready", ready);
  });

  it("invalid address stays on the address step and sends nothing", async () => {
    fixture();
    const ready = vi.fn();
    window.addEventListener("staymo:address-ready", ready);
    initStepper();
    $("[start-start-button]").click();
    await flush();
    expect(stepActive(0)).toBe(true);
    expect(ready).not.toHaveBeenCalled();
    window.removeEventListener("staymo:address-ready", ready);
  });

  it("estGoTo('estimate') waits until loading has shown LOADING_MIN_MS", async () => {
    fixture();
    fillAddress();
    initStepper();
    $("[start-start-button]").click();
    await flush();
    await vi.advanceTimersByTimeAsync(300);
    window.estGoTo("estimate");
    expect(stepActive(1)).toBe(false);
    await vi.advanceTimersByTimeAsync(LOADING_MIN_MS - 300 - 1);
    expect(stepActive(1)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(stepActive(1)).toBe(true);
    expect(active("[start-photo][data-step=\"1\"]")).toBe(true);
    expect(events().filter((e) => e === "est_estimate_shown")).toHaveLength(1);
  });

  it("under reduced motion the wait is LOADING_MIN_MS_RM", async () => {
    window.matchMedia = vi.fn(() => ({ matches: true }));
    fixture();
    fillAddress();
    initStepper();
    $("[start-start-button]").click();
    await flush();
    await vi.advanceTimersByTimeAsync(300);
    window.estGoTo("estimate");
    expect(stepActive(1)).toBe(false);
    await vi.advanceTimersByTimeAsync(LOADING_MIN_MS_RM - 300 - 1);
    expect(stepActive(1)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(stepActive(1)).toBe(true);
    expect(active("[start-photo][data-step=\"1\"]")).toBe(true);
    expect(events().filter((e) => e === "est_estimate_shown")).toHaveLength(1);
    delete window.matchMedia;
  });

  it("estGoTo('estimate') after the minimum shows at once; noresults cancels a pending one", async () => {
    fixture();
    fillAddress();
    initStepper();
    $("[start-start-button]").click();
    await flush();
    await vi.advanceTimersByTimeAsync(LOADING_MIN_MS + 500);
    window.estGoTo("estimate");
    expect(stepActive(1)).toBe(true);

    window.estGoTo(0);
    $("[start-start-button]").click();
    await flush();
    window.estGoTo("estimate");
    window.estGoTo("noresults");
    await vi.advanceTimersByTimeAsync(LOADING_MIN_MS);
    expect(active("[start-noresults]")).toBe(true);
    expect(stepActive(1)).toBe(false);
  });

  it("URL prefill starts on loading; the auto-click sends the address; a bad prefill shows the address step", async () => {
    window.history.pushState({}, "", "/?address=a&postal-code=E14&beds=1");
    fixture();
    fillAddress();
    const ready = vi.fn();
    window.addEventListener("staymo:address-ready", ready);
    initStepper();
    expect(active("[start-loading]")).toBe(true);
    expect(stepActive(0)).toBe(false);
    $("[start-start-button]").click();
    await flush();
    expect(ready).toHaveBeenCalledTimes(1);
    window.removeEventListener("staymo:address-ready", ready);

    fixture();
    initStepper(); // inputs empty: the auto-click fails validation
    expect(active("[start-loading]")).toBe(true);
    $("[start-start-button]").click();
    await flush();
    expect(stepActive(0)).toBe(true);
  });

  it("email step: bad email shows its field error and stops the click; a good one moves on", async () => {
    fixture();
    initStepper();
    window.estGoTo(1);
    const seen = vi.fn();
    document.addEventListener("click", seen);
    $("[start-email-button] .inner").click();
    expect(stepActive(1)).toBe(true);
    expect($('[start-field-error="email"]').classList.contains("is-active")).toBe(true);
    expect($('[data-input="email"]').getAttribute("data-invalid")).toBe("true");
    expect(seen).not.toHaveBeenCalled();
    $('[data-input="email"]').value = "m.thompson@email.com";
    $("[start-email-button] .inner").click();
    expect(stepActive(2)).toBe(true);
    expect(seen).toHaveBeenCalledTimes(1);
    expect($('[start-field-error="email"]').classList.contains("is-active")).toBe(false);
    expect(events()).toContain("est_email_submitted");
    document.removeEventListener("click", seen);
  });

  it("email step with a consent checkbox needs it checked", () => {
    fixture({ consent: true });
    initStepper();
    window.estGoTo(1);
    $('[data-input="email"]').value = "a@b.io";
    $("[start-email-button]").click();
    expect(stepActive(1)).toBe(true);
    $('[data-input="consent"]').checked = true;
    $("[start-email-button]").click();
    expect(stepActive(2)).toBe(true);
  });

  it("Enter in the email field presses the step's button", () => {
    fixture();
    initStepper();
    window.estGoTo(1);
    const input = $('[data-input="email"]');
    input.value = "a@b.io";
    const ev = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    input.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(stepActive(2)).toBe(true);
  });

  it("questions: one answer waits, both advance; est_answers + staymo:answers carry the values", async () => {
    fixture();
    const answers = vi.fn();
    window.addEventListener("staymo:answers", answers);
    initStepper();
    window.estGoTo(2);
    pick("rental_duration", "short_term");
    await vi.advanceTimersByTimeAsync(500);
    expect(stepActive(2)).toBe(true);
    pick("hosting_readiness", "now");
    await vi.advanceTimersByTimeAsync(200);
    expect(stepActive(3)).toBe(true);
    expect(answers).toHaveBeenCalledTimes(1);
    expect(answers.mock.calls[0][0].detail).toEqual({ rental_duration: "short_term", hosting_readiness: "now" });
    expect(window.dataLayer).toContainEqual({ event: "est_answers", rental_duration: "short_term", hosting_readiness: "now" });
    window.removeEventListener("staymo:answers", answers);
  });

  it("Skip moves on without answers", () => {
    fixture();
    initStepper();
    window.estGoTo(2);
    $("[start-skip]").click();
    expect(stepActive(3)).toBe(true);
    expect(events()).toContain("est_skip");
  });

  it("call: errors only on press, at each field; valid goes to the result through window.estGoTo", async () => {
    fixture();
    initStepper();
    const spy = vi.fn(window.estGoTo);
    window.estGoTo = spy;
    window.estGoTo(3);
    const err = (k) => $(`[start-field-error="${k}"]`).classList.contains("is-active");
    expect(err("full-name") || err("phone")).toBe(false);
    $("[start-call-button]").click();
    expect(err("full-name")).toBe(true);
    expect(err("phone")).toBe(true);
    $('[data-input="full-name"]').value = "Margaret Thompson";
    $('[data-input="phone"]').value = "0770";
    $("[start-call-button]").click();
    expect(err("full-name")).toBe(false);
    expect(err("phone")).toBe(true);
    $('[data-input="phone"]').value = "07700 900123";
    $("[start-call-button]").click();
    expect(spy).not.toHaveBeenCalledWith("result"); // a tick later, after lead.js saw the click
    await flush();
    expect(spy).toHaveBeenCalledWith("result");
    expect(active("[start-result]")).toBe(true);
    expect(events()).toContain("est_call_requested");
    expect(events()).toContain("est_result");
  });

  it("No thanks goes to the result without checks", async () => {
    fixture();
    initStepper();
    window.estGoTo(3);
    $("[start-decline]").click();
    await flush();
    expect(active("[start-result]")).toBe(true);
    expect(events()).toContain("est_call_declined");
  });

  it("quick answer changes make one advance and one answers report, with the last values", async () => {
    fixture();
    const answers = vi.fn();
    window.addEventListener("staymo:answers", answers);
    initStepper();
    window.estGoTo(2);
    pick("rental_duration", "short_term");
    pick("hosting_readiness", "now");
    await vi.advanceTimersByTimeAsync(100);
    pick("rental_duration", "mid_term");
    await vi.advanceTimersByTimeAsync(200);
    expect(stepActive(3)).toBe(true);
    expect(answers).toHaveBeenCalledTimes(1);
    expect(answers.mock.calls[0][0].detail).toEqual({ rental_duration: "mid_term", hosting_readiness: "now" });
    expect(events().filter((e) => e === "est_answers")).toHaveLength(1);
    window.removeEventListener("staymo:answers", answers);
  });

  it("a Next button on the questions step needs both answers and reports them", async () => {
    fixture();
    const next = document.createElement("div");
    next.setAttribute("start-next", "");
    stepEl(2).appendChild(next);
    const answers = vi.fn();
    window.addEventListener("staymo:answers", answers);
    initStepper();
    window.estGoTo(2);
    $('input[value="short_term"]').checked = true;
    next.click();
    expect(stepActive(2)).toBe(true);
    pick("hosting_readiness", "now");
    next.click(); // before the 200 ms auto-advance
    expect(stepActive(3)).toBe(true);
    await vi.advanceTimersByTimeAsync(500);
    expect(answers).toHaveBeenCalledTimes(1);
    expect(answers.mock.calls[0][0].detail).toEqual({ rental_duration: "short_term", hosting_readiness: "now" });
    expect(events().filter((e) => e === "est_answers")).toHaveLength(1);
    window.removeEventListener("staymo:answers", answers);
  });

  it("Back within the 200 ms cancels the pending advance", async () => {
    fixture();
    initStepper();
    window.estGoTo(2);
    pick("rental_duration", "short_term");
    pick("hosting_readiness", "now");
    stepEl(2).querySelector("[start-step-back]").click();
    await vi.advanceTimersByTimeAsync(500);
    expect(stepActive(1)).toBe(true);
  });

  it("back on answered questions: a click on a chosen answer moves on", async () => {
    fixture();
    initStepper();
    window.estGoTo(2);
    pick("rental_duration", "short_term");
    pick("hosting_readiness", "now");
    await vi.advanceTimersByTimeAsync(200);
    stepEl(3).querySelector("[start-step-back]").click();
    expect(stepActive(2)).toBe(true);
    $('input[value="now"]').click(); // already checked: no change event
    await vi.advanceTimersByTimeAsync(200);
    expect(stepActive(3)).toBe(true);
  });

  it("Back -> forward repeats no events; a changed email or answers, or a new estimate, do", async () => {
    fixture();
    const answers = vi.fn();
    window.addEventListener("staymo:answers", answers);
    initStepper();
    const count = (name) => events().filter((e) => e === name).length;
    window.estGoTo(1);
    const email = $('[data-input="email"]');
    email.value = "a@b.io";
    $("[start-email-button]").click();
    stepEl(2).querySelector("[start-step-back]").click();
    $("[start-email-button]").click();
    expect(count("est_estimate_shown")).toBe(1);
    expect(count("est_email_submitted")).toBe(1);

    pick("rental_duration", "short_term");
    pick("hosting_readiness", "now");
    await vi.advanceTimersByTimeAsync(200);
    stepEl(3).querySelector("[start-step-back]").click();
    $('input[value="now"]').click();
    await vi.advanceTimersByTimeAsync(200);
    expect(stepActive(3)).toBe(true);
    expect(count("est_answers")).toBe(1);
    expect(answers).toHaveBeenCalledTimes(2); // lead.js drops the repeat

    stepEl(3).querySelector("[start-step-back]").click();
    pick("hosting_readiness", "not_sure");
    await vi.advanceTimersByTimeAsync(200);
    expect(count("est_answers")).toBe(2);

    window.estGoTo(1);
    email.value = "c@d.io";
    $("[start-email-button]").click();
    expect(count("est_email_submitted")).toBe(2);
    expect(count("est_estimate_shown")).toBe(1);

    window.estGoTo("loading");
    window.estGoTo(1);
    $("[start-email-button]").click();
    expect(count("est_estimate_shown")).toBe(2);
    expect(count("est_email_submitted")).toBe(3);
    window.removeEventListener("staymo:answers", answers);
  });

  it("a prefill whose auto-click never comes shows the address step after PREFILL_WAIT_MS", async () => {
    window.history.pushState({}, "", "/?address=a&postal-code=E14&beds=1");
    fixture();
    initStepper();
    await vi.advanceTimersByTimeAsync(PREFILL_WAIT_MS - 1);
    expect(active("[start-loading]")).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(stepActive(0)).toBe(true);
    expect(active("[start-frame]")).toBe(true);
  });

  it("an address check that throws falls back to the plain check, never stuck on loading", async () => {
    window.history.pushState({}, "", "/?address=a&postal-code=E14&beds=1");
    fixture();
    window.staymoIsRealAddress = vi.fn(async () => {
      throw new Error("boom");
    });
    initStepper(); // inputs empty
    $("[start-start-button]").click();
    await flush();
    expect(stepActive(0)).toBe(true);
    delete window.staymoIsRealAddress;
  });

  it("the auto-click cancels the prefill fallback while the estimate loads", async () => {
    window.history.pushState({}, "", "/?address=a&postal-code=E14&beds=1");
    fixture();
    fillAddress();
    initStepper();
    $("[start-start-button]").click();
    await vi.advanceTimersByTimeAsync(PREFILL_WAIT_MS + 1000);
    expect(active("[start-loading]")).toBe(true);
    expect(stepActive(0)).toBe(false);
  });

  it("back: call -> questions -> email -> address", () => {
    fixture();
    initStepper();
    window.estGoTo(3);
    stepEl(3).querySelector("[start-step-back]").click();
    expect(stepActive(2)).toBe(true);
    stepEl(2).querySelector("[start-step-back]").click();
    expect(stepActive(1)).toBe(true);
    stepEl(1).querySelector("[start-step-back]").click();
    expect(stepActive(0)).toBe(true);
  });

  it("new buttons get button semantics", () => {
    fixture();
    initStepper();
    for (const s of ["[start-email-button]", "[start-call-button]", "[start-decline]", "[start-skip]"]) {
      expect($(s).getAttribute("role")).toBe("button");
      expect($(s).getAttribute("tabindex")).toBe("0");
    }
  });

  it("no personal data in dataLayer", async () => {
    fixture();
    fillAddress();
    initStepper();
    window.estGoTo(1);
    $('[data-input="email"]').value = "secret@x.io";
    $("[start-email-button]").click();
    window.estGoTo(3);
    $('[data-input="full-name"]').value = "Secret Name";
    $('[data-input="phone"]').value = "07700 900999";
    $("[start-call-button]").click();
    await flush();
    const dump = JSON.stringify(window.dataLayer);
    expect(dump).not.toMatch(/secret|Secret|900999|Marsh/);
  });
});

describe("old flow keeps its behaviour", () => {
  it("no address-ready event and no estimate-first events without [start-email-button]", () => {
    document.body.innerHTML = `
      <div start-frame>
        <div start-step><div start-start-button></div>
          <input data-input-id="address-search"><input data-input-id="postal-code-result"><input data-rooms-input></div>
        <div start-step><label><input type="radio" name="r"></label></div>
      </div><div start-loading></div><div start-result></div><div start-noresults></div>`;
    fillAddress();
    const ready = vi.fn();
    window.addEventListener("staymo:address-ready", ready);
    initStepper();
    $("[start-start-button]").click();
    return flush().then(() => {
      expect(stepActive(1)).toBe(true);
      expect(ready).not.toHaveBeenCalled();
      window.removeEventListener("staymo:address-ready", ready);
    });
  });
});
