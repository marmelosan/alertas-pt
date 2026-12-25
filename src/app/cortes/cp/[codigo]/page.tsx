import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { listarAlertasDoCodigoPostal, listarCodigosPostaisComAlertas } from "@/lib/alertas-server";
import { estaAtivo, estaProgramado } from "@/lib/estado-alerta";
import { obterFonteOficial } from "@/lib/fontes";
import { tempoRelativo, formatarDataHora } from "@/lib/tempo";
import { paraSlug } from "@/lib/slug";
import { Breadcrumb } from "@/components/Breadcrumb";
import { RegistarVistaCodigoPostal } from "@/components/RegistarVistaCodigoPostal";
import { Zap, Droplet, ShieldCheck } from "lucide-react";

export const revalidate = 300;
export const dynamicParams = true;

interface PageProps {
  params: Promise<{ codigo: string }>;
}

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://foiabaixo.vercel.app";

async function obterDados(codigo: string) {
  const codigos = await listarCodigosPostaisComAlertas();
  if (!codigos.includes(codigo)) return null;
  return listarAlertasDoCodigoPostal(codigo);
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { codigo } = await params;
  const alertas = await obterDados(codigo);

  if (!alertas) {
    return { title: `Código postal ${codigo} | Foi Abaixo` };
  }

  const ativos = alertas.filter((a) => estaAtivo(a));
  const programados = alertas.filter((a) => estaProgramado(a));
  const descricao = ativos.length
    ? `${ativos.length} ${ativos.length === 1 ? "falha ativa" : "falhas ativas"} reportadas no código postal ${codigo} agora.`
    : programados.length
      ? `Sem falhas ativas no código postal ${codigo} agora, mas ${programados.length} ${programados.length === 1 ? "corte programado" : "cortes programados"} a caminho.`
      : `Sem falhas de água ou luz reportadas no código postal ${codigo} neste momento.`;
  const titulo = ativos.length
    ? `Falta de Luz em ${codigo} Agora (${ativos.length} ${ativos.length === 1 ? "Alerta Ativo" : "Alertas Ativos"}) | Foi Abaixo`
    : `Cortes de Água e Luz em ${codigo} | Foi Abaixo`;

  return {
    title: titulo,
    description: descricao,
    alternates: { canonical: `${SITE_URL}/cortes/cp/${codigo}` },
    openGraph: { title: titulo, description: descricao, url: `${SITE_URL}/cortes/cp/${codigo}` },
    twitter: { title: titulo, description: descricao },
  };
}

export default async function PaginaCodigoPostal({ params }: PageProps) {
  const { codigo } = await params;
  const alertas = await obterDados(codigo);

  if (!alertas) notFound();

  const ativos = alertas.filter((a) => estaAtivo(a));
  const programados = alertas.filter((a) => estaProgramado(a));
  // Todos os alertas desta lista vêm da mesma fonte/concelho na prática (um
  // código postal não atravessa concelhos) — usa o primeiro para a ligação
  // de volta à página do concelho inteiro.
  const concelho = alertas[0]?.concelho;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: `Falhas de água e luz no código postal ${codigo}`,
    itemListElement: ativos.map((a, i) => ({
      "@type": "ListItem",
      position: i + 1,
      item: {
        "@type": "Event",
        name: a.tipo_servico === "luz" ? `Falta de luz em ${a.freguesia ?? codigo}` : `Falta de água em ${a.freguesia ?? codigo}`,
        startDate: a.criado_em,
        eventStatus: "https://schema.org/EventScheduled",
        location: {
          "@type": "Place",
          name: a.freguesia ? `${a.freguesia}, ${codigo}` : codigo,
          geo: { "@type": "GeoCoordinates", latitude: a.latitude, longitude: a.longitude },
        },
      },
    })),
  };

  return (
    <div className="mx-auto flex max-w-2xl flex-1 flex-col gap-6 px-4 py-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <RegistarVistaCodigoPostal codigo={codigo} />

      <Breadcrumb
        trilha={[
          { label: "Concelhos", href: "/cortes" },
          ...(concelho ? [{ label: concelho, href: `/cortes/${paraSlug(concelho)}` }] : []),
          { label: codigo },
        ]}
      />

      <header>
        <h1 className="text-2xl font-bold text-stone-900 dark:text-stone-50">
          Cortes de Água e Luz — {codigo}
        </h1>
        <p className="mt-2 text-stone-600 dark:text-stone-400">
          {ativos.length === 0 && `Sem falhas de água ou luz reportadas no código postal ${codigo} neste momento.`}
          {ativos.length > 0 &&
            `${ativos.length} ${ativos.length === 1 ? "falha ativa" : "falhas ativas"} no código postal ${codigo} agora.`}
          {" "}Dados oficiais da E-Redes.
        </p>
      </header>

      {ativos.length > 0 && (
        <ul className="flex flex-col gap-3">
          {ativos.map((a) => (
            <li key={a.id} className="rounded-xl border border-stone-200 p-4 dark:border-stone-800">
              <p className="flex flex-wrap items-center gap-1.5 font-semibold text-stone-900 dark:text-stone-50">
                {a.tipo_servico === "luz" ? (
                  <Zap size={16} className="text-amber-500" aria-hidden />
                ) : (
                  <Droplet size={16} className="text-sky-500" aria-hidden />
                )}
                {a.tipo_servico === "luz" ? "Falta de luz" : "Falta de água"}
                {a.freguesia ? ` — ${a.freguesia}` : ""}
              </p>
              {a.descricao && <p className="text-sm text-stone-600 dark:text-stone-400">{a.descricao}</p>}
              <p className="mt-1 flex items-center gap-1 text-xs text-stone-500">
                <ShieldCheck size={13} className="shrink-0" aria-hidden />
                {(() => {
                  const fonte = obterFonteOficial(a);
                  return fonte ? (
                    <Link
                      href={fonte.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline hover:text-stone-700 dark:hover:text-stone-300"
                    >
                      {fonte.nome}
                    </Link>
                  ) : (
                    "Oficial"
                  );
                })()}
                {" · "}
                {tempoRelativo(a.criado_em)}
              </p>
            </li>
          ))}
        </ul>
      )}

      {programados.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-bold tracking-wide text-stone-900 uppercase dark:text-stone-50">
            Programados
          </h2>
          <ul className="flex flex-col gap-3">
            {programados.map((a) => (
              <li
                key={a.id}
                className="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950/30"
              >
                <p className="flex items-center gap-1.5 font-semibold text-stone-900 dark:text-stone-50">
                  <Zap size={16} className="text-amber-500" aria-hidden />
                  Corte programado{a.freguesia ? ` — ${a.freguesia}` : ""}
                </p>
                <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">
                  {a.data_inicio && `Começa ${formatarDataHora(a.data_inicio)}`}
                  {a.data_fim && ` · termina ${formatarDataHora(a.data_fim)}`}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {concelho && (
        <p className="text-sm">
          <Link
            href={`/cortes/${paraSlug(concelho)}`}
            className="font-semibold text-stone-700 underline dark:text-stone-300"
          >
            Ver todos os cortes em {concelho} →
          </Link>
        </p>
      )}

      <Link
        href="/"
        className="self-start rounded-full bg-stone-900 px-4 py-2 text-sm font-semibold text-white dark:bg-white dark:text-stone-900"
      >
        Ver no mapa / reportar uma falha
      </Link>
    </div>
  );
}
