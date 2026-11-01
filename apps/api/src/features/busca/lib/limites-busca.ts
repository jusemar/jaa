import type { RegraLimiteDeUso } from "../../../lib/limite-de-uso.js";

// Digitar faz no máximo 3 consultas por segundo (debounce de 300 ms); estes tetos só seguram automação.
export const LIMITE_BUSCA_POR_CONTA: RegraLimiteDeUso = { janelaSegundos: 60, maximo: 120 };
// IP pode ser compartilhado por muita gente (CGNAT), por isso é mais folgado.
export const LIMITE_BUSCA_POR_IP: RegraLimiteDeUso = { janelaSegundos: 60, maximo: 300 };
