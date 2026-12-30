import { createHash } from "crypto";
import { obterTodosOsRegistos, type RegistoOpendatasoft } from "@/lib/opendatasoft";
import { geocodificarCodigoPostal } from "@/lib/geo";
import { getSupabaseServiceClient } from "@/lib/supabase-server";
import { concelhoPorCoordenadas, ehConcelhoValido } from "@/lib/concelhos-validos";

type SupabaseServiceClient = ReturnType<typeof getSupabaseServiceClient>;
type CacheGeocodificacao = Map<string, { lat: number; lon: number; concelho: string; freguesia: string | null }>;
/** Código postal → quando foi a última tentativa que falhou (ver JANELA_RETENTATIVA_FALHA_DIAS). */
type FalhasGeocodificacao = Map<string, string>;

/**
 * Sem isto, uma falha de geocodificação nunca ficava registada em lado
 * nenhum — a corrida seguinte tentava exatamente o mesmo código postal
 * outra vez, gastando nele o orçamento todo (ORCAMENTO_GEOCODIFICACAO_NOVA)
 * e nunca sobrando nada para os códigos novos a seguir na lista. Visto em
 * produção: o mesmo grupo de ~80 registos por geocodificar, 3 dias
 * seguidos, sem nunca diminuir. 7 dias dá tempo de sobra para a causa ser
 * só transitória (LocationIQ em baixo, rate limit) sem bloquear para
 * sempre um código genuinamente não encontrado.
 */
const JANELA_RETENTATIVA_FALHA_DIAS = 7;

/**
 * Mapeamento confirmado em 2026-10-29 contra a API real do dataset
 * `network-scheduling-work` (cortes programados): zipcode, municipality,
 * parish, startdatetime, enddatetime. Sem geo_point_2d — geocodificamos
 * sempre pelo código postal.
 *
 * O catálogo aberto da E-Redes (70 datasets, listados em 2026-10-29) não
 * tem nenhum dataset de avarias em tempo real — `outages-per-geography`
 * não existe e não há equivalente. A E-Redes só publica aqui os cortes
 * programados; avarias ao vivo ficam só a cargo dos reportes da
 * comunidade. `sincronizarEredes` sincroniza por isso só este dataset.
 */
const CAMPOS_CANDIDATOS = {
  id: ["id", "record_id", "objectid", "identificador"],
  codigoPostal: ["zipcode", "codigo_postal", "cp", "cp7", "postal_code", "postalcode"],
  dataInicio: ["startdatetime", "data_inicio", "data_hora_inicio", "start_date", "dtinicio"],
  dataFim: ["enddatetime", "data_fim", "data_hora_fim", "end_date", "dtfim"],
  concelho: ["municipality", "concelho", "municipio", "county"],
  freguesia: ["parish", "freguesia"],
} as const;

function obterCampo(registo: RegistoOpendatasoft, candidatos: readonly string[]): unknown {
  for (const chave of candidatos) {
    if (registo[chave] !== undefined && registo[chave] !== null && registo[chave] !== "") {
      return registo[chave];
    }
  }
  return undefined;
}

/** Campo padrão da Opendatasoft para datasets com localização — quando existe, poupa uma chamada ao Nominatim. */
function extrairGeoPoint(registo: RegistoOpendatasoft): { lat: number; lon: number } | null {
  const geo = registo["geo_point_2d"] as { lat?: number; lon?: number } | undefined;
  if (geo && typeof geo.lat === "number" && typeof geo.lon === "number") {
    return { lat: geo.lat, lon: geo.lon };
  }
  return null;
}

/**
 * A identidade de um registo tem de se basear só nos campos que descrevem
 * O EVENTO em si (onde + quando), nunca em campos como "updatedatetime"/
 * "data" que a E-Redes atualiza todos os dias mesmo para o mesmo corte —
 * usar o registo inteiro como base faria o upsert falhar (cada sync criava
 * uma linha nova em vez de atualizar a existente).
 */
function gerarExternalId(datasetId: string, registo: RegistoOpendatasoft): string {
  const idBruto = obterCampo(registo, CAMPOS_CANDIDATOS.id);
  if (idBruto !== undefined) {
    return createHash("sha1").update(`${datasetId}:${idBruto}`).digest("hex");
  }

  const codigoPostal = obterCampo(registo, CAMPOS_CANDIDATOS.codigoPostal);
  const dataInicio = obterCampo(registo, CAMPOS_CANDIDATOS.dataInicio);
  const dataFim = obterCampo(registo, CAMPOS_CANDIDATOS.dataFim);
  if (codigoPostal !== undefined && dataInicio !== undefined) {
    const base = `${codigoPostal}|${dataInicio}|${dataFim ?? ""}`;
    return createHash("sha1").update(`${datasetId}:${base}`).digest("hex");
  }

  return createHash("sha1").update(`${datasetId}:${JSON.stringify(registo)}`).digest("hex");
}

interface AlertaOficialPreparado {
  external_id: string;
  tipo_servico: "luz";
  concelho: string;
  freguesia: string | null;
  latitude: number;
  longitude: number;
  descricao: string | null;
  origem: "oficial";
  data_inicio: string | null;
  data_fim: string | null;
  status: "ativo";
  /** Identificador mais granular que já temos quando a E-Redes o fornece — ver migração 0011. */
  codigo_postal: string | null;
}

/**
 * Desvio (em minutos, a somar a UTC) da hora de Lisboa num instante dado —
 * usa o Intl/ICU do próprio runtime em vez de datas fixas de mudança de
 * hora, por isso não precisa de atualização manual todos os anos.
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

/**
 * Os timestamps da E-Redes vêm sem fuso horário explícito (ex.:
 * "2026-10-30T07:00:00") — assumimos hora de Lisboa. Lê-se primeiro como se
 * já fosse UTC só para descobrir, pelo calendário de DST do Europe/Lisbon,
 * se nesse instante aproximado estamos em WET (UTC+0) ou WEST (UTC+1); o
 * erro que isto introduz nunca muda o resultado exceto na própria hora da
 * transição (2x por ano), porque o desvio só pode diferir em 1h de um
 * lado ou do outro dessa fronteira.
 */
function paraTimestamptz(valor: unknown): string | null {
  if (typeof valor !== "string" || !valor) return null;

  const semFuso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(valor);
  if (!semFuso) {
    const data = new Date(valor);
    return Number.isNaN(data.getTime()) ? null : data.toISOString();
  }

  const aproximado = new Date(`${valor}Z`);
  if (Number.isNaN(aproximado.getTime())) return null;
  const desvioMin = desvioHorarioLisboa(aproximado);
  return new Date(aproximado.getTime() - desvioMin * 60000).toISOString();
}

interface OrcamentoGeocodificacao {
  /** Quantos códigos postais NOVOS (sem cache) esta corrida ainda pode geocodificar. */
  restante: number;
}

async function prepararAlerta(
  datasetId: string,
  registo: RegistoOpendatasoft,
  cacheGeocodificacao: CacheGeocodificacao,
  falhasGeocodificacao: FalhasGeocodificacao,
  supabase: SupabaseServiceClient,
  orcamentoGeocodificacao: OrcamentoGeocodificacao
): Promise<AlertaOficialPreparado | null> {
  const codigoPostal = obterCampo(registo, CAMPOS_CANDIDATOS.codigoPostal);
  const geoPoint = extrairGeoPoint(registo);
  const concelhoBruto = obterCampo(registo, CAMPOS_CANDIDATOS.concelho);
  const freguesiaBruta = obterCampo(registo, CAMPOS_CANDIDATOS.freguesia);

  let lat: number, lon: number, concelho: string, freguesia: string | null;

  if (geoPoint && concelhoBruto) {
    lat = geoPoint.lat;
    lon = geoPoint.lon;
    // O campo "municipality" da E-Redes às vezes vem com uma freguesia/
    // localidade em vez do concelho oficial (ex.: "Ericeira" em vez de
    // "Mafra") — como já temos as coordenadas, corrigimos sem nenhuma
    // chamada de rede extra. Se nem assim resolver (ponto fora dos 308
    // concelhos cobertos), mantém o valor bruto em vez de descartar um
    // corte real só por isto.
    const concelhoBrutoTexto = String(concelhoBruto);
    concelho = ehConcelhoValido(concelhoBrutoTexto)
      ? concelhoBrutoTexto
      : (concelhoPorCoordenadas(geoPoint.lat, geoPoint.lon) ?? concelhoBrutoTexto);
    freguesia = freguesiaBruta ? String(freguesiaBruta) : null;
  } else if (typeof codigoPostal === "string") {
    const cacheHit = cacheGeocodificacao.get(codigoPostal);
    const falhaAnterior = falhasGeocodificacao.get(codigoPostal);
    const diasDesdeFalha = falhaAnterior ? (Date.now() - new Date(falhaAnterior).getTime()) / 86_400_000 : Infinity;

    if (cacheHit) {
      ({ lat, lon, concelho, freguesia } = cacheHit);
    } else if (diasDesdeFalha < JANELA_RETENTATIVA_FALHA_DIAS) {
      // Já sabemos que este código postal falhou há pouco tempo — não
      // vale a pena gastar orçamento nem fazer outro pedido à LocationIQ
      // só para chegar à mesma conclusão. Sem isto, era exatamente este
      // código (e outros iguais) que esgotavam o orçamento da corrida
      // sempre primeiro, run after run, sem nunca sobrar nada para os
      // códigos novos a seguir na lista.
      return null;
    } else {
      // Este dataset nunca vem com geo_point_2d — passa SEMPRE por aqui
      // para um código postal nunca visto (ou cuja última falha já passou
      // da janela de repetição). Sem orçamento, um dia com muitos códigos
      // novos de uma vez esgota sozinho o limite de 60s da Vercel só em
      // sleeps (FUNCTION_INVOCATION_TIMEOUT real, visto em produção em
      // 2026-11). Esgotado o orçamento desta corrida, ignora o resto (fica
      // "programado"/"ativo" com os dados antigos, ou some do feed e a
      // corrida seguinte, ≤6h depois, apanha-o) em vez de arriscar a
      // função inteira morrer sem gravar nada.
      if (orcamentoGeocodificacao.restante <= 0) {
        console.warn(
          `[eredes-sync] orçamento de geocodificação desta corrida esgotado, a adiar código postal "${codigoPostal}" para a próxima`
        );
        return null;
      }
      orcamentoGeocodificacao.restante--;
      // Respeita o limite de pedidos/segundo do plano grátis da LocationIQ
      // — confirmado na documentação oficial: 2 pedidos/segundo (mínimo
      // 500ms entre pedidos); 550ms dá uma margem pequena sobre esse
      // mínimo. Era 1100ms (mais do dobro do necessário) até esta
      // correção — a partir da primeira vez que um código postal é
      // geocodificado, fica guardado para sempre na tabela
      // geocodificacao_cp, por isso esta espera deixa de somar em quase
      // todas as sincronizações seguintes.
      await new Promise((r) => setTimeout(r, 550));
      const loc = await geocodificarCodigoPostal(codigoPostal);
      if (!loc) {
        console.warn(`[eredes-sync] não consegui geocodificar o código postal "${codigoPostal}"`, registo);
        // Regista a falha — na tabela (para as próximas corridas) e já em
        // memória (para o resto desta corrida, caso outro registo mais à
        // frente na lista partilhe o mesmo código postal).
        const agora = new Date().toISOString();
        falhasGeocodificacao.set(codigoPostal, agora);
        const { error: erroFalha } = await supabase.from("geocodificacao_cp").upsert({
          codigo_postal: codigoPostal,
          latitude: null,
          longitude: null,
          concelho: null,
          freguesia: null,
          falhou_em: agora,
        });
        if (erroFalha) {
          console.warn(`[eredes-sync] não consegui registar a falha do código postal "${codigoPostal}"`, erroFalha);
        }
        return null;
      }
      lat = loc.latitude;
      lon = loc.longitude;
      concelho = loc.concelho;
      freguesia = loc.freguesia;
      cacheGeocodificacao.set(codigoPostal, { lat, lon, concelho, freguesia });

      // Grava já, em vez de só no fim — se a função for interrompida por
      // timeout a meio de uma sincronização grande, o que já foi
      // geocodificado fica guardado e não se perde nem se repete na
      // próxima corrida.
      const { error: erroCache } = await supabase.from("geocodificacao_cp").upsert({
        codigo_postal: codigoPostal,
        latitude: lat,
        longitude: lon,
        concelho,
        freguesia,
        falhou_em: null,
      });
      if (erroCache) {
        console.warn(`[eredes-sync] não consegui guardar a cache do código postal "${codigoPostal}"`, erroCache);
      }
    }
  } else {
    console.warn(
      `[eredes-sync] registo sem código postal nem geo_point_2d reconhecível — schema por confirmar. Registo em bruto:`,
      registo
    );
    return null;
  }

  const dataInicio = paraTimestamptz(obterCampo(registo, CAMPOS_CANDIDATOS.dataInicio));
  const dataFim = paraTimestamptz(obterCampo(registo, CAMPOS_CANDIDATOS.dataFim));
  if (!dataInicio) {
    console.warn(`[eredes-sync] registo sem data de início reconhecível, a ignorar:`, registo);
    return null;
  }

  const descricaoPartes = [
    datasetId === "network-scheduling-work" ? "Corte programado" : "Avaria ativa",
    `desde ${dataInicio}`,
    dataFim ? `até ${dataFim}` : null,
  ].filter(Boolean);

  return {
    external_id: gerarExternalId(datasetId, registo),
    tipo_servico: "luz",
    concelho,
    freguesia,
    latitude: lat,
    longitude: lon,
    data_inicio: dataInicio,
    data_fim: dataFim,
    descricao: descricaoPartes.join(" ") || null,
    codigo_postal: typeof codigoPostal === "string" ? codigoPostal : null,
    origem: "oficial",
    // Explícito de propósito: sem isto, o upsert não mexia em `status` num
    // conflito, por isso uma linha que tivesse ficado "resolvido" por
    // engano (ex.: o corte de 500 registos de antes) nunca mais voltava a
    // "ativo", mesmo a E-Redes continuando a publicá-la. Reafirmar aqui
    // torna a sincronização auto-corrigível.
    status: "ativo",
  };
}

interface AlertaExistenteResumo {
  id: string;
  external_id: string;
  data_inicio: string | null;
  data_fim: string | null;
}

/**
 * Bloco 14, Passo 3 — antes de um upsert, compara data_inicio/data_fim com o
 * que já estava gravado e regista em `alertas_historico` o que mudou (ex.: a
 * E-Redes adiou um corte 1h). Só compara pelo valor do instante (não a
 * string), para não gerar "correções" falsas só por diferenças de formato
 * entre o que a BD devolve e o que acabámos de calcular com toISOString().
 * Ignora registos novos (sem linha existente) e campos que só passaram de
 * nulo para preenchido — isso é informação a chegar, não uma correção.
 */
async function registarAlteracoes(supabase: SupabaseServiceClient, lote: AlertaOficialPreparado[]): Promise<void> {
  const { data: existentes, error } = await supabase
    .from("alertas")
    .select("id, external_id, data_inicio, data_fim")
    .in("external_id", lote.map((a) => a.external_id));
  if (error) {
    console.warn("[eredes-sync] não consegui verificar alterações de horário antes do upsert", error);
    return;
  }

  const porExternalId = new Map((existentes as AlertaExistenteResumo[] | null ?? []).map((e) => [e.external_id, e]));
  const entradas: { alerta_id: string; campo: string; valor_anterior: string; valor_novo: string }[] = [];

  for (const alerta of lote) {
    const existente = porExternalId.get(alerta.external_id);
    if (!existente) continue;
    for (const campo of ["data_inicio", "data_fim"] as const) {
      const anterior = existente[campo];
      const novo = alerta[campo];
      if (!anterior || !novo) continue;
      if (new Date(anterior).getTime() !== new Date(novo).getTime()) {
        entradas.push({ alerta_id: existente.id, campo, valor_anterior: anterior, valor_novo: novo });
      }
    }
  }

  if (entradas.length === 0) return;
  const { error: erroHistorico } = await supabase.from("alertas_historico").insert(entradas);
  if (erroHistorico) {
    console.warn("[eredes-sync] não consegui gravar histórico de alterações", erroHistorico);
  }
}

export interface ResultadoSincronizacao {
  processados: number;
  inseridosOuAtualizados: number;
  ignoradosPorFaltaDeSchema: number;
  resolvidosPorAusencia: number;
}

/**
 * Sincroniza os cortes programados da E-Redes com a tabela `alertas`.
 * Idempotente: usa `external_id` para upsert. Alertas de origem "oficial"
 * que já não aparecem nesta sincronização (ou seja, a E-Redes deixou de os
 * reportar) são marcados como resolvidos — é a fonte oficial a dizer o
 * estado atual, não um temporizador.
 */
export async function sincronizarEredes(): Promise<ResultadoSincronizacao> {
  const supabase = getSupabaseServiceClient();
  const cacheGeocodificacao: CacheGeocodificacao = new Map();
  const falhasGeocodificacao: FalhasGeocodificacao = new Map();

  // Pré-carrega tudo o que já foi geocodificado (ou já se sabe que falha)
  // em sincronizações anteriores — é isto que evita voltar a pedir à
  // LocationIQ um código postal que já conhecemos, em vez de recomeçar do
  // zero sempre.
  const { data: cacheGuardada, error: erroCacheGuardada } = await supabase
    .from("geocodificacao_cp")
    .select("codigo_postal, latitude, longitude, concelho, freguesia, falhou_em");
  if (erroCacheGuardada) {
    console.warn("[eredes-sync] não consegui carregar a cache de geocodificação guardada", erroCacheGuardada);
  }
  for (const linha of cacheGuardada ?? []) {
    if (linha.latitude === null || linha.longitude === null) {
      if (linha.falhou_em) falhasGeocodificacao.set(linha.codigo_postal, linha.falhou_em);
      continue;
    }
    cacheGeocodificacao.set(linha.codigo_postal, {
      lat: linha.latitude,
      lon: linha.longitude,
      concelho: linha.concelho,
      freguesia: linha.freguesia,
    });
  }

  const TAMANHO_LOTE = 50;
  // 25 ainda estourava os 60s da função (visto em produção, 2026-11-16: o
  // passo demorou 1m0s, mesmo backlog grande de dias de sincronização
  // parada) — 25*1.1s ≈ 27.5s de sleeps não deixava margem suficiente para
  // o resto (obterTodosOsRegistos, leitura/escrita em lotes, histórico).
  // Apertado para 15 (≈16.5s de sleeps) para sobrar mais folga.
  const ORCAMENTO_GEOCODIFICACAO_NOVA = 15;

  const datasets = ["network-scheduling-work"];
  const idsAtuaisTodos = new Set<string>();
  const orcamentoGeocodificacao: OrcamentoGeocodificacao = { restante: ORCAMENTO_GEOCODIFICACAO_NOVA };
  let lote: AlertaOficialPreparado[] = [];
  let processados = 0;
  let ignorados = 0;
  let inseridosOuAtualizados = 0;

  async function gravarLote() {
    if (lote.length === 0) return;
    await registarAlteracoes(supabase, lote);
    const { error, count } = await supabase
      .from("alertas")
      .upsert(lote, { onConflict: "external_id", count: "exact" });
    if (error) {
      console.warn(`[eredes-sync] não consegui gravar um lote de ${lote.length} alertas`, error);
    } else {
      inseridosOuAtualizados += count ?? lote.length;
    }
    lote = [];
  }

  for (const datasetId of datasets) {
    // Sem limiteTotal de propósito: mais abaixo marcamos como "resolvido"
    // tudo o que não aparecer nesta resposta, por isso tem de ser o
    // dataset inteiro — um corte real só porque não coube num corte
    // artificial de registos (já aconteceu: ver commit da correção).
    const registos = await obterTodosOsRegistos(datasetId);
    processados += registos.length;

    for (const registo of registos) {
      // Calculado para TODOS os registos, mesmo os adiados por falta de
      // orçamento de geocodificação — é barato (sem geocodificação nenhuma)
      // e é o que o resolve-por-ausência mais abaixo usa, para nunca marcar
      // "resolvido" um corte que a E-Redes continua a reportar só porque
      // esta corrida não teve orçamento para o geocodificar ainda.
      idsAtuaisTodos.add(gerarExternalId(datasetId, registo));

      const alerta = await prepararAlerta(
        datasetId,
        registo,
        cacheGeocodificacao,
        falhasGeocodificacao,
        supabase,
        orcamentoGeocodificacao
      );
      if (!alerta) {
        ignorados++;
        continue;
      }
      // A Opendatasoft pagina este dataset por offset sem nenhuma ordenação
      // explícita — como é um dataset ao vivo, um registo pode mudar de
      // página a meio da paginação (obterTodosOsRegistos) e acabar
      // duplicado na lista final, com o mesmo external_id duas vezes. Um
      // único comando de upsert com duas linhas para a mesma chave dá
      // sempre erro no Postgres ("ON CONFLICT DO UPDATE command cannot
      // affect row a second time") e perde o lote inteiro — substituir em
      // vez de empilhar evita isso, independentemente da causa exata.
      const duplicadoNoLote = lote.findIndex((a) => a.external_id === alerta.external_id);
      if (duplicadoNoLote === -1) {
        lote.push(alerta);
      } else {
        lote[duplicadoNoLote] = alerta;
      }

      // Grava em lotes de TAMANHO_LOTE, em vez de um a um (demasiadas
      // viagens de ida e volta à base de dados, mesmo sem nenhuma espera
      // de geocodificação pelo meio já chega aos 60s de limite da
      // Vercel com ~500 registos) nem só no fim do ciclo inteiro (perde-
      // se tudo se a função for cortada a meio). Um lote se perdido é
      // muito menos grave do que perder a sincronização toda.
      if (lote.length >= TAMANHO_LOTE) await gravarLote();
    }
  }
  await gravarLote();

  // Antes disto era um único UPDATE com "NOT IN (<todos os ids atuais>)" —
  // o PostgREST codifica os filtros sempre na query string, mesmo em
  // updates, e com o limite de 500 registos removido essa lista passou a
  // ser grande o suficiente para estourar o tamanho da URL (foi a causa
  // real da sincronização a falhar com "erro desconhecido" a seguir a essa
  // mudança). Em vez disso: lê só os ids oficiais já ativos na BD, calcula
  // em JS quais não vieram nesta sincronização, e resolve só esses — no
  // dia a dia é uma lista muito mais pequena do que o dataset inteiro.
  const idsAtuais = idsAtuaisTodos;
  const { data: ativosGuardados, error: erroAtivos } = await supabase
    .from("alertas")
    .select("external_id")
    .eq("origem", "oficial")
    .eq("status", "ativo")
    .not("external_id", "is", null);

  if (erroAtivos) {
    throw new Error(`[eredes-sync] não consegui ler os alertas oficiais ativos: ${erroAtivos.message}`);
  }

  const idsParaResolver = (ativosGuardados ?? [])
    .map((a) => a.external_id as string)
    .filter((id) => !idsAtuais.has(id));

  // Ainda em lotes, por segurança — mesmo a lista normalmente pequena,
  // nada garante que a E-Redes nunca remove centenas de uma vez.
  let resolvidosPorAusencia = 0;
  for (let i = 0; i < idsParaResolver.length; i += TAMANHO_LOTE) {
    const grupo = idsParaResolver.slice(i, i + TAMANHO_LOTE);
    const { data: resolvidos, error: erroResolver } = await supabase
      .from("alertas")
      .update({ status: "resolvido" })
      .eq("origem", "oficial")
      .eq("status", "ativo")
      .in("external_id", grupo)
      .select("id");

    if (erroResolver) {
      throw new Error(`[eredes-sync] não consegui resolver alertas ausentes: ${erroResolver.message}`);
    }
    resolvidosPorAusencia += resolvidos?.length ?? 0;
  }

  return {
    processados,
    inseridosOuAtualizados,
    ignoradosPorFaltaDeSchema: ignorados,
    resolvidosPorAusencia,
  };
}
