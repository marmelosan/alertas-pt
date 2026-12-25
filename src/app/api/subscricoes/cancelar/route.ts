import { NextRequest, NextResponse } from "next/server";
import { getSupabaseServiceClient } from "@/lib/supabase-server";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://foiabaixo.vercel.app";

function paginaHtml(titulo: string, mensagem: string): string {
  return `<!doctype html>
<html lang="pt-PT">
<head><meta charset="utf-8"><title>${titulo} | Foi Abaixo</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;color:#1c1917;text-align:center}
a{color:#1c1917}</style></head>
<body><h1>${titulo}</h1><p>${mensagem}</p><p><a href="${SITE_URL}">&larr; Voltar ao Foi Abaixo</a></p></body>
</html>`;
}

/** Link de cancelamento de um clique, presente no rodapé de todos os emails de notificação. */
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token");
  if (!token) {
    return new NextResponse(paginaHtml("Link inválido", "Falta o código de cancelamento."), {
      status: 400,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  const supabase = getSupabaseServiceClient();
  const { error } = await supabase.from("subscricoes_email").delete().eq("token_cancelar", token);

  if (error) {
    console.error("[api/subscricoes/cancelar] erro:", error);
    return new NextResponse(paginaHtml("Algo correu mal", "Tenta outra vez mais tarde."), {
      status: 500,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  return new NextResponse(paginaHtml("Subscrição cancelada", "Não vais receber mais alertas por email desta subscrição."), {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}
