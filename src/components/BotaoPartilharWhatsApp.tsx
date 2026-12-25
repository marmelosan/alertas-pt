"use client";

import { MessageCircle } from "lucide-react";
import { registarPartilhaWhatsApp } from "@/lib/analytics";

interface Props {
  tipoServico: "agua" | "luz";
  concelho: string;
  freguesia?: string | null;
  url: string;
  /** Texto curto extra a somar à mensagem (ex.: "por confirmar", "corte programado"). */
  contexto?: string;
}

/**
 * Link direto para o WhatsApp com a mensagem já preenchida — o instinto de
 * quem fica sem luz/água é logo perguntar no grupo do prédio/da rua se mais
 * alguém está na mesma. Um botão pronto a usar capta esse momento exato,
 * em vez de a pessoa ter de copiar o link à mão.
 */
export function BotaoPartilharWhatsApp({ tipoServico, concelho, freguesia, url, contexto }: Props) {
  const servico = tipoServico === "luz" ? "Falta de luz" : "Falta de água";
  const local = freguesia ? `${freguesia}, ${concelho}` : concelho;
  const mensagem = `${tipoServico === "luz" ? "⚡" : "💧"} ${servico} em ${local}${contexto ? ` (${contexto})` : ""} — alguém mais na zona sem isto? ${url}`;
  const href = `https://wa.me/?text=${encodeURIComponent(mensagem)}`;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => registarPartilhaWhatsApp(tipoServico, concelho)}
      className="flex min-h-9 items-center gap-1.5 rounded-lg border border-stone-300 px-3 text-xs font-semibold text-stone-700 dark:border-stone-700 dark:text-stone-300"
    >
      <MessageCircle size={14} className="shrink-0" aria-hidden />
      Avisar vizinhos
    </a>
  );
}
