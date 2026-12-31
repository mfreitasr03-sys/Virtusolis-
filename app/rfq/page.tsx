"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { FEATURED_RFQ } from "../../src/domain/featuredRfq";
import { useFeaturedRfqOpen } from "../../src/components/useFeaturedRfqOpen";
import { useAccountNameField } from "../../src/components/localStore";
import { createSubmitGuard } from "../../src/components/submitGuard";
import { pipelineHrefFromRfq, translatorHrefFromRfq } from "../../src/domain/pipelineLink";
import { ConflitoItem, type CampoConflito } from "../../src/components/ConflitoItem";
import { ROTULO_STATUS_COTACAO, type StatusCotacao } from "../../src/domain/cotacoes";
import { AvisoLista } from "../../src/components/AvisoLista";
import { LIMITE_CARACTERES_IA, type SugestoesIa } from "../../src/domain/leituraIa";
import {
  AVISO_API_FORA,
  compartilharCard,
  dataBR,
  linhaAutoria,
  pedirApi,
  quando,
  type ListaItens,
  type PermissoesItens,
  type RfqBanco,
} from "../../src/components/apiItens";

interface CamposRfq {
  conta: string;
  titulo: string;
  referencia: string;
  prazo: string;
  texto: string;
  exclusiva: boolean;
}

interface Edicao {
  id: string;
  versao: number;
  original: CamposRfq;
}

function camposDe(rfq: RfqBanco): CamposRfq {
  return {
    conta: rfq.accountName,
    titulo: rfq.title,
    referencia: rfq.processRef,
    prazo: rfq.deadline,
    texto: rfq.text ?? "",
    exclusiva: rfq.exclusive,
  };
}

export default function RfqPage() {
  const [accountName, setAccountName] = useAccountNameField();
  const submitGuard = useRef(createSubmitGuard());
  const chaveEnvio = useRef(crypto.randomUUID());
  const tentativaCompartilhar = useRef({ chave: crypto.randomUUID() });
  const compartilharGuard = useRef(createSubmitGuard());
  const [exclusive, setExclusive] = useState(false);
  const [title, setTitle] = useState("");
  const [processRef, setProcessRef] = useState("");
  const [deadline, setDeadline] = useState("");
  const [text, setText] = useState("");
  const [rfqs, setRfqs] = useState<RfqBanco[]>([]);
  const [apagadas, setApagadas] = useState<RfqBanco[]>([]);
  const [permissoes, setPermissoes] = useState<PermissoesItens | null>(null);
  const [euId, setEuId] = useState("");
  const [papel, setPapel] = useState("");
  const [autoresVinculados, setAutoresVinculados] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);
  // Geração do estado do formulário: reaplicar, editar outro item ou
  // cancelar cria estado mais novo e resposta atrasada não desfaz.
  const geracaoRef = useRef(0);
  const [edicao, setEdicao] = useState<Edicao | null>(null);
  const [conflito, setConflito] = useState<{
    atual: RfqBanco; original: CamposRfq; meus: CamposRfq; reaplicado: boolean;
  } | null>(null);
  const [estadoLista, setEstadoLista] = useState<"carregando" | "ok" | "erro">("carregando");
  const carregouRef = useRef(false);
  const [pendenteEditar, setPendenteEditar] = useState<RfqBanco | null>(null);
  const ultimoSucesso = useRef("");
  const [confirmandoApagar, setConfirmandoApagar] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [estadoIa, setEstadoIa] = useState<{
    configurada: boolean; restantesHoje: number; leiturasPorDia: number;
    cotaEquipeAcabouHoje: boolean;
  } | null>(null);
  const [lendoIa, setLendoIa] = useState(false);
  const [avisoIa, setAvisoIa] = useState("");
  const [sugestoesIa, setSugestoesIa] = useState<SugestoesIa | null>(null);
  const textoAtualRef = useRef("");
  const [avisoLista, setAvisoLista] = useState("");
  // Conteúdo do primeiro envio, guardado na tela: se a resposta se perder
  // e outra pessoa alterar o item, é contra ele que se mede o que mudou.
  const primeiroEnvio = useRef<{ chave: string; campos: CamposRfq } | null>(null);

  const featuredOpen = useFeaturedRfqOpen();
  // Produtos, exclusividade, modalidade e aderência da conta são
  // calculados no servidor com os dados do banco; a tela só mostra a
  // resposta. Salvar também recalcula no servidor.
  const [avaliacao, setAvaliacao] = useState<{
    produtos: string[];
    modalidade: { label: string; estrategiaMargem?: string } | null;
    exclusividade: { blocked: boolean; productsToSave: string[]; warning: string | null };
    contaBase: {
      nome: string; prioridade: string; maiorAderencia: string | null;
      ofertaAbertura: string | null; proximaAcao: string | null;
    } | null;
  } | null>(null);
  useEffect(() => {
    const prazo = setTimeout(() => {
      pedirApi<NonNullable<typeof avaliacao>>("/api/rfq/avaliar", "POST", {
        conta: accountName,
        titulo: title,
        texto: text,
        exclusiva: exclusive,
      })
        .then(({ status, corpo }) => {
          if (status === 200) setAvaliacao(corpo);
        })
        .catch(() => {
          // Sem servidor, a análise fica vazia; salvar avisa e não grava.
        });
    }, 400);
    return () => clearTimeout(prazo);
  }, [accountName, title, text, exclusive]);
  const products = avaliacao?.produtos ?? [];
  const modality = avaliacao?.modalidade ?? null;
  const exclusivity = avaliacao?.exclusividade ?? {
    blocked: exclusive,
    productsToSave: [] as string[],
    warning: null as string | null,
  };

  // Atualizar só troca a lista; nunca apaga o que está sendo digitado.
  const carregar = useCallback(async (avisarFalha = false) => {
    try {
      const { status, corpo } = await pedirApi<ListaItens<RfqBanco>>("/api/rfqs");
      if (status !== 200) {
        if (!carregouRef.current) setEstadoLista("erro");
        if (avisarFalha) setNotice(corpo.erro ?? AVISO_API_FORA);
        return false;
      }
      carregouRef.current = true;
      setEstadoLista("ok");
      setRfqs(corpo.itens);
      setApagadas(corpo.apagados ?? []);
      setPermissoes(corpo.permissoes);
      setEuId(corpo.euId);
      setPapel(corpo.papel ?? "");
      setAutoresVinculados(corpo.autoresVinculados ?? []);
      return true;
    } catch {
      if (!carregouRef.current) setEstadoLista("erro");
      if (avisarFalha) setNotice(AVISO_API_FORA);
      return false;
    }
  }, []);

  const carregarEstadoIa = useCallback(async () => {
    try {
      const { status, corpo } = await pedirApi<NonNullable<typeof estadoIa>>("/api/rfq/ia/estado");
      if (status === 200) setEstadoIa(corpo);
    } catch {
      // Sem confirmação do servidor o botão continua desativado.
    }
  }, []);

  useEffect(() => {
    void carregar(true);
    void carregarEstadoIa();
    const aoVoltar = () => {
      if (document.visibilityState === "visible") {
        void carregar();
        void carregarEstadoIa();
      }
    };
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener("focus", aoVoltar);
    return () => {
      document.removeEventListener("visibilitychange", aoVoltar);
      window.removeEventListener("focus", aoVoltar);
    };
  }, [carregar, carregarEstadoIa]);

  function preencher(campos: CamposRfq) {
    setAccountName(campos.conta);
    setTitle(campos.titulo);
    setProcessRef(campos.referencia);
    setDeadline(campos.prazo);
    setText(campos.texto);
    textoAtualRef.current = campos.texto;
    setSugestoesIa(null);
    setAvisoIa("");
    setExclusive(campos.exclusiva);
  }

  function limparFormulario() {
    geracaoRef.current += 1;
    preencher({ conta: "", titulo: "", referencia: "", prazo: "", texto: "", exclusiva: false });
    setEdicao(null);
    setConflito(null);
    primeiroEnvio.current = null;
    chaveEnvio.current = crypto.randomUUID();
  }

  function camposAtuais(): CamposRfq {
    return {
      conta: accountName,
      titulo: title,
      referencia: processRef,
      prazo: deadline,
      texto: text,
      exclusiva: exclusive,
    };
  }

  async function save() {
    if (!submitGuard.current.tryAcquire()) return;
    const geracao = geracaoRef.current;
    setSalvando(true);
    try {
      if (exclusivity.blocked) {
        setNotice("Exclusiva Frictape não se caça: registre no Pipeline/propostas, não como RFQ caçada.");
        return;
      }
      if (!title.trim()) {
        // Segundo clique logo após salvar mantém a mensagem de sucesso.
        if (!edicao && notice && notice === ultimoSucesso.current) return;
        setNotice("Informe ao menos o título da RFQ.");
        return;
      }
      if (Array.from(text).length > 100_000) {
        setNotice("Texto da RFQ longo demais: o limite é 100000 caracteres e nada foi cortado nem salvo. Encurte o texto e tente de novo.");
        return;
      }
      const campos = camposAtuais();
      if (!edicao && primeiroEnvio.current?.chave !== chaveEnvio.current) {
        primeiroEnvio.current = { chave: chaveEnvio.current, campos };
      }
      const resposta = edicao
        ? await pedirApi<{ item: RfqBanco }>(`/api/rfqs/${edicao.id}`, "PATCH", {
            ...campos,
            versao: edicao.versao,
          })
        : await pedirApi<{ item: RfqBanco }>("/api/rfqs", "POST", {
            ...campos,
            chaveEnvio: chaveEnvio.current,
          });
      if (geracao !== geracaoRef.current) return;
      if (resposta.corpo.repetidoDiferente && resposta.corpo.atual) {
        const atual = resposta.corpo.atual as RfqBanco;
        const primeiro = primeiroEnvio.current;
        if (atual.versao > 1 && primeiro?.chave === chaveEnvio.current) {
          // Outra pessoa alterou depois do primeiro envio: é conflito.
          // A edição fica na versão do envio, então salvar antes de
          // reaplicar não grava por cima da versão dela.
          const mudouAlgo = (Object.keys(campos) as (keyof CamposRfq)[]).some(
            (campo) => campos[campo] !== primeiro.campos[campo],
          );
          setEdicao({ id: atual.id, versao: 1, original: primeiro.campos });
          setConflito({ atual, original: primeiro.campos, meus: campos, reaplicado: false });
          setNotice(
            mudouAlgo
              ? "O primeiro envio já tinha sido gravado e outra pessoa alterou a RFQ depois. Confira o que mudou, reaplique suas mudanças e salve."
              : "O primeiro envio já tinha sido gravado e outra pessoa alterou a RFQ depois. Como você não mudou nada desde o envio, vale a versão atual: confira o que mudou e reaplique para continuar dela.",
          );
          void carregar();
          return;
        }
        // O primeiro envio gravou com outro conteúdo: abre esse item em
        // edição mantendo o que foi digitado, sem confirmar nem limpar.
        setEdicao({ id: atual.id, versao: atual.versao, original: camposDe(atual) });
        setConflito(null);
        setNotice(resposta.corpo.erro ?? "O primeiro envio já tinha sido gravado.");
        void carregar();
        return;
      }
      if (resposta.status === 409 && resposta.corpo.atual && edicao) {
        setConflito({
          atual: resposta.corpo.atual as RfqBanco,
          original: edicao.original,
          meus: campos,
          reaplicado: false,
        });
        setNotice(resposta.corpo.erro ?? "Outra pessoa alterou esta RFQ.");
        void carregar();
        return;
      }
      if (resposta.status >= 400) {
        setNotice(resposta.corpo.erro ?? AVISO_API_FORA);
        void carregar();
        return;
      }
      const aviso = resposta.corpo.aviso;
      const sucesso = aviso
        ? `RFQ salva e compartilhada com a equipe. ${aviso}`
        : "RFQ salva e compartilhada com a equipe. Análise assistiva, sem preço ou prazo afirmados.";
      ultimoSucesso.current = sucesso;
      setNotice(sucesso);
      limparFormulario();
      await carregar();
    } catch {
      // Repetir o envio usa a mesma chave: não cria RFQ duplicada.
      setNotice(AVISO_API_FORA);
    } finally {
      submitGuard.current.release();
      setSalvando(false);
    }
  }

  function formularioSujo(): boolean {
    const atuais = camposAtuais();
    if (edicao) {
      return (Object.keys(atuais) as (keyof CamposRfq)[]).some(
        (campo) => atuais[campo] !== edicao.original[campo],
      );
    }
    return Boolean(
      atuais.conta || atuais.titulo || atuais.referencia || atuais.prazo ||
      atuais.texto || atuais.exclusiva,
    );
  }

  function pedirEditar(rfq: RfqBanco) {
    if (formularioSujo()) {
      setPendenteEditar(rfq);
      return;
    }
    void editar(rfq);
  }

  async function editar(rfq: RfqBanco) {
    geracaoRef.current += 1;
    setPendenteEditar(null);
    try {
      const { status, corpo } = await pedirApi<{ item: RfqBanco }>(`/api/rfqs/${rfq.id}`);
      if (status !== 200) {
        setAvisoLista(corpo.erro ?? AVISO_API_FORA);
        void carregar();
        return;
      }
      const campos = camposDe(corpo.item);
      preencher(campos);
      setEdicao({ id: corpo.item.id, versao: corpo.item.versao, original: campos });
      setConflito(null);
      setNotice(`Editando a RFQ “${corpo.item.title}”. Salvar grava para toda a equipe.`);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setAvisoLista(AVISO_API_FORA);
    }
  }

  function reaplicar() {
    if (!conflito || !edicao || salvando) return;
    geracaoRef.current += 1;
    const atuais = camposAtuais();
    const base = camposDe(conflito.atual);
    const mesclado = { ...base };
    (Object.keys(base) as (keyof CamposRfq)[]).forEach((campo) => {
      if (atuais[campo] !== conflito.original[campo]) {
        (mesclado[campo] as CamposRfq[typeof campo]) = atuais[campo];
      }
    });
    preencher(mesclado);
    setEdicao({ id: conflito.atual.id, versao: conflito.atual.versao, original: base });
    setConflito({ ...conflito, meus: atuais, reaplicado: true });
    setNotice("Suas mudanças foram reaplicadas sobre a versão atual. Confira e salve.");
  }

  function mudarTexto(novoTexto: string) {
    setText(novoTexto);
    textoAtualRef.current = novoTexto;
    // Sugestão vale só para o texto lido: mudou, some.
    setSugestoesIa(null);
    setAvisoIa("");
  }

  async function lerComIa() {
    if (lendoIa) return;
    if (Array.from(text).length > LIMITE_CARACTERES_IA) {
      setAvisoIa(
        `Texto longo demais para a leitura com IA: o limite é ${LIMITE_CARACTERES_IA} caracteres e nada foi cortado. Encurte o texto ou preencha à mão.`,
      );
      return;
    }
    const textoLido = text;
    setLendoIa(true);
    setAvisoIa("");
    try {
      const { status, corpo } = await pedirApi<{
        sugestoes: SugestoesIa; restantesHoje: number; cotaEquipeAcabouHoje: boolean;
      }>("/api/rfq/ia/ler", "POST", { texto: textoLido });
      if (status !== 200) {
        // Erro, demora ou limite: aviso claro e o texto colado fica intacto.
        setAvisoIa(corpo.erro ?? AVISO_API_FORA);
        void carregarEstadoIa();
        return;
      }
      if (textoAtualRef.current !== textoLido) {
        setEstadoIa((atual) => atual
          ? { ...atual, restantesHoje: corpo.restantesHoje, cotaEquipeAcabouHoje: corpo.cotaEquipeAcabouHoje }
          : atual);
        setAvisoIa("O texto mudou durante a leitura, então as sugestões foram descartadas. Leia de novo se quiser.");
        return;
      }
      setSugestoesIa(corpo.sugestoes);
      setEstadoIa((atual) => atual
        ? { ...atual, restantesHoje: corpo.restantesHoje, cotaEquipeAcabouHoje: corpo.cotaEquipeAcabouHoje }
        : atual);
      setAvisoIa("Sugestões da IA abaixo. Nada foi gravado: confira, ajuste e aplique só o que estiver certo.");
    } catch {
      setAvisoIa(AVISO_API_FORA);
    } finally {
      setLendoIa(false);
    }
  }

  // Prazo sugerido continua texto até a pessoa validar: só aplica se
  // estiver em formato de data reconhecido e for uma data de verdade.
  function prazoValido(valor: string): string | null {
    const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(valor.trim());
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor.trim());
    const [dia, mes, ano] = br
      ? [Number(br[1]), Number(br[2]), Number(br[3])]
      : iso ? [Number(iso[3]), Number(iso[2]), Number(iso[1])] : [0, 0, 0];
    if (!dia) return null;
    const data = new Date(Date.UTC(ano, mes - 1, dia));
    if (data.getUTCDate() !== dia || data.getUTCMonth() !== mes - 1) return null;
    return `${String(dia).padStart(2, "0")}/${String(mes).padStart(2, "0")}/${ano}`;
  }

  const camposConflito: CampoConflito[] = conflito
    ? ([
        ["Conta", "conta"], ["Título", "titulo"], ["Referência", "referencia"],
        ["Prazo", "prazo"], ["Exclusiva", "exclusiva"], ["Texto da RFQ", "texto"],
      ] as [string, keyof CamposRfq][])
        .filter(([, campo]) => camposDe(conflito.atual)[campo] !== conflito.original[campo])
        .map(([rotulo, campo]) => {
          const formatar = (valor: CamposRfq[typeof campo]) =>
            campo === "exclusiva"
              ? (valor ? "Sim" : "Não")
              : campo === "prazo"
                ? dataBR(String(valor))
                : String(valor);
          return {
            rotulo,
            atual: formatar(camposDe(conflito.atual)[campo]),
            meu: conflito.meus[campo] !== conflito.original[campo]
              ? formatar(conflito.meus[campo])
              : null,
            textoLongo: campo === "texto",
          };
        })
    : [];

  async function apagar(rfq: RfqBanco) {
    setConfirmandoApagar(null);
    try {
      const { status, corpo } = await pedirApi(`/api/rfqs/${rfq.id}`, "DELETE", {
        versao: rfq.versao,
      });
      setAvisoLista(
        status === 200
          ? "RFQ apagada. Administrador ou diretora pode recuperar na área de apagadas."
          : (corpo.erro ?? AVISO_API_FORA),
      );
    } catch {
      setAvisoLista(AVISO_API_FORA);
    }
    void carregar();
  }

  async function recuperar(rfq: RfqBanco) {
    try {
      const { status, corpo } = await pedirApi(`/api/rfqs/${rfq.id}/restaurar`, "POST", {});
      setAvisoLista(status === 200 ? "RFQ recuperada." : (corpo.erro ?? AVISO_API_FORA));
    } catch {
      setAvisoLista(AVISO_API_FORA);
    }
    void carregar();
  }

  async function share() {
    if (!compartilharGuard.current.tryAcquire()) return;
    try {
      // A análise da tela chega com atraso; compartilhar logo após digitar
      // precisa da avaliação atual do servidor, senão o card sai sem os
      // produtos e o clique repetido muda de assinatura e duplica.
      const { status, corpo } = await pedirApi<NonNullable<typeof avaliacao>>(
        "/api/rfq/avaliar",
        "POST",
        { conta: accountName, titulo: title, texto: text, exclusiva: exclusive },
      );
      if (status !== 200) {
        setNotice(corpo.erro ?? AVISO_API_FORA);
        return;
      }
      setAvaliacao(corpo);
      if (corpo.exclusividade.blocked) {
        setNotice("Exclusiva Frictape não vai para #cotacoes-rfq como caça: ela vive no Pipeline.");
        return;
      }
      const resultado = await compartilharCard(
        tentativaCompartilhar.current,
        "rfq",
        "#cotacoes-rfq",
        {
          conta: accountName,
          titulo: title,
          referencia: processRef,
          prazo: deadline,
          exclusiva: exclusive,
          produtos: corpo.exclusividade.productsToSave,
        },
      );
      setNotice(resultado.aviso);
    } catch {
      setNotice(AVISO_API_FORA);
    } finally {
      compartilharGuard.current.release();
    }
  }

  const podeApagar = (rfq: RfqBanco) =>
    permissoes?.apagar === "tudo" ||
    (permissoes?.apagar === "proprio" &&
      (rfq.criadoPorId === euId || autoresVinculados.includes(rfq.criadoPorId)));

  return (
    <main className="presentation-page rfq-page">
      <header className="top">
        <h1>RFQ <span>Intelligence</span></h1>
        <p>Humano caça a RFQ e traz para cá · RFQs compartilhadas com a equipe · exclusiva Frictape vive no Pipeline</p>
      </header>

      <article className="card rfq-real card-bottom-space">
        <span className="badge">
          {featuredOpen
            ? `EXEMPLO REAL · FONTE PÚBLICA ${FEATURED_RFQ.sourceCheckedLabel}`
            : `EXEMPLO REAL ENCERRADO · PRAZO ${FEATURED_RFQ.deadlineLabel}`}
        </span>
        <h3>{FEATURED_RFQ.accountName} via {FEATURED_RFQ.portal} — {FEATURED_RFQ.processRef}</h3>
        <p>
          {FEATURED_RFQ.title} ({FEATURED_RFQ.product}),{" "}
          {featuredOpen ? (
            <>prazo até <strong>{FEATURED_RFQ.deadlineLabel}</strong>.</>
          ) : (
            <>prazo encerrado em <strong>{FEATURED_RFQ.deadlineLabel}</strong>.</>
          )}
        </p>
      </article>

      <form className="rfq-layout" onSubmit={(e) => e.preventDefault()}>
        <section className="card rfq-form" aria-label="Dados da RFQ">
          <h2>{edicao ? "Editar RFQ" : "Nova RFQ"}</h2>
        <label>Conta<input value={accountName} onChange={(e) => setAccountName(e.target.value)} placeholder="Ex.: PRIO, Equinor Brasil, Petrobras" /></label>
        <label>Título da RFQ<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Iluminação industrial para área classificada" /></label>
        <label>Referência do processo<input value={processRef} onChange={(e) => setProcessRef(e.target.value)} placeholder="Ex.: 7004707427" /></label>
        <label>Prazo de submissão<input value={deadline} onChange={(e) => setDeadline(e.target.value)} placeholder="Ex.: 04/01/2027" /></label>
        <label>Texto da RFQ (cole o que você caçou)<textarea value={text} onChange={(e) => mudarTexto(e.target.value)} /></label>
        <label className="checkbox-label">
          <input type="checkbox" className="auto-width" checked={exclusive} onChange={(e) => setExclusive(e.target.checked)} />
          Proposta exclusiva/single-source Frictape (inbound)
        </label>
        </section>
        <aside className="card rfq-ia" aria-label="Leitura com IA">
          <div className="rfq-ia-head"><h2>Leitura com IA</h2>{sugestoesIa && <span className="badge">Não gravado</span>}</div>
          <div className="row-actions">
            <button
              type="button"
              className="btn primary"
              disabled={
                lendoIa || !text.trim() || estadoIa?.configurada !== true ||
                estadoIa.restantesHoje <= 0 || estadoIa.cotaEquipeAcabouHoje
              }
              onClick={() => void lerComIa()}
            >
              {lendoIa ? "Lendo com IA…" : "Ler com IA"}
            </button>
          </div>
          <p className="muted">
            Ao clicar, só o texto colado no campo da RFQ é enviado à Cloudflare (Workers AI) para sugerir título,
            referência, prazo e lacunas. Nada de margem, contatos ou dados da base vai no pedido, e
            nada é gravado sem você revisar e salvar.
            {!estadoIa &&
              " A leitura com IA ainda não foi confirmada pelo servidor; o botão fica desativado."}
            {estadoIa && !estadoIa.configurada &&
              " A leitura com IA não está configurada neste sistema; preencha à mão, como hoje."}
            {estadoIa?.configurada &&
              ` Restam ${estadoIa.restantesHoje} de ${estadoIa.leiturasPorDia} leituras suas hoje.`}
            {estadoIa?.configurada && (estadoIa.cotaEquipeAcabouHoje
              ? " A cota da equipe acabou hoje."
              : " A cota da equipe ainda não acabou hoje.")}
          </p>
          {avisoIa && <p className="warn">{avisoIa}</p>}
        {sugestoesIa && (
          <article className="rfq-suggestions">
            <h3>Sugestões da IA — confira antes de aplicar</h3>
            <label>Título sugerido
              <input
                value={sugestoesIa.titulo}
                onChange={(e) => setSugestoesIa({ ...sugestoesIa, titulo: e.target.value })}
              />
            </label>
            <div className="row-actions">
              <button type="button" className="btn" onClick={() => setTitle(sugestoesIa.titulo)}>
                Aplicar título
              </button>
            </div>
            <label>Referência sugerida
              <input
                value={sugestoesIa.referencia}
                onChange={(e) => setSugestoesIa({ ...sugestoesIa, referencia: e.target.value })}
              />
            </label>
            <div className="row-actions">
              <button type="button" className="btn" onClick={() => setProcessRef(sugestoesIa.referencia)}>
                Aplicar referência
              </button>
            </div>
            <label>Prazo sugerido (texto, confira e corrija)
              <input
                value={sugestoesIa.prazoTexto}
                onChange={(e) => setSugestoesIa({ ...sugestoesIa, prazoTexto: e.target.value })}
              />
            </label>
            {prazoValido(sugestoesIa.prazoTexto) ? (
              <div className="row-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={() => setDeadline(prazoValido(sugestoesIa.prazoTexto) ?? "")}
                >
                  Aplicar prazo
                </button>
              </div>
            ) : (
              <p className="muted">
                Prazo fora do formato de data: corrija para DD/MM/AAAA para poder aplicar. Nada foi descartado.
              </p>
            )}
            {sugestoesIa.lacunas.length > 0 && (
              <>
                <p><strong>Lacunas apontadas:</strong></p>
                <ul>
                  {sugestoesIa.lacunas.map((lacuna, indice) => (
                    <li key={indice}>{lacuna}</li>
                  ))}
                </ul>
              </>
            )}
          </article>
        )}
        </aside>
      </form>

      <article className="card card-top-space rfq-analysis">
        <h3>Análise assistiva</h3>
        <p className="muted">
          Produtos do portfólio detectados: {products.length ? products.join(", ") : "nenhum detectado — validar manualmente"}.
        </p>
        {modality && (
          <>
            <p><strong>Modalidade:</strong> {modality.label}</p>
            {modality.estrategiaMargem && (
              <p><strong>Estratégia de margem:</strong> {modality.estrategiaMargem}</p>
            )}
          </>
        )}
        {exclusivity.blocked && (
          <p className="ok">
            Regra dura aplicada: exclusiva Frictape fora da caça — destino é o Pipeline.{" "}
            <Link className="btn" href={pipelineHrefFromRfq({ accountName, title, exclusive: true })}>Levar ao Pipeline</Link>
          </p>
        )}
        {!exclusivity.blocked && exclusivity.warning && <p className="warn">{exclusivity.warning}</p>}
        {avaliacao?.contaBase && (
          <p className="muted">
            Conta na base do Radar: {avaliacao.contaBase.nome} (prioridade{" "}
            {avaliacao.contaBase.prioridade}) · maior aderência{" "}
            {avaliacao.contaBase.maiorAderencia ?? "—"} · oferta de abertura:{" "}
            {avaliacao.contaBase.ofertaAbertura ?? "—"} · próxima ação de
            lista: {avaliacao.contaBase.proximaAcao ?? "—"}
          </p>
        )}
        <p className="muted">Checklist: confirmar especificação e certificação exigidas; validar cadastro/qualificação no portal; confirmar contato comprador e especificador; não comprometer preço/prazo antes da fábrica.</p>
        {conflito && (
          <ConflitoItem
            resumo={`${conflito.atual.accountName} · ${conflito.atual.title} · ${conflito.atual.processRef || "sem referência"} · prazo ${conflito.atual.deadline || "a confirmar"} · alterada por ${conflito.atual.atualizadoPorNome} em ${quando(conflito.atual.atualizadoEm)}.`}
            campos={camposConflito}
            reaplicado={conflito.reaplicado}
            onReaplicar={reaplicar}
            desabilitado={salvando}
          />
        )}
        <div className="row-actions">
          <button type="button" className="btn primary" disabled={salvando} onClick={() => void save()}>
            {edicao ? "Salvar alterações" : "Salvar RFQ"}
          </button>
          {edicao && (
            <button type="button" className="btn" onClick={limparFormulario}>
              Cancelar edição
            </button>
          )}
          <button type="button" className="btn" onClick={() => void share()}>
            Enviar para #cotacoes-rfq
          </button>
        </div>
        {notice && <p className="ok">{notice}</p>}
      </article>

      <h2>RFQs da equipe</h2>
      <div className="row-actions">
        <button type="button" className="btn" onClick={() => void carregar(true)}>
          Atualizar
        </button>
      </div>
      <section className="account-list presentation-list rfq-list">
        {rfqs.map((rfq) => (
          <article className="card" key={rfq.id}>
            <strong>{rfq.title}</strong>
            <span className="muted">{rfq.accountName} · {rfq.processRef || "sem referência"} · prazo {rfq.deadline || "a confirmar"} · {rfq.products.join(", ") || "produto a validar"}</span>
            <span className="muted">{linhaAutoria(rfq)}</span>
            {rfq.cotacaoStatus && (
              <span className="muted">
                Cotação: {ROTULO_STATUS_COTACAO[rfq.cotacaoStatus as StatusCotacao] ?? rfq.cotacaoStatus}
              </span>
            )}
            <div className="row-actions">
              <button type="button" className="btn" onClick={() => pedirEditar(rfq)}>Editar</button>
              {["administrador", "diretora", "comercial"].includes(papel) && !rfq.exclusive && (
                <Link className="btn" href={`/cotacoes?origemTipo=rfq&origemId=${rfq.id}`}>
                  Pedir cotação
                </Link>
              )}
              <Link className="btn" href={pipelineHrefFromRfq({ accountName: rfq.accountName, title: rfq.title, exclusive: false })}>Levar ao Pipeline</Link>
              <Link
                className="btn"
                href={translatorHrefFromRfq({
                  accountName: rfq.accountName,
                  title: rfq.title,
                  processRef: rfq.processRef,
                  deadline: rfq.deadline,
                  products: rfq.products,
                })}
              >
                Preparar minuta
              </Link>
              {podeApagar(rfq) && confirmandoApagar !== rfq.id && (
                <button type="button" className="btn" onClick={() => setConfirmandoApagar(rfq.id)}>
                  Apagar
                </button>
              )}
              {pendenteEditar?.id === rfq.id && (
                <>
                  <span>Editar esta RFQ vai descartar o que está no formulário. Continuar?</span>
                  <button type="button" className="btn" onClick={() => void editar(rfq)}>
                    Descartar e editar
                  </button>
                  <button type="button" className="btn" onClick={() => setPendenteEditar(null)}>
                    Manter o que digitei
                  </button>
                </>
              )}
              {confirmandoApagar === rfq.id && (
                <>
                  <span>Apagar esta RFQ para toda a equipe?</span>
                  <button type="button" className="btn" onClick={() => void apagar(rfq)}>
                    Confirmar apagar
                  </button>
                  <button type="button" className="btn" onClick={() => setConfirmandoApagar(null)}>
                    Cancelar
                  </button>
                </>
              )}
            </div>
          </article>
        ))}
        {estadoLista === "carregando" && <p className="muted">Carregando RFQs…</p>}
        {estadoLista === "erro" && (
          <p className="muted">Não foi possível carregar as RFQs. Confira a conexão e toque em Atualizar.</p>
        )}
        {estadoLista === "ok" && rfqs.length === 0 && (
          <p className="muted">Nenhuma RFQ compartilhada ainda.</p>
        )}
      </section>

      <AvisoLista texto={avisoLista} onFechar={() => setAvisoLista("")} />
      {permissoes?.restaurar && apagadas.length > 0 && (
        <>
          <h2>RFQs apagadas</h2>
          <section className="account-list">
            {apagadas.map((rfq) => (
              <article className="card" key={rfq.id}>
                <strong>{rfq.title}</strong>
                <span className="muted">
                  {rfq.accountName} · apagada por {rfq.apagadoPorNome ?? "equipe"}
                  {rfq.apagadoEm ? ` em ${quando(rfq.apagadoEm)}` : ""}
                </span>
                <div className="row-actions">
                  <button type="button" className="btn" onClick={() => void recuperar(rfq)}>
                    Recuperar
                  </button>
                </div>
              </article>
            ))}
          </section>
        </>
      )}
    </main>
  );
}
