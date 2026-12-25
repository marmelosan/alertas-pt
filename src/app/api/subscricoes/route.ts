import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { getSupabaseServiceClient } from "@/lib/supabase-server";
import { dentroDoLimitePorIp } from "@/lib/limitador-ip";
import { ehConcelhoValido } from "@/lib/concelhos-validos";
import { enviarEmail } from "@/lib/email";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://foiabaixo.vercel.app";
const REGEX_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface CorpoPedido {
  email?: unknown;
  concelho?: unknown;
}

function gerarToken(): string {
  return randomBytes(24).toString("hex");
}

function htmlConfirmacao(concelho: string, urlConfirmar: string): string {
  return `
    <p>Pediram para subscrever alertas de água e luz em <strong>${concelho}</strong> com este email, no Foi Abaixo.</p>
    <p>Se foste tu, confirma aqui:</p>
    <p><a href="${urlConfirmar}" style="display:inline-block;background:#1c1917;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none;">Confirmar subscrição</a></p>
    <p>Se não foste tu, ignora este email — sem clicares, nada é ativado.</p>
  `;
}

/**
 * Inscrição em alertas por email, por concelho — double opt-in de
 * propósito (ver migração 0012): sem confirmação clicada, a subscrição
 * nunca passa a enviar nada, por isso não dá para usar isto para
 * incomodar o email de outra pessoa.
 */
export async function POST(req: NextRequest) {
  let corpo: CorpoPedido;
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ erro: "JSON inválido" }, { status: 400 });
  }

  const email = typeof corpo.email === "string" ? corpo.email.trim().toLowerCase() : "";
  const concelho = typeof corpo.concelho === "string" ? corpo.concelho.trim() : "";

  if (!REGEX_EMAIL.test(email)) {
    return NextResponse.json({ erro: "email inválido" }, { status: 400 });
  }
  if (!ehConcelhoValido(concelho)) {
    return NextResponse.json({ erro: "concelho não reconhecido" }, { status: 400 });
  }

  const supabase = getSupabaseServiceClient();

  const dentroDoLimite = await dentroDoLimitePorIp(supabase, {
    req,
    tipo: "subscricao_email",
    limite: 5,
    janelaMinutos: 10,
  });
  if (!dentroDoLimite) {
    return NextResponse.json({ erro: "Demasiados pedidos vindos desta rede. Espera um pouco." }, { status: 429 });
  }

  const { data: existente, error: erroLeitura } = await supabase
    .from("subscricoes_email")
    .select("id, confirmado_em, token_confirmacao")
    .eq("email", email)
    .eq("concelho", concelho)
    .maybeSingle();

  if (erroLeitura) {
    console.error("[api/subscricoes] erro a verificar subscrição existente:", erroLeitura);
    return NextResponse.json({ erro: "não consegui processar o pedido" }, { status: 500 });
  }

  if (existente?.confirmado_em) {
    return NextResponse.json({ ok: true, mensagem: "Já estás inscrito — nada a fazer." });
  }

  const tokenConfirmacao = existente?.token_confirmacao ?? gerarToken();

  if (!existente) {
    const { error: erroInsercao } = await supabase.from("subscricoes_email").insert({
      email,
      concelho,
      token_confirmacao: tokenConfirmacao,
      token_cancelar: gerarToken(),
    });
    if (erroInsercao) {
      console.error("[api/subscricoes] erro a gravar subscrição:", erroInsercao);
      return NextResponse.json({ erro: "não consegui gravar a subscrição" }, { status: 500 });
    }
  }

  const urlConfirmar = `${SITE_URL}/api/subscricoes/confirmar?token=${tokenConfirmacao}`;
  try {
    await enviarEmail({
      para: email,
      assunto: `Confirma a tua subscrição — ${concelho} | Foi Abaixo`,
      html: htmlConfirmacao(concelho, urlConfirmar),
    });
  } catch (erro) {
    // A subscrição já ficou gravada (pendente) mesmo que o email falhe a
    // enviar agora — fica por confirmar, não é um erro fatal do pedido.
    console.error("[api/subscricoes] não consegui enviar o email de confirmação:", erro);
  }

  return NextResponse.json({ ok: true, mensagem: "Verifica o teu email para confirmar." });
}
