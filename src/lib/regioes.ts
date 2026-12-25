import { paraSlug } from "@/lib/slug";

export type Regiao = "continente" | "acores" | "madeira";

/**
 * Lista fixa em vez de derivada do geojson em runtime — os dois mapas que
 * precisam disto (MapaAlertas, cliente puro, e MapaConcelhos, que só busca
 * o geojson depois de montar) ganham a resposta já no primeiro render, sem
 * depender de um fetch ter terminado. Os 30 nomes vêm diretamente de
 * public/data/concelhos.geojson (dis_name "Açores"/"Madeira") — qualquer
 * concelho fora desta lista é tratado como "continente".
 */
const CONCELHOS_ACORES = [
  "Angra do Heroísmo",
  "Calheta de São Jorge",
  "Corvo",
  "Horta",
  "Lagoa",
  "Lajes das Flores",
  "Lajes do Pico",
  "Madalena",
  "Nordeste",
  "Ponta delgada",
  "Povoação",
  "Praia da Vitória",
  "Ribeira Grande",
  "Santa Cruz da Graciosa",
  "Santa Cruz das Flores",
  "São Roque do Pico",
  "Velas",
  "Vila Franca do Campo",
  "Vila do Porto",
];

const CONCELHOS_MADEIRA = [
  "Calheta",
  "Câmara de Lobos",
  "Funchal",
  "Machico",
  "Ponta do Sol",
  "Porto Moniz",
  "Porto Santo",
  "Ribeira Brava",
  "Santa Cruz",
  "Santana",
  "São Vicente",
];

const SLUGS_ACORES = new Set(CONCELHOS_ACORES.map(paraSlug));
const SLUGS_MADEIRA = new Set(CONCELHOS_MADEIRA.map(paraSlug));

export function concelhoParaRegiao(concelho: string): Regiao {
  const slug = paraSlug(concelho);
  if (SLUGS_ACORES.has(slug)) return "acores";
  if (SLUGS_MADEIRA.has(slug)) return "madeira";
  return "continente";
}

interface ConfigRegiao {
  id: Regiao;
  nome: string;
  /** Caixa usada no fitBounds inicial — enquadra a região toda com alguma folga. */
  bounds: [[number, number], [number, number]];
  /** Até onde se pode arrastar/afastar o mapa — mais generoso que `bounds`. */
  maxBounds: [[number, number], [number, number]];
}

/**
 * Só a geometria (objetiva, igual em qualquer sítio) — minZoom/maxZoom
 * ficam de fora de propósito: dependem da forma/proporção do contentor de
 * cada mapa (MapaAlertas é largo e flexível, MapaConcelhos é uma caixa
 * estreita e alta), por isso cada componente afina os seus próprios,
 * olhando para esta `bounds` como referência — nunca um valor só aqui.
 *
 * Os Açores espalham-se por ~6,6° de longitude (Corvo a Santa Maria) para
 * só ~2,9° de latitude — muito mais largo que alto, ao contrário do
 * continente. Madeira é um grupo compacto, mais parecido em proporção ao
 * continente.
 */
export const REGIOES: Record<Regiao, ConfigRegiao> = {
  continente: {
    id: "continente",
    nome: "Continente",
    bounds: [
      [36.85, -9.6],
      [42.2, -6.1],
    ],
    maxBounds: [
      [35.5, -12],
      [43.5, -5],
    ],
  },
  acores: {
    id: "acores",
    nome: "Açores",
    bounds: [
      [36.85, -31.35],
      [39.8, -24.7],
    ],
    maxBounds: [
      [35.5, -33],
      [41, -23],
    ],
  },
  madeira: {
    id: "madeira",
    nome: "Madeira",
    bounds: [
      [32.55, -17.35],
      [33.15, -16.2],
    ],
    maxBounds: [
      [31.8, -18.2],
      [34, -15.3],
    ],
  },
};

export const LISTA_REGIOES: ConfigRegiao[] = [REGIOES.continente, REGIOES.acores, REGIOES.madeira];

/**
 * A partir de uma coordenada (geolocalização do telemóvel, ou resultado de
 * pesquisa) diz em que região ela cai — usado para trocar sozinho a vista
 * do mapa quando "Falta aqui agora" ou a pesquisa devolvem um ponto fora
 * da região atualmente selecionada. Sem isto, pedir a localização a partir
 * dos Açores com o mapa no Continente tentava centrar fora do maxBounds
 * ativo e não acontecia nada visível.
 */
export function regiaoParaCoordenada(lat: number, lng: number): Regiao {
  for (const regiao of [REGIOES.acores, REGIOES.madeira]) {
    const [[latMin, lngMin], [latMax, lngMax]] = regiao.maxBounds;
    if (lat >= latMin && lat <= latMax && lng >= lngMin && lng <= lngMax) return regiao.id;
  }
  return "continente";
}
