import * as z from "zod";

const listaDeOrigens = z
  .string()
  .transform((valor) =>
    valor
      .split(",")
      .map((origem) => origem.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.url()).min(1));

// Linha presente e vazia no .env (ex.: `R2_CONTA_ID=`) vale como AUSENTE, não como valor inválido:
// assim o .env pode listar as variáveis antes de alguém colar os segredos.
const opcional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((valor) => (typeof valor === "string" && valor.trim() === "" ? undefined : valor), schema.optional());

const ambienteSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]),
    // Porta HTTP. A hospedagem costuma informá-la; sem ela, a de desenvolvimento local (3333).
    PORT: opcional(z.coerce.number().int().min(1).max(65535)),
    /*
     * Quantos proxies REVERSOS da própria hospedagem ficam na frente da API (ex.: 1).
     * Ausente ou 0 = nenhum (desenvolvimento local): o IP é o da conexão e `X-Forwarded-For` é ignorado.
     * Com N, vale o N-ésimo endereço a partir do FIM do cabeçalho — o que o proxy confiável escreveu,
     * e não o que o cliente inventou. É esse IP que alimenta o limite de tentativas de login e de OTP.
     */
    PROXIES_CONFIAVEIS: opcional(z.coerce.number().int().min(0).max(5)),
    DATABASE_URL: z.string().min(1),
    BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET deve ter pelo menos 32 caracteres."),
    BETTER_AUTH_URL: z.url(),
    ORIGENS_WEB_PERMITIDAS: listaDeOrigens,
    /*
     * Quem ENTREGA o código (o Better Auth continua gerando e validando):
     * - "desenvolvimento": exibe o código no terminal; proibido em produção;
     * - "comtele": SMS real pela Comtele; exige COMTELE_API_KEY e COMTELE_ROTA.
     */
    OTP_ENTREGA: z.enum(["desenvolvimento", "comtele"]),
    /*
     * PUSH no celular (API → Expo Push Service → FCM/APNs):
     * - "desativado" (padrão): nenhuma chamada externa; o aviso continua no realtime e no sino;
     * - "expo": envia pelo Expo Push Service.
     */
    PUSH_ENTREGA: z.enum(["desativado", "expo"]).default("desativado"),
    /*
     * PIX DIRETO da Compra Rápida (Pix Estático / BR Code, gerado no próprio servidor):
     * - "indisponivel" (padrão): a Compra Rápida fica FECHADA ao público — é o estado de produção até a
     *   liberação aprovada pelo proprietário;
     * - "direto": empresas com a capacidade e a chave Pix cadastrada abrem a Compra Rápida e cada pedido
     *   recebe o seu QR Code / Copia e Cola.
     */
    COMPRA_RAPIDA_PIX: z.enum(["indisponivel", "direto"]).default("indisponivel"),
    /*
     * Liberação gradual do Pix direto: ids de empresa separados por vírgula. Preenchida = SÓ essas empresas
     * (as de teste do proprietário, até o pagamento bancário real ser validado); vazia = todas as elegíveis.
     */
    COMPRA_RAPIDA_PIX_EMPRESAS: z
      .string()
      .default("")
      .transform((valor) => valor.split(",").map((parte) => parte.trim()).filter(Boolean))
      .pipe(z.array(z.uuid())),
    /*
     * CENTRAL DE PAGAMENTOS. Chave de cifragem dos tokens de provedores (32 bytes em base64: `openssl rand
     * -base64 32`). SEGREDO DE SERVIDOR. Sem ela, nenhum provedor OAuth é montado.
     */
    PAGAMENTOS_CHAVE_CIFRAGEM: opcional(z.string().min(40)),
    /*
     * MERCADO PAGO (docs/pagamentos.md). Aplicação: as três primeiras juntas ou nenhuma; sem elas o Mercado
     * Pago não existe na Central. `MERCADO_PAGO_REDIRECT_URI` = o endereço de retorno CADASTRADO na
     * aplicação do Mercado Pago (`<API>/pagamentos/oauth/mercado_pago/retorno`). SEGREDOS DE SERVIDOR:
     * MERCADO_PAGO_CLIENT_SECRET e MERCADO_PAGO_WEBHOOK_SECRET.
     */
    MERCADO_PAGO_CLIENT_ID: opcional(z.string().min(1)),
    MERCADO_PAGO_CLIENT_SECRET: opcional(z.string().min(1)),
    MERCADO_PAGO_REDIRECT_URI: opcional(z.url()),
    // Credenciais de TESTE (sandbox) ou de PRODUÇÃO: obrigatório com o Mercado Pago configurado. Produção
    // só com NODE_ENV=production, teste só fora dela — nunca misturados.
    MERCADO_PAGO_AMBIENTE: opcional(z.enum(["teste", "producao"])),
    // "Assinatura secreta" dos webhooks (painel → Webhooks). Sem ela, todo webhook é recusado (401).
    MERCADO_PAGO_WEBHOOK_SECRET: opcional(z.string().min(16)),
    /*
     * LIBERAÇÃO: "lista" (padrão) = só as empresas de MERCADO_PAGO_EMPRESAS (VAZIA = NENHUMA); "todas" =
     * toda empresa elegível (com Compra Rápida), cada uma conectando a própria conta. Ligar o geral é
     * decisão explícita: o padrão continua fechado.
     */
    MERCADO_PAGO_LIBERACAO: z.enum(["lista", "todas"]).default("lista"),
    MERCADO_PAGO_EMPRESAS: z
      .string()
      .default("")
      .transform((valor) => valor.split(",").map((parte) => parte.trim()).filter(Boolean))
      .pipe(z.array(z.uuid())),
    // Restrição por empresa: ids que NUNCA veem nem usam o Mercado Pago, mesmo com a liberação geral.
    MERCADO_PAGO_EMPRESAS_BLOQUEADAS: z
      .string()
      .default("")
      .transform((valor) => valor.split(",").map((parte) => parte.trim()).filter(Boolean))
      .pipe(z.array(z.uuid())),
    // Interruptor de emergência: "suspensas" para de criar cobranças NOVAS; as já criadas continuam sendo
    // acompanhadas (webhook e conciliação) até o fim. Padrão suspensas: ligar é decisão explícita.
    MERCADO_PAGO_NOVAS_COBRANCAS: z.enum(["ativas", "suspensas"]).default("suspensas"),
    // Token de acesso do Expo: só exigido se o projeto ligar "Enhanced Push Security". OPCIONAL; SEGREDO DE SERVIDOR.
    EXPO_ACCESS_TOKEN: opcional(z.string().min(1)),
    // Chave da API da Comtele (Painel Novo). SEGREDO DE SERVIDOR: nunca vai ao Web, ao Mobile nem a log.
    COMTELE_API_KEY: opcional(z.string().min(1)),
    // Id da rota de envio contratada na conta Comtele (consultável em GET /routes da API deles).
    COMTELE_ROTA: opcional(z.coerce.number().int().positive()),
    /*
     * OTP por E-MAIL (o Better Auth gera e valida; aqui só se escolhe quem ENTREGA). OPCIONAL:
     * - ausente ou "desativado": as rotas de e-mail nem existem;
     * - "desenvolvimento": exibe o código no terminal; proibido em produção;
     * - "resend": e-mail real pelo Resend; exige RESEND_API_KEY e RESEND_REMETENTE.
     */
    OTP_EMAIL_ENTREGA: opcional(z.enum(["desativado", "desenvolvimento", "resend"])),
    // Chave da API do Resend. SEGREDO DE SERVIDOR: nunca vai ao Web, ao Mobile nem a log.
    RESEND_API_KEY: opcional(z.string().min(1)),
    // Remetente de um domínio VERIFICADO no Resend: `Nome <endereco@dominio>` ou só o endereço.
    RESEND_REMETENTE: opcional(z.string().trim().regex(/^(?:[^<>@]+\s)?<[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>$|^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/, "use `Nome <endereco@dominio>` ou só o endereço.")),
    /*
     * Roteamento real (sequência sugerida + percurso pelas ruas). OPCIONAL: sem o token, o Jaa não
     * chama serviço nenhum e a operação segue com a aproximação local determinística.
     * O token é SEGREDO DE SERVIDOR — nunca vai para o Web nem para o Mobile.
     */
    MAPBOX_TOKEN: z.string().min(1).optional(),
    // Base compartilhada pelas APIs Mapbox de rotas e geocodificação (útil em testes/homologação).
    MAPBOX_URL: z.url().optional(),
    /*
     * ARMAZENAMENTO DE ARQUIVOS no Cloudflare R2, em DOIS buckets da mesma conta:
     * - PÚBLICO (fotos de perfil, logo da empresa, imagens de produto), lido por URL pública;
     * - PRIVADO (futuras mídias de conversa), sem URL pública: só URL assinada de curta duração,
     *   gerada pela API depois de autorizar quem pede.
     * TODAS OPCIONAIS e SEGREDO DE SERVIDOR: sem elas o Jaa não inventa bucket nem URL — o envio é
     * recusado com aviso claro e o resto do produto continua funcionando. Nenhuma chave vai para o
     * Web ou o Mobile: todo arquivo passa pela API.
     */
    // COMPARTILHADAS pelos dois buckets.
    R2_CONTA_ID: opcional(z.string().min(1)),
    // Endpoint alternativo; por padrão o da conta (https://<conta>.r2.cloudflarestorage.com).
    R2_ENDPOINT: opcional(z.url()),
    // PÚBLICO.
    R2_BUCKET: opcional(z.string().min(1)),
    R2_ACCESS_KEY_ID: opcional(z.string().min(1)),
    R2_SECRET_ACCESS_KEY: opcional(z.string().min(1)),
    // Domínio público de leitura do bucket (r2.dev ou domínio próprio).
    R2_URL_PUBLICA: opcional(z.url()),
    // PRIVADO: token próprio, restrito a este bucket. Não existe URL pública para ele.
    R2_BUCKET_PRIVADO: opcional(z.string().min(1)),
    R2_ACCESS_KEY_ID_PRIVADO: opcional(z.string().min(1)),
    R2_SECRET_ACCESS_KEY_PRIVADO: opcional(z.string().min(1)),
  })
  .superRefine((ambiente, contexto) => {
    // Configuração pela metade é pior que nenhuma: em PRODUÇÃO ela falharia no primeiro upload, então
    // a API nem sobe. Fora dela é o estado normal enquanto os segredos não foram colados no .env: o
    // armazenamento fica indisponível (upload recusado com 503) e o servidor avisa no log.
    // Cada bucket é avaliado sozinho: um configurado não exige o outro.
    if (ambiente.NODE_ENV === "production") {
      if (situacaoArmazenamentoPublico(ambiente) === "parcial") {
        contexto.addIssue({ code: "custom", path: ["R2_BUCKET"], message: `Armazenamento público incompleto: configure ${VARIAVEIS_PUBLICO.join(", ")} juntas (ou nenhuma).` });
      }
      if (situacaoArmazenamentoPrivado(ambiente) === "parcial") {
        contexto.addIssue({ code: "custom", path: ["R2_BUCKET_PRIVADO"], message: `Armazenamento privado incompleto: configure ${VARIAVEIS_PRIVADO.join(", ")} juntas (ou nenhuma).` });
      }

      /*
       * Chaves S3 do R2 têm forma fixa: ID de 32 e segredo de 64 caracteres hexadecimais. Valor trocado
       * de campo (o segredo colado no ID) ou o token de API da Cloudflare no lugar delas passava pela
       * validação e só falhava no primeiro upload ("Credential access key has length 64, should be 32"),
       * com as imagens sumindo em produção. Aqui a API nem sobe e a publicação anterior continua no ar.
       * Só vale para o R2 de verdade: com R2_ENDPOINT (outro serviço compatível) o formato é do provedor.
       */
      if (!ambiente.R2_ENDPOINT) {
        for (const [nome, tamanho] of FORMATO_DAS_CHAVES_R2) {
          const valor = ambiente[nome];
          if (valor && !new RegExp(`^[0-9a-f]{${tamanho}}$`).test(valor)) {
            contexto.addIssue({ code: "custom", path: [nome], message: `formato inesperado: a chave S3 do R2 tem ${tamanho} caracteres hexadecimais (confira se ID e segredo não estão trocados).` });
          }
        }
      }
    }

    // Mercado Pago: credencial de teste nunca em produção, de produção nunca fora dela.
    if (ambiente.MERCADO_PAGO_CLIENT_ID || ambiente.MERCADO_PAGO_CLIENT_SECRET || ambiente.MERCADO_PAGO_REDIRECT_URI) {
      const esperado = ambiente.NODE_ENV === "production" ? "producao" : "teste";
      if (ambiente.MERCADO_PAGO_AMBIENTE !== esperado) {
        contexto.addIssue({ code: "custom", path: ["MERCADO_PAGO_AMBIENTE"], message: `Com NODE_ENV=${ambiente.NODE_ENV}, MERCADO_PAGO_AMBIENTE precisa ser "${esperado}".` });
      }
      if (ambiente.NODE_ENV === "production" && !(ambiente.MERCADO_PAGO_CLIENT_ID && ambiente.MERCADO_PAGO_CLIENT_SECRET && ambiente.MERCADO_PAGO_REDIRECT_URI && ambiente.PAGAMENTOS_CHAVE_CIFRAGEM)) {
        contexto.addIssue({ code: "custom", path: ["MERCADO_PAGO_CLIENT_ID"], message: "Mercado Pago em produção exige CLIENT_ID, CLIENT_SECRET, REDIRECT_URI e PAGAMENTOS_CHAVE_CIFRAGEM juntos." });
      }
      if (ambiente.NODE_ENV === "production" && ambiente.MERCADO_PAGO_REDIRECT_URI && !ambiente.MERCADO_PAGO_REDIRECT_URI.startsWith("https://")) {
        contexto.addIssue({ code: "custom", path: ["MERCADO_PAGO_REDIRECT_URI"], message: "Em produção o retorno do OAuth precisa ser HTTPS." });
      }
    }

    // Segurança: a entrega de desenvolvimento exibe o código no terminal e nunca pode ir para produção.
    if (ambiente.OTP_ENTREGA === "desenvolvimento" && ambiente.NODE_ENV === "production") {
      contexto.addIssue({
        code: "custom",
        path: ["OTP_ENTREGA"],
        message: "OTP_ENTREGA=desenvolvimento é proibido com NODE_ENV=production.",
      });
    }

    if (ambiente.OTP_EMAIL_ENTREGA === "desenvolvimento" && ambiente.NODE_ENV === "production") {
      contexto.addIssue({ code: "custom", path: ["OTP_EMAIL_ENTREGA"], message: "OTP_EMAIL_ENTREGA=desenvolvimento é proibido com NODE_ENV=production." });
    }
    if (ambiente.OTP_EMAIL_ENTREGA === "resend") {
      for (const nome of ["RESEND_API_KEY", "RESEND_REMETENTE"] as const) {
        if (!ambiente[nome]) contexto.addIssue({ code: "custom", path: [nome], message: `${nome} é obrigatória com OTP_EMAIL_ENTREGA=resend.` });
      }
    }

    // Escolher a Comtele sem a configuração dela faria todo pedido de código falhar: a API nem sobe.
    if (ambiente.OTP_ENTREGA === "comtele") {
      for (const nome of ["COMTELE_API_KEY", "COMTELE_ROTA"] as const) {
        if (!ambiente[nome]) contexto.addIssue({ code: "custom", path: [nome], message: `${nome} é obrigatória com OTP_ENTREGA=comtele.` });
      }
    }
  });

export type Ambiente = z.infer<typeof ambienteSchema>;

/*
 * Situação de cada bucket. `R2_CONTA_ID` (e `R2_ENDPOINT`) são COMPARTILHADOS: sozinhos não
 * "iniciam" a configuração de nenhum bucket, mas cada bucket só fica completo com a conta.
 * - ausente: nenhuma variável própria do bucket preenchida (armazenamento indisponível, sem erro);
 * - parcial: algumas, não todas (ou falta a conta) — proibido em produção;
 * - completo: todas as próprias + a conta.
 */
export type SituacaoArmazenamento = "ausente" | "parcial" | "completo";

const VARIAVEIS_PUBLICO = ["R2_CONTA_ID", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_URL_PUBLICA"] as const;
const VARIAVEIS_PRIVADO = ["R2_CONTA_ID", "R2_BUCKET_PRIVADO", "R2_ACCESS_KEY_ID_PRIVADO", "R2_SECRET_ACCESS_KEY_PRIVADO"] as const;

// Forma das credenciais S3 do R2 (nome da variável → quantidade de caracteres hexadecimais).
const FORMATO_DAS_CHAVES_R2 = [
  ["R2_ACCESS_KEY_ID", 32],
  ["R2_SECRET_ACCESS_KEY", 64],
  ["R2_ACCESS_KEY_ID_PRIVADO", 32],
  ["R2_SECRET_ACCESS_KEY_PRIVADO", 64],
] as const;

type VariaveisR2 = Partial<Pick<Ambiente, (typeof VARIAVEIS_PUBLICO)[number] | (typeof VARIAVEIS_PRIVADO)[number]>>;

function situacao(contaId: string | undefined, proprias: (string | undefined)[]): SituacaoArmazenamento {
  if (!proprias.some(Boolean)) return "ausente";
  return contaId && proprias.every(Boolean) ? "completo" : "parcial";
}

// A URL pública faz parte do público: sem ela, os arquivos gravados não teriam endereço de leitura.
export function situacaoArmazenamentoPublico(ambiente: VariaveisR2): SituacaoArmazenamento {
  return situacao(ambiente.R2_CONTA_ID, [ambiente.R2_BUCKET, ambiente.R2_ACCESS_KEY_ID, ambiente.R2_SECRET_ACCESS_KEY, ambiente.R2_URL_PUBLICA]);
}

export function situacaoArmazenamentoPrivado(ambiente: VariaveisR2): SituacaoArmazenamento {
  return situacao(ambiente.R2_CONTA_ID, [ambiente.R2_BUCKET_PRIVADO, ambiente.R2_ACCESS_KEY_ID_PRIVADO, ambiente.R2_SECRET_ACCESS_KEY_PRIVADO]);
}

/**
 * Opção `trustProxy` do Fastify: confia só nos N saltos mais próximos (o proxy da hospedagem). Nunca
 * `true`, que aceitaria como IP qualquer valor que o cliente escrevesse em `X-Forwarded-For`.
 */
export function confiancaNoProxy(ambiente: Pick<Ambiente, "PROXIES_CONFIAVEIS">): false | ((endereco: string, salto: number) => boolean) {
  const saltos = ambiente.PROXIES_CONFIAVEIS ?? 0;
  return saltos > 0 ? (_endereco, salto) => salto < saltos : false;
}

/** Só NOMES das variáveis de cada bucket (para avisos de log; valores nunca). */
export const NOMES_VARIAVEIS_ARMAZENAMENTO = { publico: VARIAVEIS_PUBLICO, privado: VARIAVEIS_PRIVADO } as const;

export function carregarAmbiente(variaveis: NodeJS.ProcessEnv = process.env): Ambiente {
  const resultado = ambienteSchema.safeParse(variaveis);

  if (!resultado.success) {
    // Lista apenas nomes e motivos; nunca valores, que podem conter segredos.
    const problemas = resultado.error.issues
      .map((problema) => `- ${problema.path.join(".")}: ${problema.message}`)
      .join("\n");
    throw new Error(`Variáveis de ambiente inválidas (veja apps/api/.env.example):\n${problemas}`);
  }

  return resultado.data;
}

const HOSTS_DE_BANCO_LOCAIS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

/**
 * Fora de produção, a API só conecta em PostgreSQL LOCAL. Um `.env` de desenvolvimento apontando para o
 * Neon (por cópia, teste ou engano) consumiria a cota de produção e escreveria dados de teste nela; a
 * API nem sobe. Exceção consciente e temporária: `JAA_PERMITIR_BANCO_REMOTO=1` na linha de comando.
 * Só o host é avaliado e a mensagem nunca mostra a URL (pode conter senha).
 */
export function exigirBancoLocalForaDeProducao(ambiente: Ambiente, variaveis: NodeJS.ProcessEnv = process.env): void {
  if (ambiente.NODE_ENV === "production" || variaveis.JAA_PERMITIR_BANCO_REMOTO === "1") return;
  // Na hospedagem (a Railway injeta estas variáveis sozinha) a guarda nunca impede a subida, mesmo que o
  // NODE_ENV de lá esteja diferente do esperado: ela existe para o PC de desenvolvimento.
  if (variaveis.RAILWAY_PROJECT_ID || variaveis.RAILWAY_ENVIRONMENT_NAME) return;
  let host: string;
  try {
    host = new URL(ambiente.DATABASE_URL).hostname;
  } catch {
    throw new Error("DATABASE_URL inválida.");
  }
  if (!HOSTS_DE_BANCO_LOCAIS.has(host)) {
    throw new Error(
      `Recusado: com NODE_ENV=${ambiente.NODE_ENV} a API só usa PostgreSQL LOCAL, e DATABASE_URL aponta para um host remoto. ` +
        "Use o banco do Docker (npm run banco:subir; veja apps/api/.env.example).",
    );
  }
}
