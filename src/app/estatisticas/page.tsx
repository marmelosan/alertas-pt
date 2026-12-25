import type { Metadata } from "next";
import Link from "next/link";
import { Zap, Droplet, TrendingUp } from "lucide-react";
import { Breadcrumb } from "@/components/Breadcrumb";
import { RegistarVistaEstatisticas } from "@/components/RegistarVistaEstatisticas";
import { listarRankingConcelhos } from "@/lib/alertas-server";
import { paraSlug } from "@/lib/slug";

export const revalidate = 300;

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://foiabaixo.vercel.app";
const TITULO = "Estatísticas de Cortes de Água e Luz | Foi Abaixo";
const DESCRICAO = "Ranking dos concelhos portugueses com mais falhas de água e luz reportadas nos últimos 30 dias.";

export const metadata: Metadata = {
  title: TITULO,
  description: DESCRICAO,
  alternates: { canonical: `${SITE_URL}/estatisticas` },
  openGraph: { title: TITULO, description: DESCRICAO, url: `${SITE_URL}/estatisticas`, images: ["/opengraph-image"] },
  twitter: { title: TITULO, description: DESCRICAO },
};

const DIAS = 30;

export default async function PaginaEstatisticas() {
  let ranking: Awaited<ReturnType<typeof listarRankingConcelhos>> = [];
  try {
    ranking = await listarRankingConcelhos(DIAS);
  } catch (erro) {
    console.error("[estatisticas] não consegui carregar o ranking:", erro);
  }

  const topo = ranking.slice(0, 30);
  const totalGeral = ranking.reduce((soma, r) => soma + r.total, 0);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: `Ranking de concelhos com mais cortes nos últimos ${DIAS} dias`,
    itemListElement: topo.map((r, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: r.concelho,
    })),
  };

  return (
    <div className="mx-auto flex max-w-2xl flex-1 flex-col gap-6 px-4 py-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <RegistarVistaEstatisticas />

      <Breadcrumb trilha={[{ label: "Estatísticas" }]} />

      <header>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-stone-900 dark:text-stone-50">
          <TrendingUp size={24} className="shrink-0" aria-hidden />
          Estatísticas
        </h1>
        <p className="mt-2 text-stone-600 dark:text-stone-400">
          {totalGeral > 0
            ? `${totalGeral} reportes de água e luz nos últimos ${DIAS} dias, em ${ranking.length} ${ranking.length === 1 ? "concelho" : "concelhos"}.`
            : `Sem reportes registados nos últimos ${DIAS} dias.`}
        </p>
      </header>

      {topo.length > 0 ? (
        <ol className="flex flex-col gap-2">
          {topo.map((r, i) => (
            <li
              key={r.concelho}
              className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 p-3 dark:border-stone-800"
            >
              <div className="flex items-center gap-3">
                <span className="w-6 shrink-0 text-right text-sm font-bold text-stone-400">{i + 1}</span>
                <Link
                  href={`/cortes/${paraSlug(r.concelho)}`}
                  className="font-semibold text-stone-900 underline-offset-2 hover:underline dark:text-stone-50"
                >
                  {r.concelho}
                </Link>
              </div>
              <div className="flex items-center gap-3 text-xs text-stone-500">
                {r.luz > 0 && (
                  <span className="flex items-center gap-1">
                    <Zap size={13} className="text-amber-500" aria-hidden /> {r.luz}
                  </span>
                )}
                {r.agua > 0 && (
                  <span className="flex items-center gap-1">
                    <Droplet size={13} className="text-sky-500" aria-hidden /> {r.agua}
                  </span>
                )}
                <span className="font-bold text-stone-700 dark:text-stone-300">{r.total}</span>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-stone-500">Ainda sem dados suficientes para um ranking.</p>
      )}

      <p className="text-xs text-stone-400">
        Conta todos os reportes (oficiais e da comunidade) criados nos últimos {DIAS} dias, incluindo os já
        resolvidos — não é um indicador do estado atual, só do histórico recente.
      </p>

      <Link href="/" className="self-start rounded-full bg-stone-900 px-4 py-2 text-sm font-semibold text-white dark:bg-white dark:text-stone-900">
        Ver mapa ao vivo
      </Link>
    </div>
  );
}
