import { ImageResponse } from "next/og";
import { obterConcelhoPorSlug, listarAlertasDoConcelho } from "@/lib/alertas-server";
import { estaAtivo, estaProgramado } from "@/lib/estado-alerta";

export const alt = "Foi Abaixo — falhas de água e luz no concelho";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

interface Props {
  params: Promise<{ concelho: string }>;
}

/**
 * Versão dinâmica do opengraph-image geral — em vez do logótipo genérico,
 * mostra o nome do concelho e o estado real (ativo/programado/tudo bem),
 * para o cartão de pré-visualização no WhatsApp/Facebook chamar mais a
 * atenção precisamente quando há um apagão a sério a acontecer.
 */
export default async function OpengraphImageConcelho({ params }: Props) {
  const { concelho: slug } = await params;
  const concelho = (await obterConcelhoPorSlug(slug)) ?? slug;

  let ativos = 0;
  let programados = 0;
  try {
    const alertas = await listarAlertasDoConcelho(concelho);
    ativos = alertas.filter((a) => estaAtivo(a)).length;
    programados = alertas.filter((a) => estaProgramado(a)).length;
  } catch {
    // Falha a ler a BD não pode impedir a imagem de aparecer — mostra só o nome.
  }

  const corDestaque = ativos > 0 ? "#f59e0b" : programados > 0 ? "#fbbf24" : "#22c55e";
  const textoEstado = ativos
    ? `${ativos} ${ativos === 1 ? "alerta ativo" : "alertas ativos"} agora`
    : programados
      ? `${programados} ${programados === 1 ? "corte programado" : "cortes programados"}`
      : "sem falhas reportadas agora";

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#1c1917",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <svg width="56" height="56" viewBox="0 0 24 24" fill="#f59e0b">
            <polygon points="13,2 3,14 11,14 9,22 21,10 13,10" />
          </svg>
          <svg width="44" height="44" viewBox="0 0 24 24" fill="#0ea5e9" style={{ marginLeft: -22 }}>
            <path d="M12 2c4 5 7 9.5 7 13a7 7 0 1 1-14 0c0-3.5 3-8 7-13z" />
          </svg>
          <span style={{ color: "#78716c", fontSize: 36, fontWeight: 600, marginLeft: 4 }}>Foi Abaixo</span>
        </div>
        <span style={{ color: "#fafaf9", fontSize: 72, fontWeight: 800, marginTop: 32, textAlign: "center" }}>
          {concelho}
        </span>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            marginTop: 28,
            padding: "14px 32px",
            borderRadius: 999,
            backgroundColor: `${corDestaque}22`,
            border: `2px solid ${corDestaque}`,
          }}
        >
          <div style={{ width: 16, height: 16, borderRadius: 999, backgroundColor: corDestaque, display: "flex" }} />
          <span style={{ color: corDestaque, fontSize: 38, fontWeight: 700 }}>{textoEstado}</span>
        </div>
      </div>
    ),
    { ...size }
  );
}
