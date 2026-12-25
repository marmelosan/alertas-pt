import { NextRequest, NextResponse } from "next/server";
import { getSupabaseServiceClient } from "@/lib/supabase-server";
import { calcularEstado } from "@/lib/estado-alerta";
import { enviarEmail } from "@/lib/email";
import { paraSlug } from "@/lib/slug";
import type { Alerta } from "@/types/alerta";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://foiabaixo.vercel.app";

interface SubscricaoConfirmada {
  id: string;
  email: string;
  concelho: string;
  token_cancelar: string;
  ultima_notificacao_em: string | null;
  confirmado_em: string;
}

function htmlDigest(concelho: string, alertas: Alerta[], urlCancelar: string): string {
  const itens = alertas
    .map((a) => {
      const servico = a.tipo_servico === "luz" ? "⚡ Falta de luz" : "💧 Falta de água";
      const local = a.freguesia ? `${a.freguesia}, ${concelho}` : concelho;
      return `<li>${servico} — ${local}${a.descricao ? ` (${a.descricao})` : ""}</li>`;
    })
    .join("");

  return `
    <p>Novidades em <strong>${concelho}</strong> desde o teu último alerta:</p>
    <ul>${itens}</ul>
    <p><a href="${SITE_URL}/cortes/${paraSlug(concelho)}">Ver tudo em ${concelho} →</a></p>
    <hr>
    <p style="font-size:12px;color:#78716c;">
      Recebeste isto porque subscreveste alertas de ${concelho} no Foi Abaixo.
      <a href="${urlCancelar}">Cancelar subscrição</a>.
    </p>
  `;
}

/**
 * Job periódico (não acoplado a nenhum dos três caminhos que criam
 * alertas — sync da E-Redes, sync da Tejo Ambiente, reportes da
 * comunidade) — em vez de meter lógica de notificação em três sítios
 * diferentes, lê o que mudou desde a última vez por subscrição. Agrupa por
 * concelho para não repetir a mesma consulta por cada subscritor.
 */
export async function GET(req: NextRequest) {
  const segredoEsperado = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!segredoEsperado || auth !== `Bearer ${segredoEsperado}`) {
    return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  }

  const supabase = getSupabaseServiceClient();

  const { data: subscricoes, error: erroSubs } = await supabase
    .from("subscricoes_email")
    .select("id, email, concelho, token_cancelar, ultima_notificacao_em, confirmado_em")
    .not("confirmado_em", "is", null);

  if (erroSubs) {
    console.error("[api/subscricoes/notificar] erro a ler subscrições:", erroSubs);
    return NextResponse.json({ erro: "não consegui ler subscrições" }, { status: 500 });
  }

  const porConcelho = new Map<string, SubscricaoConfirmada[]>();
  for (const s of (subscricoes ?? []) as SubscricaoConfirmada[]) {
    const lista = porConcelho.get(s.concelho) ?? [];
    lista.push(s);
    porConcelho.set(s.concelho, lista);
  }

  let emailsEnviados = 0;
  let falhas = 0;
  const agora = new Date();

  for (const [concelho, subs] of porConcelho) {
    const { data: alertasDoConcelho, error: erroAlertas } = await supabase
      .from("alertas")
      .select("*")
      .eq("concelho", concelho)
      .eq("status", "ativo");

    if (erroAlertas) {
      console.error(`[api/subscricoes/notificar] erro a ler alertas de "${concelho}":`, erroAlertas);
      continue;
    }

    const alertasRelevantes = ((alertasDoConcelho ?? []) as Alerta[]).filter((a) => {
      const estado = calcularEstado(a, agora);
      return estado === "ativo" || estado === "programado";
    });
    if (alertasRelevantes.length === 0) continue;

    for (const sub of subs) {
      const desde = new Date(sub.ultima_notificacao_em ?? sub.confirmado_em);
      const novos = alertasRelevantes.filter((a) => new Date(a.criado_em) > desde);
      if (novos.length === 0) continue;

      const urlCancelar = `${SITE_URL}/api/subscricoes/cancelar?token=${sub.token_cancelar}`;
      try {
        await enviarEmail({
          para: sub.email,
          assunto: `${novos.length} ${novos.length === 1 ? "novidade" : "novidades"} em ${concelho} | Foi Abaixo`,
          html: htmlDigest(concelho, novos, urlCancelar),
        });
        emailsEnviados++;
      } catch (erro) {
        falhas++;
        console.error(`[api/subscricoes/notificar] falha a enviar para ${sub.email}:`, erro);
        continue; // não avança ultima_notificacao_em se o envio falhou — tenta outra vez no próximo ciclo
      }

      const { error: erroUpdate } = await supabase
        .from("subscricoes_email")
        .update({ ultima_notificacao_em: agora.toISOString() })
        .eq("id", sub.id);
      if (erroUpdate) {
        console.error(`[api/subscricoes/notificar] não consegui atualizar ultima_notificacao_em de ${sub.id}:`, erroUpdate);
      }
    }
  }

  return NextResponse.json({ ok: true, emailsEnviados, falhas });
}
