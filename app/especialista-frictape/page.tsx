"use client";

import { useCallback, useEffect, useState } from "react";

interface Documento {
  id: string; produto: string; titulo: string; revisao: string;
  data_doc: string; classificacao: string; fonte: string; ativo: number;
}
const PRODUTOS = ["Landing Net", "Perimeter Net", "Circle & H Netlight"];

// Extração mínima de texto do PDF no navegador: infla os streams e lê
// os textos Tj/TJ em ordem, uma página por stream com texto. PDF só com
// imagem não extrai e o envio é recusado com aviso, sem gravar nada.
async function extrairPaginas(arquivo: File) {
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  const bruto = new TextDecoder("latin1").decode(bytes);
  const paginas: { pagina: number; texto: string }[] = [];
  const streams = [...bruto.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)];
  for (const stream of streams) {
    let conteudo = stream[1];
    try {
      const dados = Uint8Array.from(conteudo, (c) => c.charCodeAt(0) & 0xff);
      const fluxo = new Blob([dados]).stream()
        .pipeThrough(new DecompressionStream("deflate"));
      conteudo = await new Response(fluxo).text();
    } catch { /* stream sem compressão segue como está */ }
    const textos = [...conteudo.matchAll(/\((?:\\.|[^()\\])*\)\s*(?:Tj|TJ)/g)]
      .map((m) => m[0].slice(1, m[0].lastIndexOf(")")).replace(/\\([()\\])/g, "$1"));
    const texto = textos.join(" ").replace(/\s+/g, " ").trim();
    if (texto.length >= 30) paginas.push({ pagina: paginas.length + 1, texto });
  }
  return paginas;
}

function paraBase64(arquivo: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result).split(",")[1] ?? "");
    leitor.onerror = () => reject(new Error("leitura"));
    leitor.readAsDataURL(arquivo);
  });
}

export default function EspecialistaFrictapePage() {
  const [documentos, setDocumentos] = useState<Documento[]>([]);
  const [administrador, setAdministrador] = useState(false);
  const [cotaAcabou, setCotaAcabou] = useState(false);
  const [produto, setProduto] = useState("");
  const [pergunta, setPergunta] = useState("");
  const [resposta, setResposta] = useState("");
  const [aviso, setAviso] = useState("");
  const [form, setForm] = useState({
    produto: PRODUTOS[0], titulo: "", revisao: "", dataDoc: "",
    classificacao: "publico", fonte: "", substituiId: "",
  });
  const [arquivo, setArquivo] = useState<File | null>(null);

  const carregar = useCallback(async () => {
    const r = await fetch("/api/especialista-frictape");
    const corpo = await r.json().catch(() => ({}));
    if (!r.ok) { setAviso(corpo.erro ?? "Sem acesso."); return; }
    setDocumentos(corpo.documentos ?? []);
    setAdministrador(Boolean(corpo.administrador));
    setCotaAcabou(Boolean(corpo.cotaAcabouHoje));
  }, []);
  useEffect(() => {
    fetch("/api/especialista-frictape").then(async (r) => {
      const corpo = await r.json().catch(() => ({}));
      if (!r.ok) { setAviso(corpo.erro ?? "Sem acesso."); return; }
      setDocumentos(corpo.documentos ?? []);
      setAdministrador(Boolean(corpo.administrador));
      setCotaAcabou(Boolean(corpo.cotaAcabouHoje));
    }).catch(() => setAviso("Falha ao carregar."));
  }, []);

  async function perguntar(e: React.FormEvent) {
    e.preventDefault();
    setResposta("Consultando a documentação…");
    const r = await fetch("/api/especialista-frictape/perguntar", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ pergunta, produto }),
    });
    const corpo = await r.json().catch(() => ({}));
    setResposta(r.ok ? corpo.resposta : corpo.erro ?? "Falha ao consultar.");
    if (r.status === 429) setCotaAcabou(true);
  }

  async function enviarDocumento(e: React.FormEvent) {
    e.preventDefault();
    if (!arquivo) { setAviso("Escolha o PDF."); return; }
    setAviso("Extraindo texto e gravando no D1…");
    const paginas = await extrairPaginas(arquivo);
    if (!paginas.length) {
      setAviso("Não consegui extrair texto deste PDF. Nada foi gravado.");
      return;
    }
    const r = await fetch("/api/especialista-frictape/documentos", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...form, paginas, pdfBase64: await paraBase64(arquivo) }),
    });
    const corpo = await r.json().catch(() => ({}));
    setAviso(r.ok ? corpo.aviso : corpo.erro ?? "Falha ao gravar.");
    if (r.ok) void carregar();
  }

  async function desativar(id: string) {
    const r = await fetch(`/api/especialista-frictape/documentos/${id}/desativar`, {
      method: "POST", headers: { "content-type": "application/json" }, body: "{}",
    });
    const corpo = await r.json().catch(() => ({}));
    setAviso(r.ok ? corpo.aviso : corpo.erro ?? "Falha.");
    if (r.ok) void carregar();
  }

  return (
    <main>
      <header className="top">
        <h1>Especialista <span>Frictape</span></h1>
        <p>Landing Net, Perimeter Net e Circle &amp; H Netlight</p>
      </header>
      <p className="card"><strong>Base atual: apenas documentação pública</strong></p>
      {cotaAcabou && <p className="card">A cota gratuita de hoje acabou. Ela renova amanhã.</p>}
      {aviso && <p role="status">{aviso}</p>}

      <form className="stack" onSubmit={perguntar}>
        <label>Produto
          <select value={produto} onChange={(e) => setProduto(e.target.value)}>
            <option value="">Detectar pela pergunta</option>
            {PRODUTOS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <label>Pergunta em português
          <input value={pergunta} onChange={(e) => setPergunta(e.target.value)}
            placeholder="Ex.: qual o material da Perimeter Net?" required />
        </label>
        <button type="submit" className="btn primary">Perguntar</button>
      </form>
      {resposta && <article className="card card-top-space-lg"><p style={{ whiteSpace: "pre-wrap" }}>{resposta}</p></article>}

      <h2 className="card-top-space-lg">Documentos na base</h2>
      {documentos.length === 0 && <p>Nenhum documento público enviado ainda.</p>}
      {documentos.map((d) => (
        <article className="card" key={d.id}>
          <strong>{d.titulo}</strong>
          <p>{d.produto} · revisão {d.revisao} · data {d.data_doc} · {d.classificacao}
            {d.ativo ? "" : " · desativado"}</p>
          {d.fonte && <p className="muted">{d.fonte}</p>}
          {administrador && d.ativo === 1 && (
            <button type="button" className="btn" onClick={() => void desativar(d.id)}>
              Desativar
            </button>
          )}
        </article>
      ))}

      {administrador && (
        <form className="stack card-top-space-lg" onSubmit={enviarDocumento}>
          <h2>Enviar PDF (administrador)</h2>
          <label>Produto
            <select value={form.produto}
              onChange={(e) => setForm({ ...form, produto: e.target.value })}>
              {PRODUTOS.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
          <label>Título<input value={form.titulo} required
            onChange={(e) => setForm({ ...form, titulo: e.target.value })} /></label>
          <label>Revisão<input value={form.revisao} placeholder="não informada, se não constar"
            onChange={(e) => setForm({ ...form, revisao: e.target.value })} /></label>
          <label>Data<input value={form.dataDoc} placeholder="não informada, se não constar"
            onChange={(e) => setForm({ ...form, dataDoc: e.target.value })} /></label>
          <label>Classificação
            <select value={form.classificacao}
              onChange={(e) => setForm({ ...form, classificacao: e.target.value })}>
              <option value="publico">público</option>
              <option value="restrito">restrito (guardado, fora da busca nesta fase)</option>
            </select>
          </label>
          <label>Fonte<input value={form.fonte}
            onChange={(e) => setForm({ ...form, fonte: e.target.value })} /></label>
          <label>Substitui documento (opcional)
            <select value={form.substituiId}
              onChange={(e) => setForm({ ...form, substituiId: e.target.value })}>
              <option value="">Nenhum</option>
              {documentos.filter((d) => d.ativo === 1).map((d) => (
                <option key={d.id} value={d.id}>{d.titulo}</option>
              ))}
            </select>
          </label>
          <label>PDF<input type="file" accept="application/pdf"
            onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} required /></label>
          <button type="submit" className="btn primary">Gravar no D1</button>
        </form>
      )}
    </main>
  );
}
