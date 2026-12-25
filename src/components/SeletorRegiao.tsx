"use client";

import { LISTA_REGIOES, type Regiao } from "@/lib/regioes";
import { registarTrocaRegiao } from "@/lib/analytics";

/** Trocar entre Continente/Açores/Madeira — cada um é um recorte geográfico próprio do mapa, não um filtro sobre os mesmos dados. */
export function SeletorRegiao({ regiao, onChange }: { regiao: Regiao; onChange: (r: Regiao) => void }) {
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label="Escolher região do mapa">
      {LISTA_REGIOES.map((r) => (
        <button
          key={r.id}
          type="button"
          onClick={() => {
            onChange(r.id);
            registarTrocaRegiao(r.id);
          }}
          aria-pressed={regiao === r.id}
          className={`min-h-9 shrink-0 rounded-full px-2.5 text-xs font-semibold transition-colors sm:px-3 ${
            regiao === r.id
              ? "bg-stone-900 text-white dark:bg-white dark:text-stone-900"
              : "bg-stone-100 text-stone-600 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-300 dark:hover:bg-stone-700"
          }`}
        >
          {r.nome}
        </button>
      ))}
    </div>
  );
}
