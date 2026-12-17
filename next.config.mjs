/** @type {import('next').NextConfig} */
const nextConfig = {
  // Site inteiro estático: nenhum página é montada no servidor, para o
  // plano gratuito da Cloudflare servir só arquivos prontos.
  output: "export",
  // Pastas separadas: a geração local (que pode ter a base real) nunca usa
  // a pasta de publicação. Quem gera para publicar define a pasta pelo
  // ambiente (scripts/build-publicacao.mjs).
  distDir: process.env.VIRTUSOLIS_DIST_DIR ?? "out-local",
};
export default nextConfig;
