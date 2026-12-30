import { describe, expect, it } from "vitest";
import { initialQty, qtyValue, qtyWarning } from "../qty";

describe("cantidad en kg o g", () => {
  it("muestra en kg o L lo que es de 1 kg / 1 L o más", () => {
    expect(initialQty("g", 2500)).toEqual({ text: "2,5", big: true });
    expect(initialQty("ml", 250)).toEqual({ text: "250", big: false });
    expect(initialQty("unidad", 30)).toEqual({ text: "30", big: false });
  });
  it("convierte a la unidad base al guardar", () => {
    expect(qtyValue("g", { text: "1,5", big: true })).toBe(1500);
    expect(qtyValue("ml", { text: "6", big: true })).toBe(6000);
    expect(qtyValue("g", { text: "250", big: false })).toBe(250);
    expect(qtyValue("unidad", { text: "12", big: true })).toBe(12);
  });
  it("avisa si la cantidad parece estar en la unidad equivocada", () => {
    expect(qtyWarning("ml", 1, 23200)).toMatch(/1 L/);
    expect(qtyWarning("g", 1000, 3000)).toBeNull();
    expect(qtyWarning("g", 5, 2000)).toBeNull(); // 5 g de algo barato (levadura) es posible
  });
});
