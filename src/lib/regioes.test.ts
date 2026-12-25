import { describe, expect, it } from "vitest";
import { concelhoParaRegiao, regiaoParaCoordenada } from "@/lib/regioes";

describe("concelhoParaRegiao", () => {
  it("reconhece concelhos do continente", () => {
    expect(concelhoParaRegiao("Lisboa")).toBe("continente");
    expect(concelhoParaRegiao("Porto")).toBe("continente");
    expect(concelhoParaRegiao("Vila Nova de Gaia")).toBe("continente");
  });

  it("reconhece concelhos dos Açores", () => {
    expect(concelhoParaRegiao("Ponta delgada")).toBe("acores");
    expect(concelhoParaRegiao("Horta")).toBe("acores");
    expect(concelhoParaRegiao("Angra do Heroísmo")).toBe("acores");
    expect(concelhoParaRegiao("Corvo")).toBe("acores");
  });

  it("reconhece concelhos da Madeira", () => {
    expect(concelhoParaRegiao("Funchal")).toBe("madeira");
    expect(concelhoParaRegiao("Câmara de Lobos")).toBe("madeira");
    expect(concelhoParaRegiao("Porto Santo")).toBe("madeira");
  });

  it("ignora acentuação e capitalização", () => {
    expect(concelhoParaRegiao("FUNCHAL")).toBe("madeira");
    expect(concelhoParaRegiao("ponta delgada")).toBe("acores");
    expect(concelhoParaRegiao("camara de lobos")).toBe("madeira");
  });
});

describe("regiaoParaCoordenada", () => {
  it("identifica uma coordenada no continente", () => {
    expect(regiaoParaCoordenada(38.72, -9.14)).toBe("continente"); // Lisboa
  });

  it("identifica uma coordenada nos Açores", () => {
    expect(regiaoParaCoordenada(37.74, -25.68)).toBe("acores"); // Ponta Delgada
  });

  it("identifica uma coordenada na Madeira", () => {
    expect(regiaoParaCoordenada(32.65, -16.9)).toBe("madeira"); // Funchal
  });

  it("devolve continente por omissão para coordenadas fora de qualquer arquipélago", () => {
    expect(regiaoParaCoordenada(40.41, -3.7)).toBe("continente"); // Madrid — fora de Portugal, mas sem caixa própria
  });
});
