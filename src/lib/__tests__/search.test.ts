import { describe, expect, it } from "vitest";
import { duplicateGroups, matchScore, search, sameItem } from "../search";

const names = ["Huevos", "Mantequilla de maní", "Mantequilla", "Leche UHT", "Pechuga o contramuslo de pollo sin hueso", "Jabón Rey", "Limón", "Papa criolla", "Pasta larga", "Pasta corta", "Aguacate"];
const find = (q: string) => search(names, q, (x) => x);

describe("buscador", () => {
  it("ignora mayúsculas, tildes y plurales", () => {
    expect(find("HUEVO")[0]).toBe("Huevos");
    expect(find("jabon")[0]).toBe("Jabón Rey");
    expect(find("limones")[0]).toBe("Limón");
  });
  it("acepta palabras en otro orden y sin 'de'", () => {
    expect(find("mani mantequilla")[0]).toBe("Mantequilla de maní");
    expect(find("pollo pechuga")[0]).toBe("Pechuga o contramuslo de pollo sin hueso");
  });
  it("tolera errores pequeños de escritura", () => {
    expect(find("aguacte")[0]).toBe("Aguacate");
    expect(find("mantequila")[0]).toBe("Mantequilla");
    expect(find("leche uth")[0]).toBe("Leche UHT");
  });
  it("encuentra mientras se escribe", () => {
    expect(find("past")).toEqual(["Pasta larga", "Pasta corta"]);
  });
  it("no trae cosas que no se parecen", () => {
    expect(matchScore("arroz", "Aguacate")).toBe(0);
    expect(find("xyz")).toEqual([]);
  });
});

describe("repetidos", () => {
  it("reconoce el mismo artículo escrito distinto", () => {
    expect(sameItem("Huevos", "huevo")).toBe(true);
    expect(sameItem("Mantequilla de maní", "mantequilla mani")).toBe(true);
    expect(sameItem("Leche UHT", "Leche  uht ")).toBe(true);
    expect(sameItem("Aguacate", "Aguacte")).toBe(true);
  });
  it("no confunde artículos distintos", () => {
    expect(sameItem("Pasta larga", "Pasta corta")).toBe(false);
    expect(sameItem("Mantequilla", "Mantequilla de maní")).toBe(false);
    expect(sameItem("Papa", "Pera")).toBe(false);
  });
  it("agrupa los repetidos", () => {
    expect(duplicateGroups(["Huevos", "Arroz", "huevo", "Panela", "panelas"], (x) => x)).toEqual([["Huevos", "huevo"], ["Panela", "panelas"]]);
  });
});
