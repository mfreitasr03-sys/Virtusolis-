"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { CANAIS_PROCUREMENT, CHANNELS } from "../domain/workspace";

export interface PermissoesCasca {
  gerenciarPessoas?: boolean;
  importarBase?: boolean;
  backup?: boolean;
  gestao90?: boolean;
  cacador?: "comandar" | "ver" | "nenhum";
  cotacoes?: "comercial" | "compras" | "ambos" | "nenhum";
  feed?: boolean;
  inteligencia?: "admin" | "consulta" | "comercial" | "nenhum";
  frictape?: boolean;
}

interface ItemMenu {
  href: string;
  rotulo: string;
  rotuloCurto?: string;
  nomeAcessivel?: string;
  icone: string;
  principal?: number;
  selo?: string;
}

const ITENS: ItemMenu[] = [
  { href: "/", rotulo: "Dashboard", rotuloCurto: "Início", icone: "▦", principal: 1 },
  { href: "/cacador", rotulo: "Caçador de RFQs", nomeAcessivel: "Caçador de RFQs, agente", icone: "◎", selo: "Agente" },
  { href: "/rfq", rotulo: "RFQ Intelligence", rotuloCurto: "RFQ", icone: "▤", principal: 3 },
  { href: "/radar", rotulo: "BD Radar", rotuloCurto: "Radar", icone: "⌁", principal: 2 },
  { href: "/tradutor", rotulo: "Technical Translator", icone: "文" },
  { href: "/pipeline", rotulo: "Pipeline Intelligence", rotuloCurto: "Pipeline", icone: "▥", principal: 4 },
  { href: "/conhecimento", rotulo: "Technical Knowledge", icone: "▧" },
  { href: "/cotacoes", rotulo: "Cotações", icone: "⇄" },
  { href: "/feed-offshore", rotulo: "Feed Offshore", rotuloCurto: "Feed", icone: "◉" },
  { href: "/inteligencia-offshore", rotulo: "Inteligência Offshore", rotuloCurto: "Offshore", icone: "◈" },
  { href: "/especialista-frictape", rotulo: "Especialista Frictape", rotuloCurto: "Frictape", icone: "⬡" },
  { href: "/workspace", rotulo: "Workspace", icone: "◩" },
];

function LinkMenu({
  item,
  ativo,
  aoNavegar,
}: {
  item: ItemMenu;
  ativo: boolean;
  aoNavegar: () => void;
}) {
  return (
    <Link
      href={item.href}
      aria-label={item.nomeAcessivel ?? item.rotulo}
      aria-current={ativo ? "page" : undefined}
      className={`nav-link${ativo ? " active" : ""}${item.principal ? ` nav-principal nav-principal-${item.principal}` : " nav-secundario"}`}
      onClick={aoNavegar}
    >
      <span className="nav-icone" aria-hidden="true">{item.icone}</span>
      <span className="nav-rotulo" aria-hidden="true">
        <span className="nav-rotulo-longo">{item.rotulo}</span>
        {item.rotuloCurto && <span className="nav-rotulo-curto">{item.rotuloCurto}</span>}
      </span>
      {item.selo && <span className="nav-selo">{item.selo}</span>}
    </Link>
  );
}

function NavConteudo({
  nome,
  papel,
  papelCodigo,
  permissoes,
}: {
  nome?: string;
  papel?: string;
  papelCodigo?: string;
  permissoes?: PermissoesCasca;
}) {
  const pathname = usePathname();
  // Sem useSearchParams: o menu não pode sumir atrás de um Suspense na
  // exportação estática. O canal só destaca o item atual do Workspace e
  // o menu só monta no cliente, depois da sessão confirmada.
  const canal = typeof window === "undefined"
    ? null
    : new URLSearchParams(window.location.search).get("canal");
  const restrito = papelCodigo === "procurement";
  const canais = restrito ? CANAIS_PROCUREMENT : CHANNELS;
  const canalAtual = canal && (canais as readonly string[]).includes(canal) ? canal : canais[0];
  const itens = (restrito
    ? ITENS.filter(
        (item) =>
          item.href === "/cotacoes" ||
          item.href === "/workspace" ||
          item.href === "/conhecimento" ||
          item.href === "/especialista-frictape",
      )
    : ITENS
  ).filter((item) => item.href !== "/cotacoes" || (permissoes?.cotacoes && permissoes.cotacoes !== "nenhum"))
    .filter((item) => item.href !== "/feed-offshore" || permissoes?.feed)
    .filter((item) => item.href !== "/inteligencia-offshore" || (permissoes?.inteligencia && permissoes.inteligencia !== "nenhum"))
    .filter((item) => item.href !== "/especialista-frictape" || permissoes?.frictape);
  const [maisAberto, setMaisAberto] = useState(false);
  const [ultimoPathname, setUltimoPathname] = useState(pathname);
  if (pathname !== ultimoPathname) {
    setUltimoPathname(pathname);
    setMaisAberto(false);
  }

  const fecharMais = () => setMaisAberto(false);

  useEffect(() => {
    if (!maisAberto) return;
    const aoTeclar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") setMaisAberto(false);
    };
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [maisAberto]);

  return (
    <>
      {maisAberto && <div className="nav-fundo" aria-hidden="true" onClick={fecharMais} />}
      <nav
      id="menu-modulos"
      className={`nav${maisAberto ? " aberto" : ""}`}
      aria-label="Módulos"
      onKeyDown={(evento) => {
        if (evento.key === "Escape") fecharMais();
      }}
    >
      <Link
        href={restrito ? `/workspace?canal=${encodeURIComponent(canais[0])}` : "/"}
        className="marca"
        aria-label={restrito ? "Virtusolis AI Hub, Workspace" : "Virtusolis AI Hub, Dashboard"}
        onClick={fecharMais}
      >
        <span className="marca-simbolo" aria-hidden="true">V</span>
        <span>
          <strong>Virtusolis</strong>
          <small>AI Hub &amp; Workspace</small>
        </span>
      </Link>

      {itens.filter((item) => item.href !== "/cacador" || permissoes?.cacador === "comandar" || permissoes?.cacador === "ver").map((item) => (
        <div key={item.href} className="nav-grupo">
          <LinkMenu
            item={item}
            ativo={pathname === item.href}
            aoNavegar={fecharMais}
          />
          {item.href === "/workspace" && (
            <div className="nav-canais" role="group" aria-label="Canais do Workspace">
              {canais.map((canal) => (
                <Link
                  key={canal}
                  href={`/workspace?canal=${encodeURIComponent(canal)}`}
                  className={`nav-canal${pathname === "/workspace" && canalAtual === canal ? " active" : ""}`}
                  aria-current={pathname === "/workspace" && canalAtual === canal ? "true" : undefined}
                  onClick={fecharMais}
                >
                  {canal}
                </Link>
              ))}
            </div>
          )}
        </div>
      ))}

      {!restrito && permissoes?.gestao90 && (
        <LinkMenu
          item={{ href: "/gestao-90-dias", rotulo: "Gestão 90 dias", icone: "◎" }}
          ativo={pathname === "/gestao-90-dias"}
          aoNavegar={fecharMais}
        />
      )}
      {!restrito && permissoes?.gerenciarPessoas && (
        <LinkMenu
          item={{ href: "/pessoas", rotulo: "Pessoas", nomeAcessivel: "Pessoas e papéis", icone: "♟" }}
          ativo={pathname === "/pessoas"}
          aoNavegar={fecharMais}
        />
      )}
      {!restrito && permissoes?.importarBase && (
        <LinkMenu
          item={{ href: "/radar#importar-base", rotulo: "Importar base", icone: "⇪" }}
          ativo={false}
          aoNavegar={fecharMais}
        />
      )}
      {!restrito && permissoes?.backup && (
        <LinkMenu
          item={{ href: "/backup", rotulo: "Backup", icone: "▣" }}
          ativo={pathname === "/backup"}
          aoNavegar={fecharMais}
        />
      )}

      <button
        type="button"
        className={`nav-mais-botao${maisAberto ? " active" : ""}`}
        aria-expanded={maisAberto}
        aria-controls="menu-modulos"
        onClick={() => setMaisAberto((aberto) => !aberto)}
      >
        <span className="nav-icone" aria-hidden="true">•••</span>
        <span>Mais</span>
      </button>

      {(nome || papel) && (
        <div className="nav-usuario">
          <span className="nav-usuario-avatar" aria-hidden="true">
            {(nome ?? papel ?? "V").slice(0, 1).toUpperCase()}
          </span>
          <span>
            <strong>{nome ?? papel}</strong>
            <small>{papel ? `${papel} · acesso protegido` : "Acesso protegido"}</small>
          </span>
        </div>
      )}
      </nav>
    </>
  );
}

export function Nav(props: {
  nome?: string;
  papel?: string;
  papelCodigo?: string;
  permissoes?: PermissoesCasca;
}) {
  return <NavConteudo {...props} />;
}
