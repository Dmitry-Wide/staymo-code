/* Inline address form — a compact "address + Get estimate" form inside a page
   (home "how it works", step 1) that behaves like the header address bar's
   address part (header-address.js): no beds, the visitor goes to /start-hosting
   and its step 0 asks them. No modes, motion, geolocation or clear button.

   Markup contract (Webflow), any number of roots per page:
     [data-form-type="inline-address"]     root; data-inline-addr-location="home-steps"
                                           names it in analytics (form_location).
                                           Better a div than a Webflow Form block;
                                           if it is (or sits in) a <form>, that
                                           form never submits natively nor reaches
                                           Webflow's form handler.
       [data-input-id="address-search"]    the address field (Google Places
                                           attaches on focus via autocomplete.js,
                                           which also fills the postcode below)
       [data-input-id="postal-code-result"]  hidden postcode field
       button[data-inline-addr-submit]     "Get estimate"
       [data-input-id="page-title"]        optional: its value (or text) is the
                                           sourcepath; else document.title
   Google Places, validation and error hints come from the site-wide code:
   window.staymoValidateAddress / staymoShowAddrError / staymoClearAddrError.

   Behaviour:
     Picking a Google suggestion only fills the field (and the postcode); the
     button or Enter submits. An Enter on a highlighted suggestion (Google's
     .pac-container has a .pac-item-selected — Google-owned markup, so classes
     here) only picks. Empty field → nothing happens. Invalid → staymoShowAddrError on the
     field, no navigation. Valid → sessionStorage "staymo_address"
     ({address, postal, beds?, ts, src:"inline"}; beds kept from a fresh (<30 min)
     stored entry with the same postcode), then
     /start-hosting?address=…&postal-code=…&sourcepath=<title> + ad params
     (utm_*, hsa_*, gclid, fbclid, msclkid), the same shape as the header bar.
   dataLayer: inline_address_focus (first focus of each root),
              inline_address_submit {method: "pick"|"typed"|"stored", form_location}
              (method as at the click / Enter).
   Prefill, like the header bar: an empty field takes a fresh (<30 min)
   "staymo_address" entry on init — address, postcode and the pick flag
   (data-place-selected="1"), so it submits without a new lookup; any edit
   drops the flag and the postcode (done here too, since autocomplete.js's own
   listener exists only once Maps has loaded). It never auto-submits.
   Listeners live on the root (and its form), so the header bar and the hero
   form on the same page are untouched. */

export const STORAGE_KEY = "staymo_address";
const ROOT_SELECTOR = '[data-form-type="inline-address"]';
const ADDRESS_SELECTOR = '[data-input-id="address-search"]';
const POSTAL_SELECTOR = '[data-input-id="postal-code-result"]';
const PASS_THROUGH = /^(utm_|hsa_)|^(gclid|fbclid|msclkid)$/;
export const ENTER_DELAY_MS = 300;
export const STORAGE_TTL_MS = 30 * 60 * 1000;

// Same shape and order as header-address.js's buildStartUrl.
export function buildStartUrl({ address, postal, title, pathname, search }) {
  const params = new URLSearchParams();
  params.set("address", address);
  params.set("postal-code", postal);
  params.set("sourcepath", (title || "").trim() || pathname || "/");
  new URLSearchParams(search || "").forEach((value, key) => {
    if (PASS_THROUGH.test(key)) params.append(key, value);
  });
  return `/start-hosting?${params.toString()}`;
}

const normalizePostcode = (p) => String(p || "").replace(/\s+/g, "").toUpperCase();

// Fresh entry ({address, postal, beds?, ts, src}) or null, like header-address.js's
// readStored. Never throws (private mode, bad JSON).
export function readStored(storage, now = Date.now()) {
  try {
    const entry = JSON.parse((storage && storage.getItem(STORAGE_KEY)) || "null");
    if (!entry || typeof entry !== "object" || !entry.address || !entry.postal) return null;
    const age = now - Number(entry.ts);
    return age >= 0 && age < STORAGE_TTL_MS ? entry : null;
  } catch (e) {
    return null;
  }
}

function storedBeds(storage, postal) {
  const entry = readStored(storage);
  if (entry && entry.beds && normalizePostcode(entry.postal) === normalizePostcode(postal)) return String(entry.beds);
  return undefined;
}

function store(storage, address, postal) {
  if (!storage) return;
  try {
    const entry = { address, postal, ts: Date.now(), src: "inline" };
    const beds = storedBeds(storage, postal);
    if (beds) entry.beds = beds;
    storage.setItem(STORAGE_KEY, JSON.stringify(entry));
  } catch (e) {
    /* storage full or blocked: the URL still carries the address */
  }
}

function setup(root, win, doc) {
  const input = root.querySelector(ADDRESS_SELECTOR);
  if (!input) return null;
  const postalInput = root.querySelector(POSTAL_SELECTOR);
  const button = root.querySelector("[data-inline-addr-submit]");
  const form = root.closest("form") || root.querySelector("form");
  const location = root.getAttribute("data-inline-addr-location") || "";
  const storage = (() => {
    try {
      return win.sessionStorage;
    } catch (e) {
      return null;
    }
  })();
  const dataLayer = (win.dataLayer = win.dataLayer || []);
  root.setAttribute("data-inline-addr-ready", "");

  let submitting = false;
  let focusTracked = false;

  const title = () => {
    const el = root.querySelector('[data-input-id="page-title"]');
    const v = el ? ("value" in el ? el.value : el.textContent) : "";
    return String(v || "").trim() || doc.title;
  };

  let fill = null; // value of our own prefill, to report method "stored"
  const methodNow = () =>
    fill !== null && input.value === fill ? "stored" : input.dataset.placeSelected === "1" ? "pick" : "typed";

  // A suggestion highlighted in Google's visible dropdown: Enter picks it.
  const suggestionHighlighted = () =>
    [...doc.querySelectorAll(".pac-container")].some(
      (c) => c.style.display !== "none" && c.querySelector(".pac-item-selected")
    );

  const submit = async (method = methodNow()) => {
    if (submitting) return;
    if (!input.value.trim()) return;
    submitting = true;
    let ok = false;
    try {
      ok =
        typeof win.staymoValidateAddress === "function"
          ? Boolean(await win.staymoValidateAddress(input))
          : Boolean(postalInput && postalInput.value.trim());
    } catch (e) {
      ok = false;
    }
    const postal = postalInput ? postalInput.value.trim() : "";
    if (!ok || !postal) {
      submitting = false;
      if (typeof win.staymoShowAddrError === "function") win.staymoShowAddrError(input);
      return;
    }
    const address = input.value.trim();
    store(storage, address, postal);
    dataLayer.push({ event: "inline_address_submit", method, form_location: location });
    win.location.assign(
      buildStartUrl({ address, postal, title: title(), pathname: win.location.pathname, search: win.location.search })
    );
  };

  input.addEventListener("focus", () => {
    if (focusTracked) return;
    focusTracked = true;
    dataLayer.push({ event: "inline_address_focus", form_location: location });
  });

  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    e.preventDefault(); // no native form submit
    if (!input.value.trim()) return;
    if (suggestionHighlighted()) return; // this Enter is Google's pick
    // Let Google's own Enter handling (place_changed) run first.
    const method = methodNow();
    win.setTimeout(() => submit(method), ENTER_DELAY_MS);
  });

  if (button)
    button.addEventListener("click", (e) => {
      e.preventDefault(); // a <button> in a form would submit it
      submit(methodNow());
    });

  // Backstop: nothing else may submit the form natively or reach Webflow's
  // delegated form handler (it listens on document).
  if (form)
    form.addEventListener(
      "submit",
      (e) => {
        e.preventDefault();
        e.stopPropagation();
      },
      true
    );

  // --- Prefill from a fresh stored entry ---
  const stored = readStored(storage);
  if (stored && !input.value.trim()) {
    input.value = String(stored.address);
    if (postalInput) postalInput.value = String(stored.postal);
    input.dataset.placeSelected = "1";
    fill = input.value;
    if (typeof win.staymoClearAddrError === "function") win.staymoClearAddrError(input);
    input.addEventListener("input", () => {
      if (fill === null || input.value === fill) return;
      fill = null;
      delete input.dataset.placeSelected;
      if (postalInput) postalInput.value = "";
    });
  }

  // Back/forward cache restores the page mid-"submitting".
  win.addEventListener("pageshow", () => {
    submitting = false;
  });

  return { submit };
}

export function initInlineAddress(doc = document, win = window) {
  return [...doc.querySelectorAll(`${ROOT_SELECTOR}:not([data-inline-addr-ready])`)]
    .map((r) => setup(r, win, doc))
    .filter(Boolean);
}

if (typeof window !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => initInlineAddress());
  else initInlineAddress();
}
