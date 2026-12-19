"use client";

import { useEffect, useRef, useState } from "react";
import { converterPlanilhaRadar } from "../domain/planilhaRadar";
import {
  cancelarImportacaoRadar,
  confirmarImportacaoRadar,
  prepararImportacaoRadar,
  TIPOS_RADAR_CLIENTE,
  type ConferenciaRadar,
  type TipoRadarCliente,
} from "./importarRadar";
import { createSubmitGuard } from "./submitGuard";

const ROTULO_TIPO: Record<TipoRadarCliente, string> = {
  contas: "Contas",
  contatos: "Contatos",
  ofertas: "Ofertas",
};

/**
 * Importação da planilha oficial pelo administrador. A planilha é lida e
 * convertida neste navegador; ao servidor vão só os campos permitidos
 * (contato sem LinkedIn, e-mail ou telefone), em partes, para a
 * conferência antes de gravar. A biblioteca de leitura de planilha só é
 * carregada quando o arquivo é escolhido.
 */
export function ImportarBaseSection({ aoConcluir }: { aoConcluir: () => void }) {
  const [notice, setNotice] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [importacaoId, setImportacaoId] = useState("");
  const [conferencia, setConferencia] = useState<ConferenciaRadar | null>(null);
  const [confirmacaoExtra, setConfirmacaoExtra] = useState(false);
  const [confirmacaoRemocao, setConfirmacaoRemocao] = useState(false);
  const trava = useRef(createSubmitGuard());
  const arquivoRef = useRef<HTMLInputElement>(null);
  const secaoRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (window.location.hash === "#importar-base") {
      secaoRef.current?.scrollIntoView();
    }
  }, []);

  async function escolherArquivo(arquivo: File | undefined) {
    if (!arquivo || !trava.current.tryAcquire()) return;
    setOcupado(true);
    setConferencia(null);
    setImportacaoId("");
    setConfirmacaoExtra(false);
    setConfirmacaoRemocao(false);
    try {
      const { default: readXlsxFile } = await import("read-excel-file/browser");
      const abasLidas = await readXlsxFile(arquivo);
      const abas = Object.fromEntries(
        abasLidas.map((aba) => [aba.sheet, aba.data]),
      );
      const convertido = converterPlanilhaRadar(abas);
      if (!convertido.ok) {
        setNotice(convertido.erro);
        return;
      }
      const preparada = await prepararImportacaoRadar(convertido.base, (parte, total) =>
        setNotice(`Enviando a planilha para conferência: parte ${parte} de ${total}…`),
      );
      if ("aviso" in preparada) {
        setNotice(preparada.aviso);
        return;
      }
      setImportacaoId(preparada.importacaoId);
      setConferencia(preparada.conferencia);
      const ignorados = convertido.contatosIgnorados > 0
        ? ` ${convertido.contatosIgnorados} linha(s) de contato sem cargo ou papel ficaram fora, como marcador de "a mapear".`
        : "";
      setNotice(
        (preparada.conferencia.invalidos > 0
          ? "Conferência pronta: a planilha tem itens inválidos e a importação está bloqueada. Nada foi gravado."
          : "Conferência pronta. Confira os totais e confirme para atualizar a base; nada foi gravado ainda.") +
          ignorados,
      );
    } catch {
      setNotice(
        "Não foi possível ler esta planilha. Confira se é o arquivo .xlsx oficial e tente de novo; nada foi gravado.",
      );
    } finally {
      trava.current.release();
      setOcupado(false);
    }
  }

  async function confirmar() {
    if (!importacaoId || !trava.current.tryAcquire()) return;
    setOcupado(true);
    try {
      const resultado = await confirmarImportacaoRadar(
        importacaoId, confirmacaoExtra, confirmacaoRemocao,
      );
      setNotice(resultado.aviso);
      if (resultado.ok) {
        setConferencia(null);
        setImportacaoId("");
        aoConcluir();
      }
    } catch {
      setNotice(
        "Não foi possível falar com o servidor. Se a resposta se perdeu, toque em confirmar de novo: repetir não duplica.",
      );
    } finally {
      trava.current.release();
      setOcupado(false);
    }
  }

  async function cancelar() {
    if (!importacaoId || !trava.current.tryAcquire()) return;
    setOcupado(true);
    try {
      const resultado = await cancelarImportacaoRadar(importacaoId);
      setNotice(resultado.aviso);
      if (resultado.ok) {
        setConferencia(null);
        setImportacaoId("");
      }
    } catch {
      setNotice("Não foi possível falar com o servidor.");
    } finally {
      trava.current.release();
      setOcupado(false);
    }
  }

  return (
    <section ref={secaoRef} id="importar-base" className="card card-bottom-space" aria-label="Importar base do Radar">
      <h2>Base do Radar</h2>
      <p className="muted">
        Só o administrador carrega e atualiza a base, a partir da planilha
        oficial (.xlsx). A planilha é convertida neste navegador e só os
        campos permitidos vão ao servidor: contato entra só com nome, cargo
        e papel no ciclo de compra, sem LinkedIn, e-mail ou telefone.
      </p>
      <p className="muted">
        O identificador de cada conta e contato vem do nome, porque a
        planilha não tem id: conta ou contato renomeado aparece na
        conferência como removido + novo. Quem sai da planilha fica
        inativo e some do Radar; se voltar, é reativado sem duplicar.
      </p>
      <p className="row-actions">
        <button
          type="button"
          className="btn primary"
          disabled={ocupado}
          onClick={() => arquivoRef.current?.click()}
        >
          Escolher planilha oficial
        </button>
        <input
          ref={arquivoRef}
          type="file"
          accept=".xlsx"
          hidden
          aria-label="Planilha oficial da base do Radar"
          onChange={(evento) => {
            void escolherArquivo(evento.target.files?.[0]);
            evento.target.value = "";
          }}
        />
      </p>
      {notice && <p className="muted" role="status">{notice}</p>}
      {conferencia && (
        <div>
          <h3>Conferência da importação</h3>
          <ul>
            {TIPOS_RADAR_CLIENTE.map((tipo) => {
              const totais = conferencia.totais[tipo];
              return (
                <li key={tipo}>
                  {ROTULO_TIPO[tipo]}: {totais.total} na planilha ·{" "}
                  {totais.novos} novos · {totais.alterados} alterados ·{" "}
                  {totais.reativados} reativados · {totais.removidos} removidos
                  (ficam inativos) · {totais.iguais} iguais
                </li>
              );
            })}
          </ul>
          {conferencia.invalidos > 0 && (
            <p className="warn">
              {conferencia.invalidos} item(ns) inválido(s): a importação está
              bloqueada e nada será gravado.
            </p>
          )}
          {conferencia.problemas?.map((problema) => (
            <p className="warn" key={problema}>{problema}</p>
          ))}
          {conferencia.exigeConfirmacaoRemocao && (
            <div>
              <p className="warn">
                <strong>
                  Atenção: esta importação remove {conferencia.contasRemovidas}{" "}
                  de {conferencia.contasAtivasAntes} contas ativas (
                  {String(conferencia.percentualContasRemovidas).replace(".", ",")}
                  %), mais de 20% da base.
                </strong>{" "}
                Confira se a planilha está certa antes de confirmar.
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={confirmacaoRemocao}
                  onChange={(evento) => setConfirmacaoRemocao(evento.target.checked)}
                />{" "}
                Entendo que {conferencia.contasRemovidas} conta(s) sairão da
                base e ficarão inativas.
              </label>
            </div>
          )}
          <p className="muted">
            Só as linhas que mudaram serão gravadas. Estimativa:{" "}
            {conferencia.estimativaLinhasGravadas.toLocaleString("pt-BR")}{" "}
            linhas gravadas, contando índices.
          </p>
          {conferencia.exigeConfirmacaoExtra && (
            <label>
              <input
                type="checkbox"
                checked={confirmacaoExtra}
                onChange={(evento) => setConfirmacaoExtra(evento.target.checked)}
              />{" "}
              Entendo que esta importação pode passar do limite diário de
              gravações e parar o sistema até 00:00 UTC.
            </label>
          )}
          <p className="row-actions">
            <button
              type="button"
              className="btn primary"
              disabled={
                ocupado || conferencia.invalidos > 0 ||
                (conferencia.exigeConfirmacaoExtra && !confirmacaoExtra) ||
                (conferencia.exigeConfirmacaoRemocao && !confirmacaoRemocao)
              }
              onClick={() => void confirmar()}
            >
              Confirmar importação
            </button>
            <button
              type="button"
              className="btn"
              disabled={ocupado}
              onClick={() => void cancelar()}
            >
              Cancelar
            </button>
          </p>
        </div>
      )}
    </section>
  );
}
