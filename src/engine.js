/* Funnel engine — state only; animation lives in funnel.css (toggled via .is-active).
   Data-driven: steps are all [start-step] under [start-frame] in DOM order. The step with
   [start-start-button] is the address step (validated); the step with [start-ready-button]
   is the contact step (validated -> loading). Every other step is a radio step (auto-advance
   on radio change / explicit Next / Back). Adding/removing a screen is an HTML-only change.
   valuation.js drives the final transitions via window.estGoTo. No GSAP dependency.
   dataLayer (no personal data; GTM wiring is Chris's): est_step {step, steps} on every shown
   step (1-based), est_loading on a valid contact submit, est_result / est_noresults / est_failed.
   Coverage: a postcode the estimate service has no data for (isCovered) goes from the address
   step, or from a prefilled arrival, straight to [start-noresults]: no questions, no contacts.
   So a covered address without an estimate is a failure, shown on [start-failed] when the page
   has it ([start-retry] goes back to the contact step, answers kept), else on [start-noresults].
   Contact step: with [start-field-error="<data-input>"] elements each field shows its own error
   ("email-format" / "phone-format" for a filled but wrong value; editing the field clears it);
   without them the one [start-step-error] shows, as before.
   A [start-ready-button] press within READY_GUARD_MS of the contact step appearing is ignored:
   the tap was meant for the previous screen, which moves on by itself.

   Estimate-first flow (on when a step holds [start-email-button]; pages without one behave
   exactly as before): address -> loading (valuation runs at once, window event
   staymo:address-ready) -> estGoTo("estimate") -> email step -> questions -> call -> result.
   - [start-email-button]: requires a valid [data-input="email"] (+ a checked
     [data-input="consent"] if the step has one), then the next step.
   - A radio step with several groups advances once every group is answered (a click on an
     already chosen answer advances too, so Back -> forward is never stuck); [start-skip]
     moves on without answers.
   - [start-call-button]: requires [data-input="full-name"] (2+ chars) and
     [data-input="phone"] (9+ digits); [start-decline] goes straight to the result.
   - Field errors: [start-field-error="<data-input>"] gets .is-active, the input data-invalid,
     only when its button is pressed. Enter in a text field presses the step's button.
   - The estimate step waits until loading has shown for LOADING_MIN_MS (LOADING_MIN_MS_RM under
     prefers-reduced-motion): the same dwell the page's loading timeline gives the result today,
     so «Calculating…» looks as before (steps at 1.2/2.4/3.6 s).
   - A prefilled arrival waits on loading for the address auto-click; none within
     PREFILL_WAIT_MS -> the address step.
   - Window events for lead.js: staymo:address-ready, staymo:answers.
   - Extra dataLayer events (no personal data): est_estimate_shown, est_email_submitted,
     est_answers {<radio name>: <value>}, est_skip, est_call_requested, est_call_declined.
     The first three fire once per estimate (per loading): Back -> forward does not repeat
     them; a changed email or changed answers do. */

export function isFilled(el) {
  return !!el && String(el.value ?? "").trim().length > 0;
}

function markInvalid(el, on) {
  if (!el) return;
  if (on) el.setAttribute("data-invalid", "true");
  else el.removeAttribute("data-invalid");
}

// Real address = a dropdown pick (dataset.placeSelected) or a resolved postcode; never bare text.
export function isResolvedAddress(inpAddress, inpPostcode) {
  if (!isFilled(inpAddress)) return false;
  if (inpAddress.dataset && inpAddress.dataset.placeSelected === "1") return true;
  return isFilled(inpPostcode);
}

export function validateStartInputs(inpAddress, inpRooms, inpPostcode) {
  const okA = isResolvedAddress(inpAddress, inpPostcode),
    okR = isFilled(inpRooms);
  markInvalid(inpAddress, !okA);
  markInvalid(inpRooms, !okR);
  return okA && okR;
}

export function isValidEmail(v) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || "").trim());
}

// Phone with the +44 prefix on screen: 9+ digits whatever the spacing (Aza's prototype).
export function isValidPhone(v) {
  return String(v || "").replace(/\D/g, "").length >= 9;
}

export function isValidName(v) {
  return String(v || "").trim().length >= 2;
}

// What the estimate service covers: the inner London areas whole, plus these districts.
// Source: the service owner's list (Chris, 2026-12-22). A new district there -> add it here,
// otherwise its visitors are turned away before the service is asked.
const COVERED_AREAS = ["E", "EC", "N", "NW", "SE", "SW", "W", "WC"];
const COVERED_DISTRICTS = [
  "EN3", "HA0", "HA9", "TW8", "TW9", "TW18", "TW20", "KT10", "KT11", "KT13", "KT16",
  "SL4", "SL5", "SL6", "SL9", "HP6", "HP10", "HP11", "GU25", "GL5", "GL10",
];

// Full ("SW1V 1LW", spaces optional) or outward-only ("E14") postcode. Anything that does not
// read as a postcode counts as covered: the service decides, as before.
export function isCovered(postcode) {
  const pc = String(postcode || "").toUpperCase().replace(/\s+/g, "");
  const m = pc.match(/^(([A-Z]{1,2})\d[A-Z\d]?)(?:\d[A-Z]{2})?$/);
  if (!m) return true;
  return COVERED_AREAS.includes(m[2]) || COVERED_DISTRICTS.includes(m[1]);
}

export const READY_GUARD_MS = 1000;
export const LOADING_MIN_MS = 5000;
export const LOADING_MIN_MS_RM = 400;
export const PREFILL_WAIT_MS = 8000;

function loadingMin() {
  const reduce =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return reduce ? LOADING_MIN_MS_RM : LOADING_MIN_MS;
}

function setFieldError(step, key, on) {
  const el = step && step.querySelector(`[start-field-error="${key}"]`);
  if (el) el.classList.toggle("is-active", on);
}

// Field checks of the estimate-first steps; marks each input and its own error.
function checkFields(step, checks) {
  let ok = true;
  for (const [key, test] of checks) {
    const el = step.querySelector(`[data-input="${key}"]`);
    if (!el) continue;
    const bad = key === "consent" ? !el.checked : !test(el.value);
    markInvalid(el, bad);
    setFieldError(step, key, bad);
    if (bad) ok = false;
  }
  setStepError(step, !ok);
  return ok;
}

export function validateEmailStep(step) {
  return checkFields(step, [
    ["email", isValidEmail],
    ["consent", null],
  ]);
}

export function validateCallStep(step) {
  return checkFields(step, [
    ["full-name", isValidName],
    ["phone", isValidPhone],
  ]);
}

// Radio groups of a step: true when every group has a checked option.
export function allAnswered(step) {
  const names = new Set(
    Array.from(step.querySelectorAll('input[type="radio"]')).map((r) => r.name)
  );
  for (const name of names) {
    if (!step.querySelector(`input[type="radio"][name="${name}"]:checked`)) return false;
  }
  return names.size > 0;
}

export function readAnswers(step) {
  const out = {};
  step.querySelectorAll('input[type="radio"]:checked').forEach((r) => {
    if (r.name) out[r.name] = r.value;
  });
  return out;
}

function setStepError(step, on) {
  const err = step && step.querySelector("[start-step-error]");
  if (err) err.classList.toggle("is-active", on);
}

// contact step: name + valid email + phone + consent. Marks invalid fields.
export function validateContact(step) {
  if (!step) return true;
  const get = (key) => step.querySelector(`[data-input="${key}"]`);
  const ownErrors = !!step.querySelector("[start-field-error]");
  const empty = (el) => !el || !String(el.value || "").trim();
  const checks = [
    ["full-name", (el) => (ownErrors ? !isValidName(el?.value) : empty(el))],
    ["email", (el) => !isValidEmail(el?.value)],
    ["phone", (el) => empty(el) || (ownErrors && !isValidPhone(el.value))],
    ["consent", (el) => !el?.checked],
  ];
  let ok = true;
  for (const [key, isBad] of checks) {
    const el = get(key);
    const bad = isBad(el);
    markInvalid(el, bad);
    clearFieldErrors(step, key);
    if (!bad) continue;
    ok = false;
    // A filled but wrong value has its own text when the page provides one.
    const format = `${key}-format`;
    const wrong = key !== "consent" && !empty(el) && step.querySelector(`[start-field-error="${format}"]`);
    setFieldError(step, wrong ? format : key, true);
  }
  setStepError(step, !ok && !ownErrors);
  return ok;
}

function clearFieldErrors(step, key) {
  setFieldError(step, key, false);
  setFieldError(step, `${key}-format`, false);
}

// Back-compat alias (previous name for the contact-step validator).
export const validateStep3 = validateContact;

// Progress fill width for a 0-based step within `count` steps.
export function progressWidth(step, count) {
  return `${((step + 1) / count) * 100}%`;
}

// True when the URL carries a full prefill (address + postal-code + beds), i.e. the
// user arrived from another page's estimate form. prelead.js fills the inputs and
// auto-advances; the engine uses this to start past the address step (no flash).
export function hasStartPrefill(search) {
  if (search == null) {
    if (typeof location === "undefined") return false;
    search = location.search;
  }
  const p = new URLSearchParams(search);
  return !!(p.get("address") && p.get("postal-code") && p.get("beds"));
}

// Webflow renders the funnel buttons as plain <div>s: give them button semantics and
// Enter/Space activation (same pattern as faq.js). Native controls are left alone.
export function keyboardButton(el) {
  if (!el || el.matches("button, input, a[href]") || el.hasAttribute("data-est-kbd")) return;
  el.setAttribute("data-est-kbd", "");
  if (!el.hasAttribute("role")) el.setAttribute("role", "button");
  if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "0");
  el.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    el.click();
  });
}

export function initStepper(doc = document) {
  const $ = (sel, root = doc) => root.querySelector(sel);
  // Toggles .is-active. A real state change drops data-est-still, so only elements
  // that were already active at init skip their entrance animation (see funnel.css).
  const setActive = (el, on) => {
    if (!el) return;
    if (el.classList.contains("is-active") !== on) el.removeAttribute("data-est-still");
    el.classList.toggle("is-active", on);
  };

  const frame = $("[start-frame]");
  if (!frame) return;

  const steps = Array.from(frame.querySelectorAll("[start-step]"));
  const count = steps.length;
  if (!count) return;

  const addressIdx = steps.findIndex((s) => s.querySelector("[start-start-button]"));
  const contactIdx = steps.findIndex((s) => s.querySelector("[start-ready-button]"));
  const estimateIdx = steps.findIndex((s) => s.querySelector("[start-email-button]"));
  const callIdx = steps.findIndex((s) => s.querySelector("[start-call-button]"));
  const estimateFirst = estimateIdx >= 0;

  const finals = {
    loading: $("[start-loading]"),
    result: $("[start-result]"),
    noresults: $("[start-noresults]"),
    failed: $("[start-failed]"),
  };
  const photos = Array.from(doc.querySelectorAll("[start-photo]"));
  const progressFill = $("[start-progress-fill]");
  const counter = $("[start-step-counter]");
  const dataLayer = typeof window !== "undefined" ? (window.dataLayer = window.dataLayer || []) : [];
  const inpPostcode = $('[data-input-id="postal-code-result"]');
  let shown = null;
  const track = (key, data) => {
    if (key === shown) return;
    shown = key;
    dataLayer.push(data);
  };
  const win = typeof window !== "undefined" ? window : null;
  const emit = (name, detail) => {
    if (win) win.dispatchEvent(new CustomEvent(name, { detail }));
  };
  // Estimate-first: when loading began, the pending estimate step, an address sent to valuation,
  // a radio step's pending advance, a prefilled arrival's wait for the address auto-click.
  let loadingSince = 0;
  let estimateTimer = null;
  let advanceTimer = null;
  let prefillTimer = null;
  let valuating = false;
  let contactShownAt = 0;
  // What this estimate already reported (reset on loading): no repeats on Back -> forward.
  let sent = { shown: false, email: null, answers: null };
  const settle = () => {
    clearTimeout(estimateTimer);
    clearTimeout(advanceTimer);
    clearTimeout(prefillTimer);
    estimateTimer = advanceTimer = prefillTimer = null;
    valuating = false;
  };

  function setStep(n) {
    if (n < 0 || n >= count) return;
    settle();
    const fresh = shown !== n;
    if (fresh && n === contactIdx) contactShownAt = Date.now();
    setActive(frame, true);
    Object.values(finals).forEach((el) => setActive(el, false));
    steps.forEach((el, i) => setActive(el, i === n));
    photos.forEach((p) => setActive(p, Number(p.getAttribute("data-step")) === n));
    if (progressFill) progressFill.style.width = progressWidth(n, count);
    if (counter) counter.textContent = `${n + 1} of ${count} steps`;
    track(n, { event: "est_step", step: n + 1, steps: count });
    if (fresh && n === estimateIdx && !sent.shown) {
      sent.shown = true;
      dataLayer.push({ event: "est_estimate_shown" });
    }
  }

  function showFinal(key) {
    const el = finals[key];
    if (!el) return;
    if (key !== "loading") settle();
    else if (shown !== "loading") {
      loadingSince = Date.now();
      sent = { shown: false, email: null, answers: null };
    }
    setActive(frame, false);
    Object.values(finals).forEach((f) => setActive(f, f === el));
    track(key, { event: `est_${key}` });
    if (key === "loading") runChecklist(el);
  }

  // Estimate-first: the estimate step, once loading has shown for LOADING_MIN_MS.
  function goEstimate() {
    if (!estimateFirst) return;
    clearTimeout(estimateTimer);
    const wait =
      shown === "loading" ? Math.max(0, loadingMin() - (Date.now() - loadingSince)) : 0;
    if (!wait) return setStep(estimateIdx);
    estimateTimer = setTimeout(() => setStep(estimateIdx), wait);
  }

  function showNoCoverage(address) {
    doc.querySelectorAll('[start-noresults] [data-output="address"]').forEach((el) => {
      el.textContent = address;
    });
    showFinal("noresults");
  }

  function estGoTo(key) {
    if (key === "estimate") goEstimate();
    // valuation.js has one key for "no estimate"; for a covered address it is a failure.
    else if (key === "noresults" && finals.failed && isCovered(inpPostcode?.value)) showFinal("failed");
    else if (key in finals) showFinal(key);
    else setStep(Number(key));
  }

  // Through window.estGoTo, so lead.js can hold the result while a send is in flight;
  // a tick later, so lead.js's own click handler has already started that send.
  const toResult = () =>
    setTimeout(() => {
      const go = win && typeof win.estGoTo === "function" ? win.estGoTo : estGoTo;
      go("result");
    }, 0);

  // Initial state. If arriving with a completed address prefilled from another page's
  // form, start past the address step so it never flashes before the auto-advance
  // (estimate-first: on the loading screen, which the address auto-click keeps).
  const prefilled = hasStartPrefill() && addressIdx >= 0;
  const arrival = new URLSearchParams(prefilled ? location.search : "");
  if (prefilled && !isCovered(arrival.get("postal-code"))) {
    showNoCoverage(arrival.get("address"));
  } else if (prefilled && estimateFirst) {
    showFinal("loading");
    // The address auto-click (prelead.js) never came: let the visitor submit it by hand.
    prefillTimer = setTimeout(() => {
      if (shown === "loading" && !valuating) setStep(addressIdx);
    }, PREFILL_WAIT_MS);
  } else setStep(prefilled ? addressIdx + 1 : 0);
  // The initial screen is already visible at first paint, while funnel.css loads async;
  // mark what is active now so its late-arriving entrance animation/transition does not
  // replay (blink). The marker is dropped as soon as the element's state changes.
  [frame, ...Object.values(finals), ...steps, ...photos].forEach((el) => {
    if (el && el.classList.contains("is-active")) el.setAttribute("data-est-still", "");
  });
  // Reveal the funnel now the correct step is positioned. Pairs with the page's
  // prefill visibility guard (html.est-prefill [start-frame]{visibility:hidden}).
  if (doc.documentElement) doc.documentElement.classList.add("est-ready");

  // address step -> next step (validate a real address + beds)
  const addressStep = steps[addressIdx];
  if (addressStep) {
    const btnStart = addressStep.querySelector("[start-start-button]");
    const inpAddress = $('[data-input-id="address-search"]');
    const inpRooms = $("[data-rooms-input]");
    if (btnStart) {
      btnStart.addEventListener("click", async () => {
        clearTimeout(prefillTimer);
        // Let the autocomplete module resolve/fill the postcode (on-demand geocode)
        // before the sync gate, so a typed-but-valid address isn't wrongly blocked.
        if (
          typeof window !== "undefined" &&
          typeof window.staymoIsRealAddress === "function"
        ) {
          try {
            await window.staymoIsRealAddress(inpAddress, inpPostcode);
          } catch (_) {
            // the sync gate below decides
          }
        }
        const ok = validateStartInputs(inpAddress, inpRooms, inpPostcode);
        if (ok && !isCovered(inpPostcode?.value)) {
          showNoCoverage(inpAddress.value);
          return;
        }
        if (!estimateFirst) {
          if (ok) setStep(addressIdx + 1);
          return;
        }
        if (!ok) {
          if (shown === "loading") setStep(addressIdx); // a prefill that did not resolve
          return;
        }
        if (valuating) return; // one valuation per address submit
        showFinal("loading");
        valuating = true;
        emit("staymo:address-ready");
      });
    }
  }

  // radio steps (every step that is neither address, contact, email nor call):
  // auto-advance once every radio group is answered + explicit Next button + Skip.
  // Quick changes within the 200 ms coalesce into one advance (one answers report).
  steps.forEach((step, idx) => {
    if ([addressIdx, contactIdx, estimateIdx, callIdx].includes(idx)) return;
    // Estimate-first: report the step's answers (dataLayer once per change, lead.js each time).
    const report = () => {
      if (!estimateFirst) return;
      const answers = readAnswers(step);
      const sig = JSON.stringify(answers);
      if (sig !== sent.answers) {
        sent.answers = sig;
        dataLayer.push({ event: "est_answers", ...answers });
      }
      emit("staymo:answers", answers);
    };
    const onPick = (e) => {
      if (!e.target.matches('input[type="radio"]')) return;
      setStepError(step, false);
      if (!allAnswered(step)) return;
      clearTimeout(advanceTimer);
      advanceTimer = setTimeout(() => {
        advanceTimer = null;
        report();
        setStep(idx + 1);
      }, 200);
    };
    step.addEventListener("change", onPick);
    // An already chosen answer fires no change: its click still advances (estimate-first).
    if (estimateFirst) step.addEventListener("click", onPick);
    const skip = step.querySelector("[start-skip]");
    if (skip) {
      skip.addEventListener("click", () => {
        dataLayer.push({ event: "est_skip" });
        setStep(idx + 1);
      });
    }
    const nb = step.querySelector("[start-next]");
    if (nb) {
      nb.addEventListener("click", () => {
        // estimate-first: Next needs every group, like the auto-advance (Skip moves on without).
        const ok = estimateFirst ? allAnswered(step) : step.querySelector('input[type="radio"]:checked');
        if (!ok) {
          setStepError(step, true);
          return;
        }
        setStepError(step, false);
        report();
        setStep(idx + 1);
      });
    }
  });

  // contact submit -> loading. Engine runs before valuation (its tag is earlier), so
  // an invalid form stops here (stopImmediatePropagation) and valuation never fires.
  const contactStep = steps[contactIdx];
  if (contactStep) {
    const submit = contactStep.querySelector("[start-ready-button]");
    if (submit) {
      submit.addEventListener("click", (e) => {
        if (Date.now() - contactShownAt < READY_GUARD_MS || !validateContact(contactStep)) {
          e.stopImmediatePropagation();
          e.preventDefault();
          return;
        }
        showFinal("loading");
      });
    }
    const onEdit = (e) => {
      const key = e.target.getAttribute?.("data-input");
      if (!key || !contactStep.querySelector("[start-field-error]")) return;
      markInvalid(e.target, false);
      clearFieldErrors(contactStep, key);
    };
    contactStep.addEventListener("input", onEdit);
    contactStep.addEventListener("change", onEdit);
  }

  // estimate-first: email step -> next step (lead.js sends on the same click)
  const emailStep = steps[estimateIdx];
  if (emailStep) {
    const btn = emailStep.querySelector("[start-email-button]");
    btn.addEventListener("click", (e) => {
      if (!validateEmailStep(emailStep)) {
        e.stopImmediatePropagation();
        e.preventDefault();
        return;
      }
      const email = String(emailStep.querySelector('[data-input="email"]')?.value || "").trim();
      if (email !== sent.email) {
        sent.email = email;
        dataLayer.push({ event: "est_email_submitted" });
      }
      setStep(estimateIdx + 1);
    });
  }

  // estimate-first: call step -> result (call requested or declined)
  const callStep = steps[callIdx];
  if (callStep) {
    callStep.querySelector("[start-call-button]").addEventListener("click", (e) => {
      if (!validateCallStep(callStep)) {
        e.stopImmediatePropagation();
        e.preventDefault();
        return;
      }
      dataLayer.push({ event: "est_call_requested" });
      toResult();
    });
  }
  frame.querySelectorAll("[start-decline]").forEach((b) =>
    b.addEventListener("click", () => {
      dataLayer.push({ event: "est_call_declined" });
      toResult();
    })
  );

  // Enter in a text field of the email / call step presses that step's button.
  [
    [emailStep, "[start-email-button]"],
    [callStep, "[start-call-button]"],
  ].forEach(([step, sel]) => {
    if (!step) return;
    step.addEventListener("keydown", (e) => {
      const t = e.target;
      if (e.key !== "Enter" || !t.matches("input") || t.matches('[type="checkbox"], [type="radio"]'))
        return;
      e.preventDefault();
      step.querySelector(sel).click();
    });
  });

  // back buttons -> previous step
  steps.forEach((step, idx) => {
    const b = step.querySelector("[start-step-back]");
    if (b) b.addEventListener("click", () => setStep(idx - 1));
  });

  // "Start again" from the result/noresults screen -> back to step 0
  const restart = $("[start-restart]");
  if (restart) restart.addEventListener("click", () => setStep(0));

  // "Try again" on the failure screen -> the step whose button asks for the estimate
  const retry = $("[start-retry]");
  if (retry) retry.addEventListener("click", () => setStep(contactIdx >= 0 ? contactIdx : addressIdx));

  doc
    .querySelectorAll(
      "[start-start-button], [start-next], [start-step-back], [start-ready-button], [start-restart], [start-retry], " +
        "[start-email-button], [start-call-button], [start-decline], [start-skip]"
    )
    .forEach(keyboardButton);

  // Let the valuation module drive the final transitions.
  if (typeof window !== "undefined") window.estGoTo = estGoTo;
}

// Reveal loading checklist items one by one (decorative; CSS animates .is-active).
function runChecklist(loadingEl) {
  Array.from(loadingEl.querySelectorAll("[start-loading-step]")).forEach((el, i) => {
    setTimeout(() => el.classList.add("is-active"), i * 700);
  });
}

if (typeof window !== "undefined") {
  window.addEventListener("DOMContentLoaded", () => initStepper());
}
