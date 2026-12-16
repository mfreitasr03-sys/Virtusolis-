"use client";

import { useSyncExternalStore } from "react";
import { isFeaturedRfqOpen } from "../domain/featuredRfq";

/**
 * Estado aberto/encerrado da RFQ em destaque, seguro para hidratação:
 * o snapshot de servidor é fixo ("aberta"), então o HTML estático gerado
 * no build nunca diverge do primeiro render do cliente; depois da
 * hidratação o snapshot do cliente aplica a data real do navegador.
 * Sem isso, build antes do prazo + navegador depois de 04/01/2027
 * gera erro de hidratação React #418.
 */
export function useFeaturedRfqOpen(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => isFeaturedRfqOpen(new Date()),
    () => true,
  );
}
