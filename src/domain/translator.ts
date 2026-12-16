import { UNCONFIRMED_ACCOUNT } from "./pipelineLink";

export interface TranslatorInput {
  accountName: string;
  product: string;
  rfqTitle: string;
  processRef: string;
  deadline: string;
  scopeNotes: string;
}

export const TRANSLATOR_PRODUCTS = ["Frictape", "Roxtec", "Dropsafe", "Wolf Safety"];

/**
 * Produto inicial do Translator: aberto direto começa em Wolf Safety;
 * vindo do atalho, só produto válido chega selecionado — "escolher" ou
 * valor inválido mostram "Escolha o produto", sem cair em Wolf.
 */
export function initialTranslatorProduct(param: string): string {
  if (!param) return "Wolf Safety";
  return TRANSLATOR_PRODUCTS.includes(param) ? param : "";
}

function accountLabel(accountName: string): string {
  const trimmed = accountName.trim();
  return trimmed && trimmed !== UNCONFIRMED_ACCOUNT ? trimmed : "";
}

/**
 * Minutas do Technical Translator. Regras duras:
 * - nunca inventa preço, prazo de entrega, disponibilidade ou especificação;
 * - estratégia de margem NUNCA entra na minuta para a fábrica;
 * - campos não informados viram [a confirmar], não chute.
 */
export function factoryEmailEn(input: TranslatorInput): string {
  const product = input.product.trim() || "[product to be confirmed]";
  const account = accountLabel(input.accountName);
  const ref = input.processRef.trim() || "[process reference to be confirmed]";
  const deadline = input.deadline.trim() || "[deadline to be confirmed]";
  const scope = input.scopeNotes.trim() || "[scope details to be confirmed]";
  return [
    `Subject: RFQ support request — ${product} — ${account || "[client to be confirmed]"} (${ref})`,
    "",
    "Dear team,",
    "",
    `We are preparing a proposal for ${account || "[client to be confirmed]"} regarding: ${input.rfqTitle.trim() || "[RFQ title to be confirmed]"}.`,
    `Process reference: ${ref}. Submission deadline: ${deadline}.`,
    "",
    `Scope notes: ${scope}`,
    "",
    "Could you please confirm:",
    "1. Technical compliance of the proposed solution with the specification;",
    "2. Applicable certifications and documentation available;",
    "3. Lead time and validity conditions for our proposal.",
    "",
    "We will not commit price or delivery terms to the client before your confirmation.",
    "",
    "Best regards,",
    "Virtusolis — Business Development",
  ].join("\n");
}

export function clientDraftPt(input: TranslatorInput): string {
  const product = input.product.trim() || "[produto a confirmar]";
  const ref = input.processRef.trim() || "[referência do processo a confirmar]";
  const deadline = input.deadline.trim() || "[prazo a confirmar]";
  const scope = input.scopeNotes.trim() || "[escopo a confirmar]";
  return [
    `Assunto: Proposta em preparação — ${product} — ${ref}`,
    "",
    `Prezados,`,
    "",
    `Estamos preparando nossa proposta para ${input.rfqTitle.trim() || "[título da RFQ a confirmar]"}, com prazo de submissão em ${deadline}.`,
    `Escopo considerado: ${scope}`,
    "",
    "Preço, prazo de entrega e disponibilidade serão confirmados na proposta formal, após validação técnica junto ao fabricante.",
    "",
    "Atenciosamente,",
    "Virtusolis — Desenvolvimento de Negócios",
  ].join("\n");
}

/**
 * Trava única de margem para minutas EN e PT: bloqueia termos de margem,
 * desconto e lucro por palavra inteira, sem bloquear "campo marginal",
 * "marginal field" ou "Margem Equatorial".
 */
const MARGIN_LEAK_PATTERN =
  /(?<![a-z0-9])(?:margem(?!\s+equatorial)|margens|margin|margins|markup|mark-up|descontos?|discounts?|lucros?|profit)(?![a-z0-9])/i;

export function hasMarginLeak(text: string): boolean {
  return MARGIN_LEAK_PATTERN.test(text);
}
