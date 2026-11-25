/*
 * Testes automatizados NUNCA disparam SMS, e-mail, push, mapas pagos nem gravam no R2 de verdade
 * (CLAUDE.md, seção 9). O `.env` local pode estar com provedores REAIS ligados (para testar no celular),
 * e os scripts de teste carregam esse `.env`. Este módulo roda ANTES de qualquer teste (`--import` nos
 * scripts `test*` do package.json): desliga os provedores e tira as chaves do processo. Os testes que
 * exercitam um provedor usam `fetch` falso e ambiente explícito — nunca estas variáveis.
 *
 * Exceção consciente, só na linha de comando: JAA_TESTE_PROVEDORES_REAIS=1 mantém o `.env` intacto.
 */

const CHAVES_DE_PROVEDOR_REAL = /^(COMTELE_|RESEND_|EXPO_ACCESS_TOKEN$|MAPBOX_|NEXT_PUBLIC_MAPBOX_|R2_)/;

export function isolarProvedoresExternos(variaveis: NodeJS.ProcessEnv = process.env): void {
  if (variaveis.JAA_TESTE_PROVEDORES_REAIS === "1") return;
  for (const nome of Object.keys(variaveis)) {
    if (CHAVES_DE_PROVEDOR_REAL.test(nome)) delete variaveis[nome];
  }
  // Mesmos padrões do .env.example: código no terminal, sem e-mail e sem push.
  variaveis.OTP_ENTREGA = "desenvolvimento";
  delete variaveis.OTP_EMAIL_ENTREGA;
  delete variaveis.PUSH_ENTREGA;
}

isolarProvedoresExternos();
