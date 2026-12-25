"use client";

import { useEffect } from "react";
import { registarVistaEstatisticas } from "@/lib/analytics";

/** Dispara estatisticas_page_view uma vez por montagem — a página em si é um Server Component, por isso isto fica num filho cliente. */
export function RegistarVistaEstatisticas() {
  useEffect(() => {
    registarVistaEstatisticas();
  }, []);

  return null;
}
