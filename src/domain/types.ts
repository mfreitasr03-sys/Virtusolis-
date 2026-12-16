export type Priority = "A" | "B" | "C";
export type Product = "Frictape" | "Roxtec" | "Dropsafe" | "Wolf Safety";
export type PortalConfidence = "Alta" | "Média" | "Baixa" | "—";

export interface Account {
  id: string;
  name: string;
  priority: Priority;
  segment: string;
  category: string;
  potential: string;
  status: string;
  helideck: string | null;
  portfolio: string;
  coreFit: "nucleo" | "adjacente";
  coreFitBasis: string;
  origin: string;
  portal: Portal;
}

export interface Portal {
  name: string;
  identified: boolean;
  confidence: PortalConfidence;
  source: string | null;
  note: string | null;
}

export interface Contact {
  id: string;
  accountId: string | null;
  accountNameRaw: string;
  name: string;
  role: string;
  area: string;
  buyingRole: string;
  productFit: Record<Product, string>;
  fullPortfolioFit: string;
  confidence: string;
  origin: string;
}

export interface Offer {
  accountId: string;
  accountName: string;
  priority: Priority;
  segment: string;
  strongestFit: string;
  openingOffer: string;
  crossSell: string;
  rationale: string;
  buyerContact: string;
  specifierContact: string;
  nextListAction: string;
}

export interface SeedData {
  generatedAt: string;
  source: string;
  accounts: Account[];
  contacts: Contact[];
  offers: Offer[];
  orphanContacts: Contact[];
}

export type Modality =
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

export interface RfqCandidate {
  id: string;
  accountName: string;
  product: Product;
  exclusiveFrictape: boolean;
  source: "manual" | "fonte-publica" | "inbound";
}
