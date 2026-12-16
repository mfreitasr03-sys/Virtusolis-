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
