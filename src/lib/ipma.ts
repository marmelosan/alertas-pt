const URL_AVISOS = "https://api.ipma.pt/open-data/forecast/warnings/warnings_www.json";

/**
 * Confirmado contra a resposta real da API em 2026-12-25 — não adivinhado.
 * Os 18 distritos de Portugal continental têm código próprio; os Açores e a
 * Madeira vêm subdivididos em mais códigos do que isto cobre (ex.: AOC, AOR,
 * ACE para Açores; MRM, MCN, MCS, MPS para Madeira) — como a subdivisão exata
 * de cada arquipélago não está confirmada com a mesma certeza, agrupa-se por
 * arquipélago em vez de arriscar um nome de sub-zona errado.
 */
const NOME_DISTRITO: Record<string, string> = {
  AVR: "Aveiro",
  BJA: "Beja",
  BRG: "Braga",
  BGC: "Bragança",
  CBR: "Coimbra",
  CBO: "Castelo Branco",
  EVR: "Évora",
  FAR: "Faro",
  GDA: "Guarda",
  LRA: "Leiria",
  LSB: "Lisboa",
  PTG: "Portalegre",
  PTO: "Porto",
  STM: "Santarém",
  STB: "Setúbal",
  VCT: "Viana do Castelo",
  VRL: "Vila Real",
  VIS: "Viseu",
};

const CODIGOS_ACORES = new Set(["AOC", "AOR", "ACE"]);
const CODIGOS_MADEIRA = new Set(["MRM", "MCN", "MCS", "MPS"]);

function nomeArea(idAreaAviso: string): string {
  if (NOME_DISTRITO[idAreaAviso]) return NOME_DISTRITO[idAreaAviso];
  if (CODIGOS_ACORES.has(idAreaAviso)) return "Açores";
  if (CODIGOS_MADEIRA.has(idAreaAviso)) return "Madeira";
  return idAreaAviso;
}

interface AvisoBruto {
  text: string;
  awarenessTypeName: string;
  idAreaAviso: string;
  startTime: string;
  endTime: string;
  awarenessLevelID: string;
}

export interface AvisoGrave {
  distrito: string;
  tipo: string;
  nivel: "orange" | "red";
  texto: string;
}

/**
 * Desvio (em minutos, a somar a UTC) da hora de Lisboa num instante dado —
 * mesma lógica duplicada intencionalmente que já existe em eredes-sync.ts,
 * tejo-ambiente.ts e na rota de inserção manual: é pequena, autocontida, e
 * não vale a pena arriscar mexer nesses ficheiros só para partilhar isto.
 */
function desvioHorarioLisboa(instanteAproximado: Date): number {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Lisbon",
    timeZoneName: "shortOffset",
  }).formatToParts(instanteAproximado);
  const nomeFuso = partes.find((p) => p.type === "timeZoneName")?.value ?? "GMT+0";
  const match = nomeFuso.match(/GMT([+-]\d+)/);
  return match ? Number(match[1]) * 60 : 0;
}

/** O IPMA devolve as horas sem fuso explícito (ex.: "2026-12-25T14:18:00") — assume-se hora de Lisboa. */
function paraInstante(valor: string): number {
  const aproximado = new Date(`${valor}Z`);
  const desvioMin = desvioHorarioLisboa(aproximado);
  return aproximado.getTime() - desvioMin * 60000;
}

/**
 * Avisos laranja/vermelho ATIVOS agora (dentro da janela [startTime,
 * endTime]) — o amarelo é "fica atento", demasiado comum para justificar
 * interromper a home com um banner; laranja/vermelho é "atenção a sério",
 * o mesmo patamar que o IPMA e a Proteção Civil tratam como acionável.
 * Falha em silêncio (array vazio) em qualquer erro — nunca pode derrubar a
 * home, mesmo que a API do IPMA esteja em baixo.
 */
export async function obterAvisosGraves(): Promise<AvisoGrave[]> {
  try {
    const res = await fetch(URL_AVISOS, { next: { revalidate: 300 } });
    if (!res.ok) return [];
    const avisos = (await res.json()) as AvisoBruto[];
    const agora = Date.now();

    return avisos
      .filter(
        (a): a is AvisoBruto & { awarenessLevelID: "orange" | "red" } =>
          (a.awarenessLevelID === "orange" || a.awarenessLevelID === "red") &&
          agora >= paraInstante(a.startTime) &&
          agora <= paraInstante(a.endTime)
      )
      .map((a) => ({
        distrito: nomeArea(a.idAreaAviso),
        tipo: a.awarenessTypeName,
        nivel: a.awarenessLevelID,
        texto: a.text,
      }));
  } catch (erro) {
    console.error("[ipma] não consegui obter avisos:", erro);
    return [];
  }
}
