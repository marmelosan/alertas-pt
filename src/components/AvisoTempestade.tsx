import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { obterAvisosGraves } from "@/lib/ipma";

/**
 * Antes disto, a data da tempestade estava fixa no código (ver histórico —
 * aviso manual para 10-11/11/2026), por isso só funcionava para essa
 * tempestade específica e tinha de ser atualizada à mão sempre que houvesse
 * outra. Agora liga-se à API de avisos do IPMA (grátis, sem chave) e
 * aparece sozinho sempre que houver um aviso laranja/vermelho a sério, sem
 * precisar de ninguém para o ativar manualmente.
 */
export async function AvisoTempestade() {
  const avisos = await obterAvisosGraves();
  if (avisos.length === 0) return null;

  const porGrupo = new Map<string, { nivel: "orange" | "red"; tipo: string; distritos: string[] }>();
  for (const aviso of avisos) {
    const chave = `${aviso.nivel}|${aviso.tipo}`;
    const atual = porGrupo.get(chave);
    if (atual) {
      if (!atual.distritos.includes(aviso.distrito)) atual.distritos.push(aviso.distrito);
    } else {
      porGrupo.set(chave, { nivel: aviso.nivel, tipo: aviso.tipo, distritos: [aviso.distrito] });
    }
  }
  const grupos = [...porGrupo.values()].sort((a, b) => (a.nivel === b.nivel ? 0 : a.nivel === "red" ? -1 : 1));
  const temVermelho = grupos.some((g) => g.nivel === "red");

  return (
    <div
      className={
        temVermelho
          ? "flex items-start gap-2 border-b border-red-300 bg-red-100 px-4 py-2.5 text-sm text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200"
          : "flex items-start gap-2 border-b border-amber-300 bg-amber-100 px-4 py-2.5 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
      }
    >
      <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden />
      <p>
        <strong>{temVermelho ? "Aviso vermelho do IPMA" : "Aviso laranja do IPMA"}</strong>
        {" — "}
        {grupos
          .map((g) => `${g.tipo} (${g.distritos.join(", ")})`)
          .join("; ")}
        . Usa &quot;Falta aqui agora&quot; no mapa para avisar se perderes luz ou água, e vê o{" "}
        <Link href="/guias/falta-de-luz" className="underline underline-offset-2">
          guia de falta de luz
        </Link>{" "}
        enquanto esperas.
      </p>
    </div>
  );
}
