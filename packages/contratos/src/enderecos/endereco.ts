import * as z from "zod";

/*
 * ENDEREÇO DO CLIENTE (agenda privada da identidade pessoal) e PONTO DE ENTREGA.
 *
 * São DUAS informações diferentes e não equivalentes:
 * - o endereço TEXTUAL diz como o local é conhecido (rua, número, complemento…), e é do cliente;
 * - a COORDENADA confirmada diz "entregar exatamente aqui".
 *
 * O mapa nunca corrige o texto: geocodificação erra número, condomínio tem entrada em outra rua e
 * base cartográfica tem imprecisão. Quem decide o ponto é o cliente, confirmando explicitamente.
 */

export const UNIDADES_FEDERACAO = [
  "AC",
  "AL",
  "AP",
  "AM",
  "BA",
  "CE",
  "DF",
  "ES",
  "GO",
  "MA",
  "MT",
  "MS",
  "MG",
  "PA",
  "PB",
  "PR",
  "PE",
  "PI",
  "RJ",
  "RN",
  "RS",
  "RO",
  "RR",
  "SC",
  "SP",
  "SE",
  "TO",
] as const;

export const ufSchema = z.enum(UNIDADES_FEDERACAO);

export type Uf = z.infer<typeof ufSchema>;

// CEP só com dígitos no contrato e no banco; a interface formata 30123-000 ao exibir.
export const cepSchema = z
  .string()
  .trim()
  .transform((valor) => valor.replace(/\D/g, ""))
  .pipe(z.string().regex(/^\d{8}$/, "CEP deve ter 8 dígitos."));

const textoObrigatorio = (maximo: number, mensagem: string) =>
  z.string().trim().min(1, mensagem).max(maximo);
// Campo opcional: ausente e vazio viram null (nunca string vazia no banco).
const textoOpcional = (maximo: number) =>
  z
    .string()
    .trim()
    .max(maximo)
    .transform((valor) => (valor === "" ? null : valor))
    .nullable()
    // Ausente vira null: quem grava recebe sempre `string | null`, nunca `undefined`.
    .default(null);

export const APELIDO_ENDERECO_TAMANHO_MAXIMO = 40;
export const LOGRADOURO_TAMANHO_MAXIMO = 120;
export const NUMERO_ENDERECO_TAMANHO_MAXIMO = 20;
export const COMPLEMENTO_TAMANHO_MAXIMO = 60;
export const BAIRRO_TAMANHO_MAXIMO = 80;
export const CIDADE_TAMANHO_MAXIMO = 80;
export const PONTO_REFERENCIA_TAMANHO_MAXIMO = 160;
export const MAXIMO_ENDERECOS_POR_IDENTIDADE = 20;

/**
 * Coordenada geográfica com precisão de navegação urbana (6 casas ≈ 0,11 m).
 * Validação é de formato e faixa: "parece o lugar certo?" é decisão do cliente, não de regra rígida.
 */
export const latitudeSchema = z.number().finite().min(-90).max(90);
export const longitudeSchema = z.number().finite().min(-180).max(180);

export const coordenadasSchema = z.object({
  latitude: latitudeSchema,
  longitude: longitudeSchema,
});

export type Coordenadas = z.infer<typeof coordenadasSchema>;

const camposTextuais = {
  // Etiqueta pessoal OPCIONAL ("Casa", "Trabalho"): vazio vira null, como os demais opcionais.
  apelido: textoOpcional(APELIDO_ENDERECO_TAMANHO_MAXIMO),
  cep: cepSchema,
  logradouro: textoObrigatorio(
    LOGRADOURO_TAMANHO_MAXIMO,
    "Informe o logradouro.",
  ),
  numero: textoObrigatorio(
    NUMERO_ENDERECO_TAMANHO_MAXIMO,
    "Informe o número (ou S/N).",
  ),
  complemento: textoOpcional(COMPLEMENTO_TAMANHO_MAXIMO),
  bairro: textoObrigatorio(BAIRRO_TAMANHO_MAXIMO, "Informe o bairro."),
  cidade: textoObrigatorio(CIDADE_TAMANHO_MAXIMO, "Informe a cidade."),
  uf: ufSchema,
  pontoReferencia: textoOpcional(PONTO_REFERENCIA_TAMANHO_MAXIMO),
};

export const criarEnderecoEntradaSchema = z.object(camposTextuais);

export type CriarEnderecoEntrada = z.input<typeof criarEnderecoEntradaSchema>;

// Edição envia o endereço completo (formulário inteiro): simples de validar e de comparar.
export const atualizarEnderecoEntradaSchema = criarEnderecoEntradaSchema;

export type AtualizarEnderecoEntrada = z.input<
  typeof atualizarEnderecoEntradaSchema
>;

// Confirmação/ajuste do ponto: só coordenadas, sempre por ação explícita do cliente.
export const confirmarLocalizacaoEntradaSchema = coordenadasSchema;

export type ConfirmarLocalizacaoEntrada = z.infer<
  typeof confirmarLocalizacaoEntradaSchema
>;

export const enderecoClienteSchema = z.object({
  id: z.uuid(),
  ...camposTextuais,
  apelido: z.string().nullable(),
  complemento: z.string().nullable(),
  pontoReferencia: z.string().nullable(),
  // Coordenadas existem apenas quando o cliente confirmou o ponto no mapa.
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  localizacaoConfirmadaEm: z.iso.datetime().nullable(),
  // ENDEREÇO PRINCIPAL (no máximo um por identidade, sempre escolhido pela pessoa). Padrão `false` na
  // leitura: cliente novo falando com servidor anterior à 0077 continua funcionando.
  principal: z.boolean().default(false),
  criadoEm: z.iso.datetime(),
  atualizadoEm: z.iso.datetime(),
});

export type EnderecoCliente = z.infer<typeof enderecoClienteSchema>;

/**
 * Endereço que um fluxo pode PROPOR sozinho (carrinho, busca): o principal, e só se o ponto já foi
 * confirmado no mapa. Sem principal confirmado, nada é proposto — a pessoa escolhe.
 */
export function enderecoPrincipalConfirmado<T extends Pick<EnderecoCliente, "principal" | "latitude" | "longitude" | "localizacaoConfirmadaEm">>(enderecos: readonly T[]): T | null {
  return enderecos.find((endereco) => endereco.principal && endereco.latitude !== null && endereco.longitude !== null && endereco.localizacaoConfirmadaEm !== null) ?? null;
}

export const listaEnderecosSchema = z.object({
  enderecos: z.array(enderecoClienteSchema),
});

export type ListaEnderecos = z.infer<typeof listaEnderecosSchema>;

/**
 * Endereço sugerido pelo CEP. É só PREENCHIMENTO do formulário: o CEP não confirma coordenada, e
 * campos ausentes (CEP geral de cidade, por exemplo) continuam sendo preenchidos por quem cadastra.
 */
export const enderecoDoCepSchema = z.object({
  cep: z.string(),
  logradouro: z.string().nullable(),
  bairro: z.string().nullable(),
  cidade: z.string().nullable(),
  uf: z.string().nullable(),
  // Código IBGE do município informado pelo provedor (7 dígitos), quando disponível. Opcional:
  // quem ainda não o usa (ex.: agenda do cliente) segue funcionando igual.
  codigoIbge: z.string().regex(/^\d{7}$/).nullable().optional(),
  // false quando o provedor não respondeu: a tela avisa e segue no preenchimento manual.
  encontrado: z.boolean(),
});

export type EnderecoDoCep = z.infer<typeof enderecoDoCepSchema>;

// Sugestão de ponto (geocodificação) é só um palpite para abrir o mapa; nunca vira confirmação.
export const sugestaoLocalizacaoSchema = z.object({
  coordenadas: coordenadasSchema.nullable(),
  // false quando não há serviço de geocodificação configurado: o mapa abre sem palpite.
  disponivel: z.boolean(),
});

export type SugestaoLocalizacao = z.infer<typeof sugestaoLocalizacaoSchema>;

// Rascunho contextual do carrinho: texto e ponto só são persistidos juntos após a cobertura.
export const salvarEnderecoParaEmpresaEntradaSchema = z.object({
  endereco: criarEnderecoEntradaSchema,
  coordenadas: coordenadasSchema,
});

export type SalvarEnderecoParaEmpresaEntrada = z.input<
  typeof salvarEnderecoParaEmpresaEntradaSchema
>;

export const coberturaEntregaSchema = z.object({
  atendida: z.boolean(),
  zonasConfiguradas: z.boolean(),
  /*
   * Taxa de entrega PREVISTA para este ponto (frete fixo da zona que o contém; 0 = grátis, inclusive
   * para empresa sem zonas). null quando não atendida. É só exibição: ao criar o pedido o servidor
   * resolve a zona de novo e o valor gravado é o dele — o navegador nunca envia frete.
   */
  freteCentavos: z.number().int().min(0).nullable(),
});

export type CoberturaEntrega = z.infer<typeof coberturaEntregaSchema>;

export function enderecoTemLocalizacaoConfirmada(
  endereco: Pick<
    EnderecoCliente,
    "latitude" | "longitude" | "localizacaoConfirmadaEm"
  >,
): boolean {
  return (
    endereco.localizacaoConfirmadaEm !== null &&
    endereco.latitude !== null &&
    endereco.longitude !== null
  );
}

/*
 * REGRA CENTRAL da invalidação (um lugar só, usado pela API e pela interface).
 * Mudou algo que pode significar OUTRO destino físico → a confirmação anterior deixa de valer e o
 * cliente confirma de novo no mapa. Apelido é etiqueta pessoal: não invalida.
 * Complemento e ponto de referência entram na lista porque "Apto 302" → "Casa 2 dos fundos" pode ser
 * outra entrada física; na dúvida, preferimos pedir nova confirmação a entregar no lugar errado.
 */
export const CAMPOS_ESTRUTURAIS_ENDERECO = [
  "cep",
  "logradouro",
  "numero",
  "complemento",
  "bairro",
  "cidade",
  "uf",
] as const;

export type CampoEstruturalEndereco =
  (typeof CAMPOS_ESTRUTURAIS_ENDERECO)[number];

// Aceita o endereço inteiro (com apelido, datas etc.): só os campos estruturais são comparados.
type DadosComparaveis = { [Campo in CampoEstruturalEndereco]?: string | null };

const normalizarComparacao = (valor: string | null | undefined) =>
  (valor ?? "").trim().toLocaleLowerCase("pt-BR").replace(/\s+/g, " ");

export function alteracaoInvalidaLocalizacao<
  T extends DadosComparaveis,
  U extends DadosComparaveis,
>(atual: T, novo: U): boolean {
  return CAMPOS_ESTRUTURAIS_ENDERECO.some(
    (campo) =>
      normalizarComparacao(atual[campo] ?? null) !==
      normalizarComparacao(novo[campo] ?? null),
  );
}

// Uma linha legível ("Rua X, 150 — Apto 302"); o texto é sempre o que o cliente cadastrou.
export function formatarEnderecoResumido(
  endereco: Pick<EnderecoCliente, "logradouro" | "numero" | "complemento">,
): string {
  return `${endereco.logradouro}, ${endereco.numero}${endereco.complemento ? ` — ${endereco.complemento}` : ""}`;
}

/** Como o endereço é chamado na tela: o apelido quando existe; sem ele, o próprio endereço. */
export function rotuloEndereco(
  endereco: Pick<EnderecoCliente, "apelido" | "logradouro" | "numero" | "complemento">,
): string {
  return endereco.apelido ?? formatarEnderecoResumido(endereco);
}

export function formatarCep(cep: string): string {
  return /^\d{8}$/.test(cep) ? `${cep.slice(0, 5)}-${cep.slice(5)}` : cep;
}

/*
 * CONFERÊNCIA DO PONTO: aviso (nunca bloqueio) quando há indício CONFIÁVEL de que o marcador não está onde o
 * endereço digitado diz. O texto continua sendo do cliente e o ponto confirmado continua sendo o dele: a
 * conferência só pergunta "é aqui mesmo?". Sem informação suficiente, não há aviso. Dois sinais, nesta ordem:
 *
 * 1. FORA DA CIDADE: o ponto está a mais de `LIMITE_FORA_DA_CIDADE_METROS` da malha oficial (IBGE, PostGIS) da
 *    cidade/UF digitada. Só vale quando a cidade é reconhecida e a malha dela está carregada. A folga absorve
 *    divisa e imprecisão do contorno: estar 300 m dentro do município vizinho não é aviso.
 * 2. LONGE DO NÚMERO: o geocodificador encontrou a RUA E O NÚMERO digitados (não só a rua, o CEP ou o bairro,
 *    que podem estar a quilômetros numa avenida longa) e o ponto está a mais de `LIMITE_LONGE_DO_NUMERO_METROS`
 *    dali. A folga cobre a interpolação da numeração e terrenos grandes ("Perimetral 3368" marcada no 384, a
 *    ~3 km, é avisada; o vizinho do lado, não).
 */
export const LIMITE_FORA_DA_CIDADE_METROS = 1000;
export const LIMITE_LONGE_DO_NUMERO_METROS = 500;

export const conferirPontoEntradaSchema = z.object({
  endereco: criarEnderecoEntradaSchema.pick({ cep: true, logradouro: true, numero: true, bairro: true, cidade: true, uf: true }),
  coordenadas: coordenadasSchema,
});
export type ConferirPontoEntrada = z.input<typeof conferirPontoEntradaSchema>;

export const avisoLocalizacaoSchema = z.discriminatedUnion("motivo", [
  z.object({
    motivo: z.literal("fora-da-cidade"),
    // "Belo Horizonte/MG", como reconhecida na malha oficial.
    cidadeInformada: z.string(),
    // Onde o ponto está (null = fora das malhas carregadas).
    cidadeDoPonto: z.string().nullable(),
    distanciaMetros: z.number().int().nonnegative(),
  }),
  z.object({
    motivo: z.literal("longe-do-numero"),
    // "Avenida Perimetral, 3368": o que foi encontrado no mapa.
    enderecoInformado: z.string(),
    distanciaMetros: z.number().int().nonnegative(),
  }),
]);
export type AvisoLocalizacao = z.infer<typeof avisoLocalizacaoSchema>;

export const conferenciaPontoSchema = z.object({ aviso: avisoLocalizacaoSchema.nullable() });
export type ConferenciaPonto = z.infer<typeof conferenciaPontoSchema>;

function rotuloDistanciaAviso(metros: number): string {
  return metros < 1000 ? `${Math.round(metros / 10) * 10} m` : `${(metros / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`;
}

/** Texto do aviso, igual na Web e no app. */
export function textoAvisoLocalizacao(aviso: AvisoLocalizacao): string {
  if (aviso.motivo === "fora-da-cidade") {
    const onde = aviso.cidadeDoPonto ? `fica em ${aviso.cidadeDoPonto}` : `fica a cerca de ${rotuloDistanciaAviso(aviso.distanciaMetros)} de ${aviso.cidadeInformada}`;
    return `O ponto marcado ${onde}, mas o endereço informa ${aviso.cidadeInformada}. Confira o marcador: arraste-o até o local certo ou salve assim mesmo, se estiver correto.`;
  }
  return `O ponto marcado está a cerca de ${rotuloDistanciaAviso(aviso.distanciaMetros)} de onde o mapa encontra ${aviso.enderecoInformado}. Confira o marcador: arraste-o até o local certo ou salve assim mesmo, se estiver correto.`;
}

/*
 * DECISÃO AO TOCAR EM CONFIRMAR, com a última conferência feita (para um ponto). Conferência do ponto ATUAL sem
 * aviso, ou com o aviso já mostrado para ele → confirmar (o segundo toque é o "salvar assim mesmo"). Ponto ainda
 * não conferido → conferir antes. Se a conferência falhar, quem chama confirma: ela nunca impede salvar.
 */
export type ConferenciaFeita = { ponto: Coordenadas; aviso: AvisoLocalizacao | null };

export const mesmoPonto = (a: Coordenadas, b: Coordenadas) => Math.abs(a.latitude - b.latitude) < 1e-7 && Math.abs(a.longitude - b.longitude) < 1e-7;

export function avisoDoPonto(conferencia: ConferenciaFeita | null, ponto: Coordenadas | null): AvisoLocalizacao | null {
  return conferencia && ponto && mesmoPonto(conferencia.ponto, ponto) ? conferencia.aviso : null;
}

export function passoAoConfirmar(conferencia: ConferenciaFeita | null, ponto: Coordenadas): "confirmar" | "conferir" {
  return conferencia && mesmoPonto(conferencia.ponto, ponto) ? "confirmar" : "conferir";
}
