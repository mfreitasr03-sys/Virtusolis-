type Priority = "A" | "B" | "C";
export type Product = "Frictape" | "Roxtec" | "Dropsafe" | "Wolf Safety";
type PortalConfidence = "Alta" | "Média" | "Baixa" | "—";

interface Account {
  id: string;
  name: string;
  priority: Priority;
  segment: string;
  potential: string;
  helideck: string | null;
  coreFit: "nucleo" | "adjacente";
  portal: Portal;
}

interface Portal {
  name: string;
  identified: boolean;
  confidence: PortalConfidence;
  note: string | null;
}

interface Contact {
  id: string;
  accountId: string | null;
  /** Empresa como está na planilha; é o que liga o órfão numa próxima importação. */
  empresaNome?: string;
  name: string;
  role: string;
  buyingRole: string;
}

interface Offer {
  accountId: string;
  strongestFit: string;
  openingOffer: string;
  crossSell: string;
  buyerContact: string;
  specifierContact: string;
  nextListAction: string;
}

export interface SeedData {
  accounts: Account[];
  contacts: Contact[];
  offers: Offer[];
  orphanContacts: Contact[];
}

type Modality =
  | "rfq-competitiva-avl"
  | "via-epcista-capex"
  | "licitacao-lpu-guarda-chuva"
  | "single-source-exclusividade"
  | "a-confirmar";

export interface ModalityInfo {
  modality: Modality;
  label: string;
  marginStrategy: string;
}

/** Etapas conhecidas do Pipeline; a tela e a validação de backup usam esta lista. */
export const PIPELINE_STAGES = [
  "qualificacao",
  "proposta",
  "negociacao",
  "fechamento",
  "ganha",
  "perdida",
] as const;

export interface Opportunity {
  id: string;
  accountName: string;
  title: string;
  stage: string;
  valueBrl: number | null;
  probability: number | null; // 0..1, null = não informada
  exclusiveFrictape: boolean;
  nextAction?: string;
  followUpDate?: string;
}

