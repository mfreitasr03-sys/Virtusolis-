"use client";

/**
 * Painel de conflito: mostra todos os campos que a outra pessoa mudou,
 * com o valor atual. Campo que as duas pessoas mudaram fica destacado
 * com os dois valores, antes e depois de reaplicar.
 */

export interface CampoConflito {
  rotulo: string;
  atual: string;
  meu: string | null;
  textoLongo?: boolean;
}

function Valor({ texto, longo }: { texto: string; longo?: boolean }) {
  if (!longo || texto.length <= 160) return <>{texto || "(vazio)"}</>;
  return (
    <>
      {texto.slice(0, 160)}…{" "}
      <details>
        <summary>ver inteiro</summary>
        <span style={{ whiteSpace: "pre-wrap" }}>{texto}</span>
      </details>
    </>
  );
}

export function ConflitoItem({
  resumo,
  campos,
  reaplicado,
  onReaplicar,
  desabilitado = false,
}: {
  resumo: string;
  campos: CampoConflito[];
  reaplicado: boolean;
  onReaplicar: () => void;
  desabilitado?: boolean;
}) {
  return (
    <div>
      <p className="warn">Versão atual no servidor: {resumo}</p>
      <p>Campos alterados pela outra pessoa:</p>
      <ul>
        {campos.map((campo) => (
          <li key={campo.rotulo} className={campo.meu !== null ? "warn" : undefined}>
            <strong>{campo.rotulo}:</strong>{" "}
            <Valor texto={campo.atual} longo={campo.textoLongo} />
            {campo.meu !== null && (
              <>
                {" "}· você também mudou este campo, para:{" "}
                <Valor texto={campo.meu} longo={campo.textoLongo} />
              </>
            )}
          </li>
        ))}
        {campos.length === 0 && <li>Nenhum campo visível mudou; só a versão.</li>}
      </ul>
      {!reaplicado && (
        <div className="row-actions">
          <button type="button" className="btn" disabled={desabilitado} onClick={onReaplicar}>
            Reaplicar minhas mudanças
          </button>
        </div>
      )}
    </div>
  );
}
