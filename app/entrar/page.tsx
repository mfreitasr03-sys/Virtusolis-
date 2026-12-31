"use client";
import { useEffect, useState } from "react";

export default function EntrarPage() {
  const [modo, setModo] = useState<"login" | "cadastro" | "esqueci" | "totp">("login");
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [segredo, setSegredo] = useState("");
  const [aviso, setAviso] = useState("");
  const [desafio, setDesafio] = useState("");
  const [codigo, setCodigo] = useState("");
  const [otpauth, setOtpauth] = useState("");
  const [segredoManual, setSegredoManual] = useState("");
  const [qr, setQr] = useState("");
  const [recuperacao, setRecuperacao] = useState<string[]>([]);
  const parametros = typeof window !== "undefined"
    ? new URLSearchParams(window.location.search) : null;
  const token = parametros?.get("redefinir") ?? null;
  // Campo do primeiro administrador não fica exposto a qualquer visitante:
  // só aparece no endereço de instalação (?primeiro-admin=1).
  const primeiroAdmin = parametros?.get("primeiro-admin") === "1";

  useEffect(() => {
    if (!otpauth) return;
    void import("qrcode").then((m) => m.toDataURL(otpauth, { width: 240 })).then(setQr).catch(() => setQr(""));
  }, [otpauth]);

  async function enviar() {
    setAviso("");
    const caminho = token ? "/api/auth/redefinir-senha"
      : modo === "totp" ? "/api/auth/totp"
      : modo === "login" ? "/api/auth/login"
      : modo === "cadastro" ? "/api/auth/cadastro" : "/api/auth/esqueci-senha";
    const corpo = token ? { token, senha }
      : modo === "totp" ? { desafio, codigo }
      : modo === "cadastro" ? { nome, email, senha, ...(segredo ? { segredoPrimeiroAdmin: segredo } : {}) }
      : modo === "login" ? { email, senha } : { email };
    const r = await fetch(caminho, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify(corpo),
    });
    const dados = (await r.json().catch(() => ({}))) as {
      erro?: string; aviso?: string; estado?: string; desafio?: string;
      otpauth?: string; segredoManual?: string; codigosRecuperacao?: string[]; desafioExpirado?: boolean;
    };
    if (!r.ok) {
      setAviso(dados.erro ?? "Não foi possível concluir.");
      if (dados.desafioExpirado) { setModo("login"); setDesafio(""); setOtpauth(""); setCodigo(""); }
      return;
    }
    if (dados.estado === "totp" || dados.estado === "totp-cadastro") {
      setDesafio(dados.desafio ?? "");
      setOtpauth(dados.otpauth ?? "");
      setSegredoManual(dados.segredoManual ?? "");
      setCodigo("");
      setModo("totp");
      setAviso(dados.aviso ?? "");
      return;
    }
    if (dados.estado === "ok") {
      if (dados.codigosRecuperacao?.length) {
        setRecuperacao(dados.codigosRecuperacao);
        setAviso("Guarde os códigos de recuperação. Cada um vale uma vez e eles não aparecem de novo.");
        return;
      }
      window.location.href = "/";
      return;
    }
    setAviso(dados.aviso ?? "Pronto.");
    if (token) window.location.href = "/entrar";
  }

  if (recuperacao.length > 0) {
    return (
      <main className="aviso-shell">
        <h1>Virtusolis AI Hub</h1>
        <p className="warn" role="status">{aviso}</p>
        <ul>{recuperacao.map((c) => <li key={c}><code>{c}</code></li>)}</ul>
        <button type="button" onClick={() => { window.location.href = "/"; }}>Guardei, entrar</button>
      </main>
    );
  }

  return (
    <main className="aviso-shell">
      <h1>Virtusolis AI Hub</h1>
      <p className="muted">{token ? "Crie uma nova senha."
        : modo === "totp" ? (otpauth
          ? "Escaneie o QR code no aplicativo autenticador e informe o código de 6 dígitos."
          : "Informe o código de 6 dígitos do aplicativo autenticador, ou um código de recuperação.")
        : modo === "cadastro" ? "Conta só para e-mail @virtusolis."
        : "Entre com seu e-mail e senha."}</p>
      {modo === "totp" && otpauth && (
        <>
          {qr ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={qr} alt="QR code para o aplicativo autenticador" width={240} height={240} /> : null}
          <p>Sem câmera? Digite esta chave no aplicativo: <code>{segredoManual}</code></p>
        </>
      )}
      {!token && modo === "cadastro" && (
        <label>Nome<input value={nome} onChange={(e) => setNome(e.target.value)} autoComplete="name" /></label>
      )}
      {!token && modo !== "totp" && (
        <label>E-mail<input value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="email" /></label>
      )}
      {modo !== "esqueci" && modo !== "totp" && (
        <label>Senha<input value={senha} onChange={(e) => setSenha(e.target.value)} type="password"
          autoComplete={modo === "cadastro" || token ? "new-password" : "current-password"} /></label>
      )}
      {modo === "totp" && (
        <label>Código<input value={codigo} onChange={(e) => setCodigo(e.target.value)}
          autoComplete="one-time-code" inputMode="text" /></label>
      )}
      {!token && modo === "cadastro" && primeiroAdmin && (
        <label>Segredo do primeiro administrador (só se for o seu caso)<input value={segredo} onChange={(e) => setSegredo(e.target.value)} type="password" autoComplete="off" /></label>
      )}
      {aviso && <p className="warn" role="status">{aviso}</p>}
      <button type="button" onClick={() => void enviar()}>
        {token ? "Redefinir senha" : modo === "totp" ? "Confirmar código"
          : modo === "login" ? "Entrar" : modo === "cadastro" ? "Criar conta" : "Pedir redefinição"}
      </button>
      {!token && modo !== "totp" && (
        <p>
          <button type="button" onClick={() => setModo(modo === "login" ? "cadastro" : "login")}>
            {modo === "login" ? "Primeiro acesso? Criar conta" : "Já tenho conta"}
          </button>{" "}
          <button type="button" onClick={() => setModo("esqueci")}>Esqueci minha senha</button>
        </p>
      )}
    </main>
  );
}
