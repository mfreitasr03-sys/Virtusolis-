"use client";
import { useState } from "react";

export default function EntrarPage() {
  const [modo, setModo] = useState<"login" | "cadastro" | "esqueci">("login");
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [aviso, setAviso] = useState("");
  const token = typeof window !== "undefined"
    ? new URLSearchParams(window.location.search).get("redefinir") : null;

  async function enviar() {
    setAviso("");
    const caminho = token ? "/api/auth/redefinir-senha"
      : modo === "login" ? "/api/auth/login"
      : modo === "cadastro" ? "/api/auth/cadastro" : "/api/auth/esqueci-senha";
    const corpo = token ? { token, senha }
      : modo === "cadastro" ? { nome, email, senha }
      : modo === "login" ? { email, senha } : { email };
    const r = await fetch(caminho, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify(corpo),
    });
    const dados = (await r.json().catch(() => ({}))) as { erro?: string; aviso?: string; estado?: string };
    if (!r.ok) { setAviso(dados.erro ?? "Não foi possível concluir."); return; }
    if (dados.estado === "ok") { window.location.href = "/"; return; }
    setAviso(dados.aviso ?? "Pronto.");
    if (token) window.location.href = "/entrar";
  }

  return (
    <main className="aviso-shell">
      <h1>Virtusolis AI Hub</h1>
      <p className="muted">{token ? "Crie uma nova senha." : modo === "cadastro"
        ? "Cadastro só para e-mail @virtusolis. O administrador aprova e define seu papel."
        : "Entre com seu e-mail e senha."}</p>
      {!token && modo === "cadastro" && (
        <label>Nome<input value={nome} onChange={(e) => setNome(e.target.value)} autoComplete="name" /></label>
      )}
      {!token && (
        <label>E-mail<input value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="email" /></label>
      )}
      {modo !== "esqueci" && (
        <label>Senha<input value={senha} onChange={(e) => setSenha(e.target.value)} type="password"
          autoComplete={modo === "cadastro" || token ? "new-password" : "current-password"} /></label>
      )}
      {aviso && <p className="warn" role="status">{aviso}</p>}
      <button type="button" onClick={() => void enviar()}>
        {token ? "Redefinir senha" : modo === "login" ? "Entrar" : modo === "cadastro" ? "Criar cadastro" : "Pedir redefinição"}
      </button>
      {!token && (
        <p>
          <button type="button" onClick={() => setModo(modo === "login" ? "cadastro" : "login")}>
            {modo === "login" ? "Primeiro acesso? Criar cadastro" : "Já tenho cadastro"}
          </button>{" "}
          <button type="button" onClick={() => setModo("esqueci")}>Esqueci minha senha</button>
        </p>
      )}
    </main>
  );
}
