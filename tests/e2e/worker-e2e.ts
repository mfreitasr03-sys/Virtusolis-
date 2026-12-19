/**
 * Entrada do Worker para uso local (npm run start e teste de
 * navegador): injeta um binding AI simulado no lugar do binding real,
 * porque no wrangler 4 o binding AI acessa a Cloudflare real mesmo
 * com --local. Nenhum uso local chama o Workers AI de verdade nem
 * gasta cota. O código publicado continua sendo worker/index.ts, sem
 * atalho nenhum.
 */
import worker from "../../worker/index";

const aiSimulado = {
  async run(_modelo: string, entrada: Record<string, unknown>) {
    const mensagens = entrada.messages as { content?: unknown }[] | undefined;
    const texto = String(mensagens?.[1]?.content ?? "");
    return {
      response: {
        titulo: "Iluminação sugerida pela IA",
        referencia: "7004/2027",
        prazoTexto: "início de janeiro, a confirmar",
        lacunas: texto.includes("HTML-EXEMPLO")
          ? ["<script>alert(1)</script>"]
          : ["Quantidade não informada"],
        campoExtra: "descartar",
      },
      usage: { neurons: 42.5 },
    };
  },
};

const workerE2e = {
  fetch(request: Request, env: Record<string, unknown>, ctx?: unknown) {
    return worker.fetch(request, { ...env, AI: aiSimulado } as never, ctx as never);
  },
};

export default workerE2e;
