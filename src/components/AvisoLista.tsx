"use client";

/**
 * Resultado ou erro de ação da lista aparece onde a pessoa está,
 * mesmo quando o card some (apagar, recuperar): aviso fixo no rodapé
 * da área visível, com botão para fechar.
 */
export function AvisoLista({
  texto,
  onFechar,
}: {
  texto: string;
  onFechar: () => void;
}) {
  if (!texto) return null;
  return (
    <div className="aviso-lista" role="status">
      <span>{texto}</span>
      <button type="button" className="btn" onClick={onFechar}>
        Fechar
      </button>
    </div>
  );
}
