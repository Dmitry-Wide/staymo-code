import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { initInlineAddress, buildStartUrl, STORAGE_KEY, ENTER_DELAY_MS } from "../src/inline-address.js";

function memStore(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => (data[k] = String(v)),
    removeItem: (k) => delete data[k],
  };
}

function makeWin({ valid = true, search = "", storage = memStore() } = {}) {
  const win = {
    dataLayer: [],
    sessionStorage: storage,
    location: { pathname: "/", search, assign: vi.fn() },
    setTimeout: (f, ms) => setTimeout(f, ms),
    addEventListener: () => {},
    staymoShowAddrError: vi.fn(),
    // Like the site code: valid fills the postcode, invalid leaves it.
    staymoValidateAddress: vi.fn(async (input) => {
      if (!valid) return false;
      const postal = input.closest("[data-form-type]").querySelector('[data-input-id="postal-code-result"]');
      if (!postal.value) postal.value = "SW1V 1LW";
      return true;
    }),
  };
  return win;
}

// Home step 1: "Ready to get started?" → address + Get estimate. Plus the
// header bar and the hero form, which must stay untouched.
function page({ asForm = false, title = "" } = {}) {
  const tag = asForm ? "form" : "div";
  document.title = "Staymo — Home";
  document.body.innerHTML = `
    <div data-hdr-addr data-form-type="header-address"><input data-input-id="address-search" id="hdr"><input type="hidden" data-input-id="postal-code-result" id="hdr-pc"><a data-hdr-addr-submit href="/start-hosting">Get started</a></div>
    <div data-form-type="main-estimate"><input data-input-id="address-search" id="hero"><input type="hidden" data-input-id="postal-code-result"><button data-action="get-estimate">Go</button></div>
    <${tag} data-form-type="inline-address" data-inline-addr-location="home-steps">
      <input data-input-id="address-search" id="addr">
      <input type="hidden" data-input-id="postal-code-result" id="pc">
      ${title ? `<input type="hidden" data-input-id="page-title" value="${title}">` : ""}
      <button data-inline-addr-submit>Get estimate</button>
    </${tag}>`;
  const root = document.querySelector('[data-form-type="inline-address"]');
  return {
    root,
    input: document.getElementById("addr"),
    postal: document.getElementById("pc"),
    button: root.querySelector("[data-inline-addr-submit]"),
  };
}

const settle = () => new Promise((r) => setTimeout(r, 0));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const enter = (el) => {
  const e = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
  el.dispatchEvent(e);
  return e;
};

let win;
beforeEach(() => {
  win = makeWin();
});

describe("buildStartUrl", () => {
  it("has the header bar's shape and carries ad params only", () => {
    expect(
      buildStartUrl({
        address: "1 Test St, London",
        postal: "SW1V 1LW",
        title: "Staymo — Home",
        pathname: "/",
        search: "?utm_source=g&x=1&gclid=G&address=no",
      })
    ).toBe("/start-hosting?address=1+Test+St%2C+London&postal-code=SW1V+1LW&sourcepath=Staymo+%E2%80%94+Home&utm_source=g&gclid=G");
    expect(buildStartUrl({ address: "a", postal: "E14", title: " ", pathname: "/x" })).toBe(
      "/start-hosting?address=a&postal-code=E14&sourcepath=%2Fx"
    );
  });
});

describe("init", () => {
  it("marks the root ready, once", () => {
    const { root } = page();
    expect(initInlineAddress(document, win).length).toBe(1);
    expect(root.hasAttribute("data-inline-addr-ready")).toBe(true);
    expect(initInlineAddress(document, win).length).toBe(0);
  });

  it("a root without an address field is skipped", () => {
    document.body.innerHTML = `<div data-form-type="inline-address"></div>`;
    expect(initInlineAddress(document, win).length).toBe(0);
  });
});

describe("submit", () => {
  it("button: valid address → storage, dataLayer, /start-hosting", async () => {
    win = makeWin({ search: "?utm_campaign=c" });
    const { input, button } = page();
    initInlineAddress(document, win);
    input.value = "1 Test St, London";
    button.click();
    await settle();
    expect(win.staymoValidateAddress).toHaveBeenCalledWith(input);
    expect(win.location.assign).toHaveBeenCalledWith(
      "/start-hosting?address=1+Test+St%2C+London&postal-code=SW1V+1LW&sourcepath=Staymo+%E2%80%94+Home&utm_campaign=c"
    );
    const stored = JSON.parse(win.sessionStorage.data[STORAGE_KEY]);
    expect(stored).toMatchObject({ address: "1 Test St, London", postal: "SW1V 1LW", src: "inline" });
    expect(stored.beds).toBeUndefined();
    expect(win.dataLayer).toContainEqual({ event: "inline_address_submit", method: "typed", form_location: "home-steps" });
  });

  it("keeps beds from a stored entry with the same postcode", async () => {
    const storage = memStore({ [STORAGE_KEY]: JSON.stringify({ address: "x", postal: "sw1v1lw", beds: "2", ts: Date.now() }) });
    win = makeWin({ storage });
    const { input, button } = page();
    initInlineAddress(document, win);
    input.value = "1 Test St";
    button.click();
    await settle();
    expect(JSON.parse(storage.data[STORAGE_KEY]).beds).toBe("2");
  });

  it("ignores beds from a stale (≥30 min) or future entry", async () => {
    for (const ts of [Date.now() - 31 * 60 * 1000, Date.now() + 60000]) {
      const storage = memStore({ [STORAGE_KEY]: JSON.stringify({ address: "x", postal: "SW1V 1LW", beds: "2", ts }) });
      win = makeWin({ storage });
      const { input, button } = page();
      initInlineAddress(document, win);
      input.value = "1 Test St";
      button.click();
      await settle();
      expect(JSON.parse(storage.data[STORAGE_KEY]).beds).toBeUndefined();
    }
  });

  it("sourcepath from [data-input-id=page-title]", async () => {
    const { input, button } = page({ title: "Home v3" });
    initInlineAddress(document, win);
    input.value = "1 Test St";
    button.click();
    await settle();
    expect(win.location.assign.mock.calls[0][0]).toContain("sourcepath=Home+v3");
  });

  it("invalid → error on the field, no navigation, no storage", async () => {
    win = makeWin({ valid: false });
    const { input, button } = page();
    initInlineAddress(document, win);
    input.value = "nowhere";
    button.click();
    await settle();
    expect(win.staymoShowAddrError).toHaveBeenCalledWith(input);
    expect(win.location.assign).not.toHaveBeenCalled();
    expect(win.sessionStorage.data[STORAGE_KEY]).toBeUndefined();
    // can try again
    win.staymoValidateAddress.mockImplementation(async () => true);
    document.getElementById("pc").value = "E14";
    button.click();
    await settle();
    expect(win.location.assign).toHaveBeenCalledTimes(1);
  });

  it("empty field → nothing", async () => {
    const { button } = page();
    initInlineAddress(document, win);
    button.click();
    await settle();
    expect(win.staymoValidateAddress).not.toHaveBeenCalled();
    expect(win.staymoShowAddrError).not.toHaveBeenCalled();
  });

  it("a validator that throws counts as invalid", async () => {
    win.staymoValidateAddress = vi.fn(async () => {
      throw new Error("x");
    });
    const { input, button } = page();
    initInlineAddress(document, win);
    input.value = "a";
    button.click();
    await settle();
    expect(win.staymoShowAddrError).toHaveBeenCalled();
    expect(win.location.assign).not.toHaveBeenCalled();
  });

  it("double click submits once", async () => {
    let release;
    win.staymoValidateAddress = vi.fn(
      (input) =>
        new Promise((r) => {
          release = () => {
            document.getElementById("pc").value = "E14";
            r(true);
          };
        })
    );
    const { input, button } = page();
    initInlineAddress(document, win);
    input.value = "a";
    button.click();
    button.click();
    release();
    await settle();
    expect(win.staymoValidateAddress).toHaveBeenCalledTimes(1);
    expect(win.location.assign).toHaveBeenCalledTimes(1);
  });

  it("method is pick after a Google suggestion", async () => {
    const { input, button } = page();
    initInlineAddress(document, win);
    input.value = "1 Test St";
    input.dataset.placeSelected = "1";
    button.click();
    await settle();
    expect(win.dataLayer).toContainEqual({ event: "inline_address_submit", method: "pick", form_location: "home-steps" });
  });
});

describe("Enter and picks", () => {
  it("picking a suggestion only fills — no submit", async () => {
    const { input, postal } = page();
    initInlineAddress(document, win);
    input.value = "1 Test St, London";
    input.dataset.placeSelected = "1";
    postal.value = "SW1V 1LW";
    await wait(ENTER_DELAY_MS + 20);
    expect(win.location.assign).not.toHaveBeenCalled();
  });

  it("Enter submits after the delay and blocks the native submit", async () => {
    const { input } = page();
    initInlineAddress(document, win);
    input.value = "1 Test St";
    const e = enter(input);
    expect(e.defaultPrevented).toBe(true);
    expect(win.staymoValidateAddress).not.toHaveBeenCalled();
    await wait(ENTER_DELAY_MS + 20);
    expect(win.location.assign).toHaveBeenCalledTimes(1);
  });

  // Google's dropdown, appended to <body>; ArrowDown writes the suggestion
  // into the field and marks the row .pac-item-selected.
  function pac({ shown = true, selected = true } = {}) {
    const c = document.createElement("div");
    c.className = "pac-container";
    c.style.display = shown ? "" : "none";
    c.innerHTML = `<div class="pac-item ${selected ? "pac-item-selected" : ""}">1 Test St</div><div class="pac-item">2 Test St</div>`;
    document.body.appendChild(c);
    return c;
  }

  it("an Enter on a highlighted suggestion only picks, even if place details come late", async () => {
    const { input } = page();
    initInlineAddress(document, win);
    const c = pac();
    input.value = "1 Test St, London"; // written by ArrowDown
    enter(input);
    await wait(ENTER_DELAY_MS + 50); // place_changed has not fired yet
    expect(win.staymoValidateAddress).not.toHaveBeenCalled();
    input.dataset.placeSelected = "1"; // details arrive
    c.style.display = "none";
    await wait(20);
    expect(win.location.assign).not.toHaveBeenCalled();
    enter(input); // the next Enter submits, as a pick
    await wait(ENTER_DELAY_MS + 20);
    expect(win.location.assign).toHaveBeenCalledTimes(1);
    expect(win.dataLayer).toContainEqual({ event: "inline_address_submit", method: "pick", form_location: "home-steps" });
  });

  it("a keyboard re-pick after a first pick only picks", async () => {
    const { input } = page();
    initInlineAddress(document, win);
    input.value = "1 Test St, London";
    input.dataset.placeSelected = "1";
    pac();
    input.value = "2 Test St, London"; // ArrowDown to another row
    enter(input);
    await wait(ENTER_DELAY_MS + 20);
    expect(win.location.assign).not.toHaveBeenCalled();
  });

  it("a hidden dropdown with a stale highlight does not block Enter", async () => {
    const { input } = page();
    initInlineAddress(document, win);
    pac({ shown: false });
    input.value = "1 Test St";
    enter(input);
    await wait(ENTER_DELAY_MS + 20);
    expect(win.location.assign).toHaveBeenCalledTimes(1);
  });

  it("method is taken at the Enter (Google may clear the pick flag after)", async () => {
    const { input } = page();
    initInlineAddress(document, win);
    input.value = "1 Test St, London";
    input.dataset.placeSelected = "1";
    document.getElementById("pc").value = "SW1V 1LW";
    enter(input);
    input.dataset.placeSelected = ""; // place_changed with only {name}
    await wait(ENTER_DELAY_MS + 20);
    expect(win.dataLayer).toContainEqual({ event: "inline_address_submit", method: "pick", form_location: "home-steps" });
  });

  it("Enter on an empty field does nothing", async () => {
    const { input } = page();
    initInlineAddress(document, win);
    expect(enter(input).defaultPrevented).toBe(true);
    await wait(ENTER_DELAY_MS + 20);
    expect(win.staymoValidateAddress).not.toHaveBeenCalled();
  });
});

describe("as a <form>", () => {
  it("never submits natively nor reaches document-level form handlers", async () => {
    const { root, input, button } = page({ asForm: true });
    initInlineAddress(document, win);
    const onDoc = vi.fn();
    document.addEventListener("submit", onDoc);
    const e = new Event("submit", { bubbles: true, cancelable: true });
    root.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(onDoc).not.toHaveBeenCalled();
    input.value = "1 Test St";
    const c = new MouseEvent("click", { bubbles: true, cancelable: true });
    button.dispatchEvent(c);
    expect(c.defaultPrevented).toBe(true);
    await settle();
    expect(win.location.assign).toHaveBeenCalledTimes(1);
    expect(onDoc).not.toHaveBeenCalled();
    document.removeEventListener("submit", onDoc);
  });
});

describe("prefill from storage", () => {
  const entry = (o = {}) => JSON.stringify({ address: "1 Test St, London", postal: "SW1V 1LW", ts: Date.now() - 60000, src: "header", ...o });

  it("an empty field takes a fresh entry; submit goes through as stored", async () => {
    win = makeWin({ storage: memStore({ [STORAGE_KEY]: entry({ beds: "3" }) }) });
    const { input, postal, button } = page();
    initInlineAddress(document, win);
    expect(input.value).toBe("1 Test St, London");
    expect(postal.value).toBe("SW1V 1LW");
    expect(input.dataset.placeSelected).toBe("1");
    expect(win.location.assign).not.toHaveBeenCalled(); // never auto-submits
    button.click();
    await settle();
    expect(win.location.assign.mock.calls[0][0]).toContain("postal-code=SW1V+1LW");
    expect(win.dataLayer).toContainEqual({ event: "inline_address_submit", method: "stored", form_location: "home-steps" });
    expect(JSON.parse(win.sessionStorage.data[STORAGE_KEY])).toMatchObject({ beds: "3", src: "inline" });
  });

  it("an edited prefill reports typed", async () => {
    win = makeWin({ storage: memStore({ [STORAGE_KEY]: entry() }) });
    const { input, postal, button } = page();
    initInlineAddress(document, win);
    // a real edit before Maps (and autocomplete.js's input listener) loaded
    input.value = "2 Other St";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(input.dataset.placeSelected).toBeUndefined();
    expect(postal.value).toBe(""); // the old postcode never goes with the new address
    button.click();
    await settle();
    expect(win.staymoValidateAddress).toHaveBeenCalled();
    expect(win.location.assign.mock.calls[0][0]).toContain("address=2+Other+St");
    expect(win.dataLayer).toContainEqual({ event: "inline_address_submit", method: "typed", form_location: "home-steps" });
  });

  it.each([
    ["stale", { ts: Date.now() - 31 * 60 * 1000 }],
    ["future", { ts: Date.now() + 60000 }],
    ["no postcode", { postal: "" }],
    ["no address", { address: "" }],
  ])("ignores a %s entry", (_, o) => {
    win = makeWin({ storage: memStore({ [STORAGE_KEY]: entry(o) }) });
    const { input, postal } = page();
    initInlineAddress(document, win);
    expect(input.value).toBe("");
    expect(postal.value).toBe("");
  });

  it("ignores bad JSON and blocked storage", () => {
    win = makeWin({ storage: memStore({ [STORAGE_KEY]: "{oops" }) });
    let s = page();
    initInlineAddress(document, win);
    expect(s.input.value).toBe("");
    win = makeWin();
    Object.defineProperty(win, "sessionStorage", { get: () => { throw new Error("blocked"); } });
    s = page();
    initInlineAddress(document, win);
    expect(s.input.value).toBe("");
  });

  it("keeps what is already in the field", () => {
    win = makeWin({ storage: memStore({ [STORAGE_KEY]: entry() }) });
    const { root, input } = page();
    input.value = "typed before init";
    initInlineAddress(document, win);
    expect(input.value).toBe("typed before init");
    expect(root.querySelector('[data-input-id="postal-code-result"]').value).toBe("");
  });
});

describe("autocomplete.js finds this form's postcode field", () => {
  it.each([
    ["div root", (f) => `<div data-form-type="inline-address">${f}</div>`],
    ["form root", (f) => `<form data-form-type="inline-address">${f}</form>`],
    ["Webflow form block", (f) => `<div class="w-form"><form id="wf-form-x"><div data-form-type="inline-address">${f}</div></form></div>`],
  ])("%s", async (_, wrap) => {
    const { findNearestPostalInput } = await import("../src/autocomplete.js");
    const fields = `<input data-input-id="address-search" id="addr"><input type="hidden" data-input-id="postal-code-result" id="pc">`;
    document.body.innerHTML =
      `<div data-form-type="header-address"><input data-input-id="address-search"><input type="hidden" data-input-id="postal-code-result" id="hdr-pc"></div>` +
      wrap(fields);
    expect(findNearestPostalInput(document.getElementById("addr"))).toBe(document.getElementById("pc"));
  });
});

describe("analytics and neighbours", () => {
  it("inline_address_focus once per root", () => {
    const { input } = page();
    initInlineAddress(document, win);
    input.dispatchEvent(new FocusEvent("focus"));
    input.dispatchEvent(new FocusEvent("focus"));
    expect(win.dataLayer.filter((d) => d.event === "inline_address_focus")).toEqual([
      { event: "inline_address_focus", form_location: "home-steps" },
    ]);
  });

  it("its listeners ignore the header bar's and hero's fields and buttons", async () => {
    page();
    initInlineAddress(document, win);
    document.getElementById("hdr").value = "x";
    document.getElementById("hero").value = "y";
    enter(document.getElementById("hdr"));
    const hdrClick = new MouseEvent("click", { bubbles: true, cancelable: true });
    document.querySelector("[data-hdr-addr-submit]").dispatchEvent(hdrClick);
    document.querySelector('[data-action="get-estimate"]').click();
    await wait(ENTER_DELAY_MS + 20);
    expect(hdrClick.defaultPrevented).toBe(false);
    expect(win.staymoValidateAddress).not.toHaveBeenCalled();
    expect(win.location.assign).not.toHaveBeenCalled();
    expect(win.dataLayer).toEqual([]);
  });
});
