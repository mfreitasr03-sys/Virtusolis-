/** Única remoção de acentos de src/app: sem diacríticos, caixa baixa. */
export function foldText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}
