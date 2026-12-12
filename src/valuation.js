/* Valuation + lead-transfer. JS binds to data-* / contract attributes only.
   Behaviour ported 1:1 from the inline embed; contract unchanged (rename = Plan 2c).
   Two triggers: a click on [start-ready-button] (estimate after the contacts, then the
   result screen) and the window event staymo:address-ready from engine.js in the
   estimate-first flow (estimate straight after the address, then estGoTo("estimate");
   the result screen comes later, the chart is drawn whenever it shows).
   [data-output="beds-label"] gets "Studio" / "1 bedroom" / "N bedrooms". */

export function getUTMFromURL(href) {
  const q = new URL(href).searchParams;
  const keys = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"];
  const out = {};
  keys.forEach((k) => {
    const v = q.get(k);
    if (v !== null) out[k] = v;
  });
  return out;
}

export function splitFullName(fullName) {
  const parts = (fullName || "")
    .toString()
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .filter(Boolean);

  return {
    firstName: parts[0] || "",
    lastName: parts.length > 1 ? parts.slice(1).join(" ") : ""
  };
}

export function buildRequestBody({ fullAddress, postcode, beds, utm }) {
  const parts = [
    `Full_Address=${encodeURIComponent(fullAddress || postcode)}`,
    `postcode=${encodeURIComponent(postcode)}`,
    `Bedrooms-4=${encodeURIComponent(beds)}`
  ];

  for (const [k, v] of Object.entries(utm || {})) {
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
  }

  return parts.join("&");
}

// "Studio" for 0, "1 bedroom", "N bedrooms"; "" when there is no number.
export function bedsLabel(beds) {
  const t = String(beds ?? "").trim();
  const n = Number(t);
  if (!t || !Number.isFinite(n)) return "";
  if (n === 0) return "Studio";
  return n === 1 ? "1 bedroom" : `${n} bedrooms`;
}

export function isValidEstimate(r) {
  const min = r?.minimum;
  const max = r?.maximum;

  const okMin = min != null && String(min).trim() !== "" && String(min).trim() !== "0";
  const okMax = max != null && String(max).trim() !== "";

  return okMin && okMax;
}

export function getValue(el) {
  if (!el) return "";

  const tag = (el.tagName || "").toLowerCase();

  if (tag === "input" || tag === "select" || tag === "textarea") {
    return (el.value || "").toString().trim();
  }

  return (
    el.getAttribute("data-value") ||
    el.getAttribute("value") ||
    el.textContent ||
    ""
  )
    .toString()
    .trim();
}

export function getBedsValue(el) {
  if (!el) return "";

  const a = el.getAttribute("data-rooms-input");

  return a && a.trim() ? a.trim() : getValue(el);
}

function setFieldValue(el, value) {
  if (!el || value == null) return;

  const v = value.toString();
  const tag = (el.tagName || "").toLowerCase();

  if (tag === "input" || tag === "textarea" || tag === "select") {
    el.value = v;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  } else {
    el.textContent = v;
  }
}

// Write a value to EVERY matching output.
// The same data-output can appear on loading, noresults and result screens.
function writeOutputs(doc, sel, val) {
  doc.querySelectorAll(sel).forEach((el) => {
    el.textContent = val;
  });
}

export function applyOutputs(doc, { response, fullAddress, postcode, beds, leadstart }) {
  const occupancy = response?.occupancy || "84";

  const {
    minimum,
    maximum,
    annual,
    show_address: showAddress,
    ll_annual: llAnnual
  } = response || {};

  setFieldValue(doc.querySelector('[data-process="postcode"]'), postcode);
  setFieldValue(doc.querySelector('[data-process="property_bedrooms"]'), beds);
  setFieldValue(
    doc.querySelector('[data-process="property_address"]'),
    fullAddress || showAddress || postcode
  );
  setFieldValue(doc.querySelector('[data-process="sourcepath"]'), leadstart || "");

  const set = (sel, val) => writeOutputs(doc, sel, val);

  const num = (v) => Number(String(v ?? "").replace(/[^0-9.]/g, "")) || 0;
  const money = (v) => `£${num(v).toLocaleString("en-GB")}`;

  // Main monthly estimate range from API.
  // Example API value: "£8,400 - £13,650"
   
  const estimateRange = response?.estimate || `${money(minimum)} - ${money(maximum)}`;
      set('[data-output="minimum-value"]', money(minimum));
      set('[data-output="maximum-value"]', money(maximum));
      set('[data-output="estimate-range"]', estimateRange);
      set('[data-output="occupancy-value"]', `${occupancy}%`);

  if (annual) {
    set('[data-output="annual-revenue"]', money(annual));
  }

  // Uplift vs a standard long-term let = short-term annual − long-term annual.
  const annualN = num(annual);
  const occN = num(occupancy);
  const llAnnualN = num(llAnnual);

  if (annualN && llAnnualN) {
    set('[data-output="delta-annual"]', `+${money(annualN - llAnnualN)}`);
  }

  // Derived stats from annual + occupancy.
  if (annualN) {
    const monthly = Math.round(annualN / 12);

    set('[data-output="monthly-value"]', money(monthly));

    if (occN) {
      set(
        '[data-output="nightly-value"]',
        money(Math.round(monthly / (30 * (occN / 100))))
      );
    }
  }

  set('[data-output="address"]', showAddress || fullAddress || postcode);

  const bl = bedsLabel(beds);
  if (bl) set('[data-output="beds-label"]', bl);

  // Hidden/form field used for HubSpot.
  // Must receive the monthly estimate range, not annual revenue.
  const estimationValue = estimateRange;
  const estimationField = doc.querySelector('[form_data="estimation"]');

  function writeEstimationField() {
    if (!estimationField) return;

    estimationField.value = estimationValue;
    estimationField.defaultValue = estimationValue;
    estimationField.setAttribute("value", estimationValue);
  }

  writeEstimationField();
  setTimeout(writeEstimationField, 100);
  setTimeout(writeEstimationField, 500);
  setTimeout(writeEstimationField, 1000);

  // Force visible estimate range again in case the result screen/card updates after applyOutputs.
  function writeEstimateRange() {
    doc.querySelectorAll('[data-output="estimate-range"]').forEach((el) => {
      el.textContent = estimateRange;
    });
  }

  writeEstimateRange();
  setTimeout(writeEstimateRange, 100);
  setTimeout(writeEstimateRange, 500);
  setTimeout(writeEstimateRange, 1000);

  // Let the HubSpot bridge know the estimate is ready.
  window.dispatchEvent(
    new CustomEvent("staymo:estimate-ready", {
      detail: {
        response,
        estimationValue,
        estimateRange
      }
    })
  );
}

// Drive the funnel transition via the engine's screen controller.
function goTo(doc, key) {
  if (typeof window !== "undefined" && typeof window.estGoTo === "function") {
    window.estGoTo(key);
  }
}

// Show the noresults screen.
// applyOutputs never runs on this path, so write the attempted address here too.
function showNoResultsState(doc, address) {
  if (address != null) {
    writeOutputs(doc, '[data-output="address"]', address);
  }

  goTo(doc, "noresults");
}

// Draw the chart once the result screen is actually visible.
// longTerm = ll_estimate monthly long-term rent.
// One waiting observer at a time: a newer estimate replaces the older one's draw.
let chartObs = null;
function stopChartWait() {
  if (chartObs) chartObs.disconnect();
  chartObs = null;
}

function drawChartWhenVisible(doc, min, max, longTerm) {
  stopChartWait();
  if (!window.initChart) return;

  const screen = doc.querySelector("[start-result]");

  if (!screen) {
    window.initChart(min, max, longTerm);
    return;
  }

  if (getComputedStyle(screen).display !== "none") {
    window.initChart(min, max, longTerm);
    return;
  }

  const obs = new MutationObserver(() => {
    if (getComputedStyle(screen).display !== "none") {
      stopChartWait();
      window.initChart(min, max, longTerm);
    }
  });
  chartObs = obs;

  obs.observe(screen, {
    attributes: true,
    attributeFilter: ["style", "class"]
  });
}

export function initValuation(doc = document) {
  // estimateFirst: the address alone started it; the estimate step comes next.
  function run(estimateFirst) {
    const addressEl =
      doc.querySelector("#autocompleteHero") ||
      doc.querySelector('[data-input-id="address-search"]');

    const postcodeEl = doc.querySelector('[data-input-id="postal-code-result"]');
    const bedsEl = doc.querySelector("[data-rooms-input]");

    const fullAddress = getValue(addressEl);
    const postcode = getValue(postcodeEl);
    const beds = getBedsValue(bedsEl);

    if (!postcode || !beds) {
      showNoResultsState(doc, fullAddress || postcode);
      return;
    }

    const leadstart = (
      new URL(doc.location?.href || location.href).searchParams.get("sourcepath") || ""
    ).trim();

    const body = buildRequestBody({
      fullAddress,
      postcode,
      beds,
      utm: getUTMFromURL(location.href)
    });

    fetch("https://valuation.staymo.com/smarthost-estimate.php", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body
    })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((response) => {
        if (!isValidEstimate(response)) {
          showNoResultsState(doc, response.show_address || fullAddress || postcode);
          return;
        }

        applyOutputs(doc, {
          response,
          fullAddress,
          postcode,
          beds,
          leadstart
        });

        goTo(doc, estimateFirst ? "estimate" : "result");

        drawChartWhenVisible(
          doc,
          response.minimum,
          response.maximum,
          response.ll_estimate
        );
      })
      .catch(() => {
        showNoResultsState(doc, fullAddress || postcode);
      });
  }

  function onClick(e) {
    if (!e.target.closest("[start-ready-button]")) return;
    setTimeout(() => run(false), 0);
  }
  const onAddress = () => run(true);

  doc.addEventListener("click", onClick);
  window.addEventListener("staymo:address-ready", onAddress);

  return function destroy() {
    doc.removeEventListener("click", onClick);
    window.removeEventListener("staymo:address-ready", onAddress);
    stopChartWait();
  };
}

if (typeof window !== "undefined") {
  window.addEventListener("DOMContentLoaded", () => initValuation());
}
