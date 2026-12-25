"use client";

import { useState } from "react";
import { Mail } from "lucide-react";
import { registarSubscricaoAlerta } from "@/lib/analytics";

type Estado = "por_escrever" | "a_enviar" | "sucesso" | "erro";

/** Inscrição em alertas por email para um concelho — sem conta, double opt-in (ver migração 0012). */
export function FormularioSubscricaoEmail({ concelho }: { concelho: string }) {
  const [email, setEmail] = useState("");
  const [estado, setEstado] = useState<Estado>("por_escrever");
  const [mensagem, setMensagem] = useState<string | null>(null);

  async function submeter(e: React.FormEvent) {
    e.preventDefault();
    setEstado("a_enviar");
    setMensagem(null);
    try {
      const res = await fetch("/api/subscricoes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, concelho }),
      });
      const dados = await res.json();
      if (!res.ok) {
        setMensagem(dados.erro ?? "não consegui processar o pedido");
        setEstado("erro");
        return;
      }
      setMensagem(dados.mensagem ?? "Verifica o teu email para confirmar.");
      setEstado("sucesso");
      registarSubscricaoAlerta(concelho);
    } catch {
      setMensagem("erro de ligação, tenta outra vez");
      setEstado("erro");
    }
  }

  if (estado === "sucesso") {
    return (
      <p className="flex items-center gap-1.5 text-sm font-semibold text-green-700 dark:text-green-400">
        <Mail size={14} className="shrink-0" aria-hidden /> {mensagem}
      </p>
    );
  }

  return (
    <form onSubmit={submeter} className="flex flex-col gap-2 sm:flex-row sm:items-start">
      <div className="flex flex-1 flex-col gap-1">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="o-teu-email@exemplo.com"
          className="min-h-11 w-full rounded-lg border border-stone-300 px-3 text-sm dark:border-stone-700 dark:bg-stone-900"
        />
        {estado === "erro" && <p className="text-xs text-red-600 dark:text-red-400">{mensagem}</p>}
      </div>
      <button
        type="submit"
        disabled={estado === "a_enviar"}
        className="min-h-11 shrink-0 rounded-lg bg-stone-900 px-4 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-stone-900"
      >
        {estado === "a_enviar" ? "A enviar…" : `Avisa-me — ${concelho}`}
      </button>
    </form>
  );
}
