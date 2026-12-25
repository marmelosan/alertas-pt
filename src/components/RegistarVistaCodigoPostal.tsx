"use client";

import { useEffect } from "react";
import { registarVistaCodigoPostal } from "@/lib/analytics";

/** Dispara codigo_postal_page_view uma vez por montagem — a página em si é um Server Component, por isso isto fica num filho cliente. */
export function RegistarVistaCodigoPostal({ codigo }: { codigo: string }) {
  useEffect(() => {
    registarVistaCodigoPostal(codigo);
  }, [codigo]);

  return null;
}
