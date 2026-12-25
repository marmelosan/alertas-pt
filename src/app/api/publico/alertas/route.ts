import { NextRequest, NextResponse } from "next/server";
import { getSupabaseServiceClient } from "@/lib/supabase-server";
import { dentroDoLimitePorIp } from "@/lib/limitador-ip";
import { paginarTudo } from "@/lib/paginar-supabase";
import { calcularEstado } from "@/lib/estado-alerta";
import type { Alerta } from "@/types/alerta";

export const revalidate = 300;

const LIMITE_POR_IP = 60;
const JANELA_MINUTOS = 10;

/**
 * Endpoint público de só-leitura — pensado para jornalistas, bots de
 * comunidades locais e outros devs consumirem os mesmos dados sem
 * precisarem de acesso à base de dados. Limitado por IP (não é ilimitado
 * de propósito, para não virar um substituto grátis de ir à BD diretamente),
 * mas sem autenticação nenhuma — é mesmo para ser aberto.
 *
 * Só devolve o que já é público de qualquer forma nas páginas normais do
 * site (concelho, código postal) — nada de novo exposto aqui.
 */
export async function GET(req: NextRequest) {
  try {
    const supabase = getSupabaseServiceClient();

    const dentroDoLimite = await dentroDoLimitePorIp(supabase, {
      req,
      tipo: "api_publica",
      limite: LIMITE_POR_IP,
      janelaMinutos: JANELA_MINUTOS,
    });
    if (!dentroDoLimite) {
      return NextResponse.json(
        { erro: "Demasiados pedidos vindos desta rede. Espera uns minutos." },
        { status: 429 }
      );
    }

    const concelhoFiltro = req.nextUrl.searchParams.get("concelho");

    const linhas = await paginarTudo<Alerta>((desde, ate) => {
      let query = supabase.from("alertas").select("*", { count: "exact" }).eq("status", "ativo");
      if (concelhoFiltro) query = query.eq("concelho", concelhoFiltro);
      return query.range(desde, ate);
    });

    const agora = new Date();
    const alertas = linhas
      .map((a) => ({ ...a, estado: calcularEstado(a, agora) }))
      .filter((a) => a.estado === "ativo" || a.estado === "programado" || a.estado === "por_confirmar")
      .map((a) => ({
        id: a.id,
        tipo_servico: a.tipo_servico,
        origem: a.origem,
        estado: a.estado,
        concelho: a.concelho,
        freguesia: a.freguesia,
        codigo_postal: a.codigo_postal,
        latitude: a.latitude,
        longitude: a.longitude,
        descricao: a.descricao,
        data_inicio: a.data_inicio,
        data_fim: a.data_fim,
        criado_em: a.criado_em,
      }));

    return NextResponse.json(
      { atualizado_em: new Date().toISOString(), total: alertas.length, alertas },
      { headers: { "Cache-Control": "public, max-age=60, stale-while-revalidate=300" } }
    );
  } catch (erro) {
    console.error("[api/publico/alertas] erro:", erro);
    return NextResponse.json({ erro: "não consegui obter os alertas" }, { status: 500 });
  }
}
