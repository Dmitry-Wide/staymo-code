import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { applyOutputs, initValuation, bedsLabel } from "../src/valuation.js";

// Own file: initValuation adds window listeners, and the older tests never remove theirs.
beforeEach(() => {
  document.body.innerHTML = "";
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("estimate-first: bedsLabel and the address-ready trigger", () => {
  it("bedsLabel: Studio / 1 bedroom / N bedrooms / empty", () => {
    expect(bedsLabel("0")).toBe("Studio");
    expect(bedsLabel(1)).toBe("1 bedroom");
    expect(bedsLabel("4")).toBe("4 bedrooms");
    expect(bedsLabel("")).toBe("");
    expect(bedsLabel("x")).toBe("");
  });

  it("applyOutputs writes the beds label", () => {
    document.body.innerHTML = `<span data-output="beds-label"></span><span data-output="address"></span>`;
    applyOutputs(document, { response: { minimum: "1", maximum: "2" }, fullAddress: "A", postcode: "E14", beds: "2" });
    expect(document.querySelector('[data-output="beds-label"]').textContent).toBe("2 bedrooms");
  });

  it("staymo:address-ready runs the valuation and goes to the estimate step, not the result", async () => {
    document.body.innerHTML = `
      <input data-input-id="address-search" value="75 Marsh Wall">
      <input data-input-id="postal-code-result" value="E14 9WS">
      <input data-rooms-input value="1">
      <span data-output="estimate-range">Calculating…</span>
      <div start-result style="display:none"></div>`;
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ minimum: "2600", maximum: "4300", estimate: "£2,600 - £4,300" }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const estGoTo = vi.fn();
    vi.stubGlobal("estGoTo", estGoTo);
    const destroy = initValuation();
    window.dispatchEvent(new CustomEvent("staymo:address-ready"));
    await vi.waitFor(() => expect(estGoTo).toHaveBeenCalledWith("estimate"));
    expect(estGoTo).not.toHaveBeenCalledWith("result");
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(document.querySelector('[data-output="estimate-range"]').textContent).toBe("£2,600 - £4,300");
    destroy();
    window.dispatchEvent(new CustomEvent("staymo:address-ready"));
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("a newer estimate replaces the older one's waiting chart draw", async () => {
    document.body.innerHTML = `
      <input data-input-id="address-search" value="75 Marsh Wall">
      <input data-input-id="postal-code-result" value="E14 9WS">
      <input data-rooms-input value="1">
      <span data-output="estimate-range">Calculating…</span>
      <div start-result style="display:none"></div>`;
    const bodies = [
      { minimum: "1000", maximum: "2000" },
      { minimum: "2600", maximum: "4300" },
    ];
    const fetchMock = vi.fn().mockImplementation(async () => ({ ok: true, json: async () => bodies.shift() }));
    vi.stubGlobal("fetch", fetchMock);
    const estGoTo = vi.fn();
    vi.stubGlobal("estGoTo", estGoTo);
    const initChart = vi.fn();
    vi.stubGlobal("initChart", initChart);
    const destroy = initValuation();
    window.dispatchEvent(new CustomEvent("staymo:address-ready"));
    await vi.waitFor(() => expect(estGoTo).toHaveBeenCalledTimes(1));
    window.dispatchEvent(new CustomEvent("staymo:address-ready"));
    await vi.waitFor(() => expect(estGoTo).toHaveBeenCalledTimes(2));
    document.querySelector("[start-result]").style.display = "block";
    await vi.waitFor(() => expect(initChart).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(initChart).toHaveBeenCalledTimes(1);
    expect(initChart.mock.calls[0].slice(0, 2)).toEqual(["2600", "4300"]);
    destroy();
  });

  it("staymo:address-ready with a failed valuation shows noresults", async () => {
    document.body.innerHTML = `
      <input data-input-id="address-search" value="Nowhere">
      <input data-input-id="postal-code-result" value="ZZ1">
      <input data-rooms-input value="1">`;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ minimum: "0" }) }));
    const estGoTo = vi.fn();
    vi.stubGlobal("estGoTo", estGoTo);
    const destroy = initValuation();
    window.dispatchEvent(new CustomEvent("staymo:address-ready"));
    await vi.waitFor(() => expect(estGoTo).toHaveBeenCalledWith("noresults"));
    destroy();
  });
});
