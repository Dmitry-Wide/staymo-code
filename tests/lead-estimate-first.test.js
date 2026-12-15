import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { initLead, normalizePhone, readPhone, readLetterFlag, buildPayload, CHOICE_FIELDS, RESULT_HOLD_CAP } from "../src/lead.js";

const DURATION = CHOICE_FIELDS.rental_duration;
const READINESS = CHOICE_FIELDS.hosting_readiness;

// Estimate-first page: the email step holds [start-email-button], the call step
// [start-call-button]; engine.js validates and stops invalid clicks before lead.js
// sees them, so a click that reaches the document here is a valid one.
const RANGE = "£2,483 - £4,034";

let destroy;
let fetchMock;
let form;

function fixture({ letter = null, email = "anna@example.com" } = {}) {
  document.title = "Start hosting | Staymo";
  document.body.innerHTML = `
    <input data-input-id="address-search" value="75 Marsh Wall, London">
    <input data-input-id="postal-code-result" value="E14 9GH">
    <input data-rooms-input value="2">
    <div start-step class="email">
      <span data-output="estimate-range">${RANGE}</span>
      <input data-input="email" value="${email}">
      ${letter === null ? "" : letter}
      <form id="wf-form-start-hosting-copy">
        <input type="hidden" name="firstname"><input type="hidden" name="lastname">
        <input type="hidden" name="property_address"><input type="hidden" name="zip">
        <input type="hidden" name="property_bedrooms"><input type="hidden" name="Lead Start">
        <input type="hidden" name="rental_estimation">
      </form>
      <button start-email-button>Show My Full Estimate</button>
    </div>
    <div start-step class="questions">
      <label><input type="radio" name="rental_duration" value="short_term"><span>Short-term (under 90 nights)</span></label>
      <label><input type="radio" name="hosting_readiness" value="now"><span>Right now</span></label>
    </div>
    <div start-step class="call">
      <input data-input="full-name" value="  Anna   De  Vries ">
      <input data-input="phone" value="7700 900123">
      <button start-call-button>Call Me About My Estimate</button>
      <button start-decline>No thanks, show my estimate</button>
    </div>
    <div start-result><span data-output="estimate-range">Calculating…</span>
      <button start-restart>Start again</button>
      <button data-lead-retry>Retry</button>
    </div>`;
  form = document.querySelector("form");
  form.requestSubmit = vi.fn();
}

const res = (status) => ({ ok: status >= 200 && status < 300, status, json: async () => ({}) });
const click = (sel) => document.querySelector(sel).click();
const flush = () => vi.advanceTimersByTimeAsync(0);
const fields = (i) => Object.fromEntries(JSON.parse(fetchMock.mock.calls[i][1].body).fields.map((f) => [f.name, f.value]));
const state = () => document.documentElement.getAttribute("data-lead-state");
const estimate = (r = {}) =>
  window.dispatchEvent(new CustomEvent("staymo:estimate-ready", {
    detail: { response: { minimum: "2483", maximum: "4034", annual: "43200", occupancy: "84", ...r } },
  }));
const answer = () => {
  document.querySelector('[name="rental_duration"]').checked = true;
  document.querySelector('[name="hosting_readiness"]').checked = true;
  window.dispatchEvent(new CustomEvent("staymo:answers"));
};

beforeEach(() => {
  vi.useFakeTimers();
  delete window.estGoTo;
  sessionStorage.clear();
  history.replaceState(null, "", "/start-hosting-new?utm_source=google&gclid=abc");
  document.documentElement.removeAttribute("data-lead-state");
  fetchMock = vi.fn(async () => res(200));
  vi.stubGlobal("fetch", fetchMock);
  fixture();
});

afterEach(() => {
  if (destroy) destroy();
  destroy = null;
  delete window.estGoTo;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("helpers", () => {
  it("normalizePhone: +44 in front unless the number already says where it is", () => {
    expect(normalizePhone("7700 900123")).toBe("+44 7700 900123");
    expect(normalizePhone(" 07700  900123 ")).toBe("07700 900123");
    expect(normalizePhone("+33 6 12 34 56 78")).toBe("+33 6 12 34 56 78");
    expect(normalizePhone("44 7700 900123")).toBe("+44 7700 900123");
    expect(normalizePhone("")).toBe("");
  });

  it("readPhone: intl-tel-input's full number when it has one", () => {
    const input = document.querySelector('[data-input="phone"]');
    expect(readPhone()).toBe("+44 7700 900123");
    window.intlTelInput = { getInstance: (el) => (el === input ? { getNumber: () => "+33612345678" } : null) };
    expect(readPhone()).toBe("+33612345678");
    window.intlTelInput = { getInstance: () => ({ getNumber: () => "" }) };
    expect(readPhone()).toBe("+44 7700 900123");
    delete window.intlTelInput;
  });

  it("buildPayload adds extra properties, never overriding a known one", () => {
    const p = buildPayload({ email: "a@b.c", extra: { send_estimate_email: "true", email: "x", empty: "" } });
    expect(p.fields.map((f) => [f.name, f.value])).toEqual([
      ["email", "a@b.c"],
      ["send_estimate_email", "true"],
    ]);
  });

  it("readLetterFlag: visible line with a property name only", () => {
    expect(readLetterFlag()).toEqual({});
    fixture({ letter: '<p data-estimate-letter="send_estimate_email">We\'ll email you a copy.</p>' });
    expect(readLetterFlag()).toEqual({ send_estimate_email: "true" });
    fixture({ letter: '<p data-estimate-letter="">We\'ll email you a copy.</p>' });
    expect(readLetterFlag()).toEqual({});
    fixture({ letter: '<p class="w-condition-invisible" data-estimate-letter="send_estimate_email">x</p>' });
    expect(readLetterFlag()).toEqual({});
    fixture({ letter: '<p style="display:none" data-estimate-letter="send_estimate_email">x</p>' });
    expect(readLetterFlag()).toEqual({});
  });
});

describe("the enquiry on the email step", () => {
  it("sends address, beds, postcode, email, estimate and source fields at once", async () => {
    destroy = initLead();
    expect(form.getAttribute("data-hs-do-not-collect")).toBe("true");
    click("[start-email-button]");
    expect(state()).toBe("sending");
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fields(0)).toEqual({
      email: "anna@example.com",
      rental_estimation: RANGE,
      property_address: "75 Marsh Wall, London",
      property_bedrooms: "2",
      zip: "E14 9GH",
      utm_source: "google",
      gclid: "abc",
    });
    expect(state()).toBe("sent");
  });

  it("submits the Webflow form once, after the first send settles", async () => {
    destroy = initLead();
    click("[start-email-button]");
    expect(form.requestSubmit).not.toHaveBeenCalled();
    await flush();
    expect(form.requestSubmit).toHaveBeenCalledTimes(1);
    expect(form.querySelector('[name="rental_estimation"]').value).toBe(RANGE);
    answer();
    click("[start-call-button]");
    await flush();
    expect(form.requestSubmit).toHaveBeenCalledTimes(1);
  });

  it("the same enquiry twice (Back, then forward) is sent once; a changed email is a new one", async () => {
    destroy = initLead();
    click("[start-email-button]");
    await flush();
    click("[start-email-button]");
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    document.querySelector('[data-input="email"]').value = "other@example.com";
    click("[start-email-button]");
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fields(1).email).toBe("other@example.com");
  });

  it("a value that is no email is never sent", async () => {
    fixture({ email: "anna" });
    destroy = initLead();
    click("[start-email-button]");
    await flush();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state()).toBeNull();
  });

  it("carries the letter flag when the line is shown, with this estimate's figures", async () => {
    fixture({ letter: '<p data-estimate-letter="send_estimate_email">We\'ll email you a copy of your estimate.</p>' });
    window.estimateLetterFields = () => ({ est_avg_month: "4000" });
    destroy = initLead();
    estimate();
    click("[start-email-button]");
    await flush();
    expect(fields(0)).toMatchObject({ send_estimate_email: "true", est_avg_month: "4000", rental_estimation: RANGE });
    delete window.estimateLetterFields;
  });

  it("no letter flag without this estimate's figures: HubSpot would use the contact's older ones", async () => {
    fixture({ letter: '<p data-estimate-letter="send_estimate_email">We\'ll email you a copy of your estimate.</p>' });
    destroy = initLead();
    estimate(); // no chart.js on the page → no figures
    click("[start-email-button]");
    await flush();
    expect(fields(0)).not.toHaveProperty("send_estimate_email");
    expect(fields(0).rental_estimation).toBe(RANGE);
    destroy();
    window.estimateLetterFields = () => ({ est_avg_month: "4000" });
    fixture({ letter: '<p data-estimate-letter="send_estimate_email">x</p>', email: "ben@example.com" });
    destroy = initLead(); // chart.js there, but no estimate yet
    click("[start-email-button]");
    await flush();
    expect(fields(1)).not.toHaveProperty("send_estimate_email");
    expect(fields(1)).not.toHaveProperty("est_avg_month");
    delete window.estimateLetterFields;
  });

  it("carries the estimate's figures from chart.js, with the last estimate's min, max, annual and occupancy", async () => {
    const calls = [];
    window.estimateLetterFields = (...a) => (calls.push(a), { est_avg_month: "4000", est_best_month: "July" });
    destroy = initLead();
    estimate({ minimum: "2483", maximum: "4034", annual: "43200", occupancy: "84" });
    click("[start-email-button]");
    await flush();
    expect(calls).toEqual([["2483", "4034", { annual: "43200", occupancy: "84" }]]);
    expect(fields(0)).toMatchObject({ est_avg_month: "4000", est_best_month: "July", email: "anna@example.com" });
    delete window.estimateLetterFields;
  });

  it("a new estimate with the same range text is sent again; Start again forgets the old estimate", async () => {
    window.estimateLetterFields = (min, max, a) => ({ est_avg_month: String(Math.round(a.annual / 12)) });
    destroy = initLead();
    estimate({ annual: 43200 });
    click("[start-email-button]");
    await flush();
    estimate({ annual: 48000 });
    click("[start-email-button]");
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fields(1).est_avg_month).toBe("4000");
    click("[start-restart]");
    click("[start-email-button]");
    await flush();
    expect(fields(2)).not.toHaveProperty("est_avg_month");
    delete window.estimateLetterFields;
  });

  it("no figures without an estimate or without chart.js, and a throw sends the enquiry anyway", async () => {
    window.estimateLetterFields = () => ({ est_avg_month: "4000" });
    destroy = initLead();
    click("[start-email-button]");
    await flush();
    expect(fields(0)).not.toHaveProperty("est_avg_month");
    destroy();
    window.estimateLetterFields = () => {
      throw new Error("boom");
    };
    vi.spyOn(console, "error").mockImplementation(() => {});
    destroy = initLead();
    window.dispatchEvent(new CustomEvent("staymo:estimate-ready", { detail: { response: { minimum: 1, maximum: 2 } } }));
    fixture({ email: "ben@example.com" });
    click("[start-email-button]");
    await flush();
    expect(fields(1).email).toBe("ben@example.com");
    expect(fields(1)).not.toHaveProperty("est_avg_month");
    delete window.estimateLetterFields;
  });

  it("no letter flag when the line is hidden", async () => {
    fixture({ letter: '<p class="w-condition-invisible" data-estimate-letter="send_estimate_email">x</p>' });
    destroy = initLead();
    click("[start-email-button]");
    await flush();
    expect(fields(0)).not.toHaveProperty("send_estimate_email");
  });
});

describe("additions to the same enquiry", () => {
  it("answers, then name and phone, each with the same email", async () => {
    destroy = initLead();
    click("[start-email-button]");
    await flush();
    answer();
    await flush();
    expect(fields(1)).toEqual({
      email: "anna@example.com",
      [DURATION]: "Short-term (under 90 nights)",
      [READINESS]: "Right now",
    });
    click("[start-call-button]");
    await flush();
    expect(fields(2)).toEqual({
      email: "anna@example.com",
      full_name: "Anna De Vries",
      firstname: "Anna",
      lastname: "De Vries",
      phone: "+44 7700 900123",
    });
  });

  it("the same answers again (Back, forward) add nothing; changed answers do", async () => {
    destroy = initLead();
    click("[start-email-button]");
    await flush();
    answer();
    await flush();
    answer();
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    document.querySelector('[name="rental_duration"]').checked = false;
    window.dispatchEvent(new CustomEvent("staymo:answers"));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fields(2)).toEqual({ email: "anna@example.com", [READINESS]: "Right now" });
  });

  it("answers already in the enquiry are not sent again", async () => {
    destroy = initLead();
    document.querySelector('[name="rental_duration"]').checked = true;
    document.querySelector('[name="hosting_readiness"]').checked = true;
    click("[start-email-button]");
    await flush();
    expect(fields(0)[DURATION]).toBe("Short-term (under 90 nights)");
    window.dispatchEvent(new CustomEvent("staymo:answers"));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a second call click with the same name and phone adds nothing; a changed phone does", async () => {
    destroy = initLead();
    click("[start-email-button]");
    await flush();
    click("[start-call-button]");
    click("[start-call-button]");
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    document.querySelector('[data-input="phone"]').value = "7700 900456";
    click("[start-call-button]");
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fields(2).phone).toBe("+44 7700 900456");
  });

  it("nothing is added before an enquiry exists", async () => {
    destroy = initLead();
    answer();
    click("[start-call-button]");
    await flush();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("Skip sends nothing; declining the call sends nothing", async () => {
    destroy = initLead();
    click("[start-email-button]");
    await flush();
    window.dispatchEvent(new CustomEvent("staymo:answers")); // nothing checked (Skip)
    click("[start-decline]");
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("submissions go one at a time, in order", async () => {
    let release;
    fetchMock.mockImplementationOnce(() => new Promise((r) => (release = () => r(res(200)))));
    destroy = initLead();
    click("[start-email-button]");
    answer();
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    release();
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fields(1)[DURATION]).toBe("Short-term (under 90 nights)");
  });
});

describe("result screen and failures", () => {
  it("holds the result while a submission is in flight, then shows it", async () => {
    let release;
    const goTo = vi.fn();
    window.estGoTo = goTo;
    destroy = initLead();
    click("[start-email-button]");
    await flush();
    fetchMock.mockImplementationOnce(() => new Promise((r) => (release = () => r(res(200)))));
    click("[start-call-button]");
    window.estGoTo("result");
    await flush();
    expect(goTo).not.toHaveBeenCalled();
    release();
    await flush();
    expect(goTo).toHaveBeenCalledWith("result");
  });

  it("the hold is capped", async () => {
    const goTo = vi.fn();
    window.estGoTo = goTo;
    fetchMock.mockImplementation(() => new Promise(() => {}));
    destroy = initLead();
    click("[start-email-button]");
    window.estGoTo("result");
    await vi.advanceTimersByTimeAsync(RESULT_HOLD_CAP);
    expect(goTo).toHaveBeenCalledTimes(1);
  });

  it("a failed send marks failed; Retry re-sends it; the Webflow form still goes once", async () => {
    fetchMock.mockImplementation(async () => res(400));
    vi.spyOn(console, "error").mockImplementation(() => {});
    destroy = initLead(document, { delays: [] });
    click("[start-email-button]");
    await flush();
    expect(state()).toBe("failed");
    expect(form.requestSubmit).toHaveBeenCalledTimes(1);
    fetchMock.mockImplementation(async () => res(200));
    click("[data-lead-retry]");
    await flush();
    expect(state()).toBe("sent");
    expect(fields(fetchMock.mock.calls.length - 1).email).toBe("anna@example.com");
    expect(form.requestSubmit).toHaveBeenCalledTimes(1);
  });

  it("a throw inside a send counts as failed: the queue goes on and the result still shows", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    window.Cookiebot = { consent: { statistics: true } };
    document.cookie = "hubspotutk=%E0%A4%A"; // malformed: decodeURIComponent throws
    try {
      const goTo = vi.fn();
      window.estGoTo = goTo;
      destroy = initLead(document, { delays: [] });
      click("[start-email-button]");
      await flush();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(state()).toBe("failed");
      expect(form.requestSubmit).toHaveBeenCalledTimes(1);
      click("[start-call-button]");
      window.estGoTo("result");
      await flush();
      expect(goTo).toHaveBeenCalledWith("result");
    } finally {
      document.cookie = "hubspotutk=; expires=Thu, 01 Jan 1970 00:00:00 GMT";
      delete window.Cookiebot;
    }
  });

  it("restart forgets the enquiry: the same details later are a new one", async () => {
    destroy = initLead();
    click("[start-email-button]");
    await flush();
    click("[start-restart]");
    expect(state()).toBeNull();
    answer();
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    click("[start-email-button]");
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("destroy removes listeners; estGoTo passes straight through after it", async () => {
    const goTo = vi.fn();
    window.estGoTo = goTo;
    fetchMock.mockImplementation(() => new Promise(() => {}));
    destroy = initLead();
    click("[start-email-button]");
    destroy();
    destroy = null;
    window.estGoTo("result");
    expect(goTo).toHaveBeenCalledWith("result");
    answer();
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
