import type { Banco } from "@jaa/banco";
import { identidades, identidadesOficiais } from "@jaa/banco/schema";
import {
  ESCADA_RAIOS_BUSCA_KM,
  ITENS_POR_BLOCO_EM_TODOS,
  MINIMO_RESULTADOS_SEM_AMPLIAR,
  TAMANHO_PAGINA_BUSCA,
  TIPOS_BLOCO_BUSCA,
  buscaUnificadaEntradaSchema,
  type BlocoBusca,
  type BuscaUnificadaEntrada,
  type IdentidadeVisivel,
  type RespostaBuscaUnificada,
  type TipoBlocoBusca,
} from "@jaa/contratos";
import { sql } from "drizzle-orm";
import { resolverIntencoesProfissionais } from "../../profissionais/casos-de-uso/buscar-profissionais.js";
import { comRaioAutomatico } from "../lib/geografia-busca.js";
import { casaTexto, comLimiaresDeTexto, interpretarTexto } from "../lib/texto-busca.js";
import { buscarEmpresas } from "../provedores/provedor-empresas.js";
import { buscarPessoas } from "../provedores/provedor-pessoas.js";
import { buscarProdutos } from "../provedores/provedor-produtos.js";
import { buscarProfissionaisDaBusca } from "../provedores/provedor-profissionais.js";
import { buscarServicos } from "../provedores/provedor-servicos.js";
import { fotosParaObservador, temMais, type ConsultaBusca, type ObservadorBusca, type PaginaProvedor } from "../provedores/provedor.js";
import type { MontarUrlPublica } from "../../perfil/lib/visibilidade-foto.js";

/*
 * O ORQUESTRADOR da busca: recebe o que a pessoa pediu, interpreta o texto, dispara SÓ os provedores
 * necessários e devolve os blocos. Não conhece SQL de domínio, não ordena entre tipos e não mistura blocos.
 *
 *   entrada → interpretar → provedores (cada um com índice e regras próprios) → blocos
 *
 * `interpretar` é o ponto em que uma camada semântica opcional poderia entrar no futuro, produzindo a mesma
 * `ConsultaBusca`. Nada aqui depende disso, e ela nunca decidiria dados, geografia ou permissão.
 */

export type ResultadoBuscaUnificada = { tipo: "resposta"; resposta: RespostaBuscaUnificada } | { tipo: "dados-invalidos"; mensagem: string };

function camposDe<T>(consulta: ConsultaBusca, pagina: PaginaProvedor<T>, geografia: { raioKm: number | null; ampliado: boolean }, precisaDeLocal = false) {
  return {
    total: pagina.total,
    pagina: Math.floor(consulta.deslocamento / consulta.limite),
    temMais: temMais(consulta, pagina.total),
    raioKm: geografia.raioKm,
    ampliado: geografia.ampliado && pagina.total > 0,
    precisaDeLocal,
    indisponivel: false,
    itens: pagina.itens,
  };
}

async function interpretar(banco: Banco, entrada: BuscaUnificadaEntrada, contexto: { observador: ObservadorBusca | null; agora: Date; urlPublica: MontarUrlPublica }): Promise<ConsultaBusca> {
  const { termo: digitado, tipo, latitude, longitude, pagina, ...filtros } = entrada;
  const porUsuario = digitado.startsWith("@");
  const termo = porUsuario ? digitado.slice(1).trim() : digitado;
  const limite = tipo === "todos" ? ITENS_POR_BLOCO_EM_TODOS : TAMANHO_PAGINA_BUSCA;
  return {
    termo,
    texto: await interpretarTexto(banco, termo),
    modo: porUsuario ? "usuario" : "livre",
    ponto: latitude !== undefined && longitude !== undefined ? { latitude, longitude } : null,
    filtros,
    limite,
    deslocamento: pagina * limite,
    ...contexto,
  };
}

const PROVEDORES: Record<TipoBlocoBusca, (banco: Banco, consulta: ConsultaBusca) => Promise<BlocoBusca>> = {
  pessoas: async (banco, consulta) => ({ tipo: "pessoas", ...camposDe(consulta, await buscarPessoas(banco, consulta), { raioKm: null, ampliado: false }) }),

  empresas: async (banco, consulta) => {
    if (!consulta.ponto) return { tipo: "empresas", ...camposDe(consulta, await buscarEmpresas(banco, consulta), { raioKm: null, ampliado: false }) };
    const raioManual = consulta.filtros.raioKm;
    const faixa = await comRaioAutomatico(raioManual, (raioKm) => buscarEmpresas(banco, consulta, { raioKm }));
    // Último degrau: pouco por perto, e a pessoa pode estar procurando uma empresa pelo nome em qualquer lugar.
    if (raioManual === undefined && faixa.resultado.total < MINIMO_RESULTADOS_SEM_AMPLIAR) {
      const raioKm = ESCADA_RAIOS_BUSCA_KM.at(-1) ?? faixa.raioKm;
      const pelosNomes = await buscarEmpresas(banco, consulta, { raioKm, foraDoRaio: "pelo-nome" });
      if (pelosNomes.total > faixa.resultado.total) return { tipo: "empresas", ...camposDe(consulta, pelosNomes, { raioKm, ampliado: true }) };
    }
    return { tipo: "empresas", ...camposDe(consulta, faixa.resultado, faixa) };
  },

  profissionais: async (banco, consulta) => {
    // Intenções só na primeira página: não mudam com a paginação, e é a pessoa quem escolhe entre elas.
    const intencoes = consulta.deslocamento === 0 ? (await resolverIntencoesProfissionais(banco, consulta.termo)).filter((intencao) => intencao.servicoId !== null) : [];
    if (!consulta.ponto) return { tipo: "profissionais", ...camposDe(consulta, { total: 0, itens: [] }, { raioKm: null, ampliado: false }, true), intencoes };
    const faixa = await comRaioAutomatico(consulta.filtros.raioKm, (raioKm) => buscarProfissionaisDaBusca(banco, consulta, raioKm));
    return { tipo: "profissionais", ...camposDe(consulta, faixa.resultado, faixa), intencoes };
  },

  servicos: async (banco, consulta) => {
    // Sem local, só as ofertas de empresas respondem: o serviço de profissional exige a cobertura do ponto.
    if (!consulta.ponto) return { tipo: "servicos", ...camposDe(consulta, await buscarServicos(banco, consulta, null), { raioKm: null, ampliado: false }, true) };
    const faixa = await comRaioAutomatico(consulta.filtros.raioKm, (raioKm) => buscarServicos(banco, consulta, raioKm));
    return { tipo: "servicos", ...camposDe(consulta, faixa.resultado, faixa) };
  },

  produtos: async (banco, consulta) => {
    if (!consulta.ponto) return { tipo: "produtos", ...camposDe(consulta, await buscarProdutos(banco, consulta, null), { raioKm: null, ampliado: false }) };
    const faixa = await comRaioAutomatico(consulta.filtros.raioKm, (raioKm) => buscarProdutos(banco, consulta, raioKm));
    return { tipo: "produtos", ...camposDe(consulta, faixa.resultado, faixa) };
  },
};

// "@joao" procura identidade: os demais domínios nem são consultados.
const tiposDaConsulta = (tipo: BuscaUnificadaEntrada["tipo"], modo: ConsultaBusca["modo"]): readonly TipoBlocoBusca[] => {
  const todos = modo === "usuario" ? (["pessoas", "empresas"] as const) : TIPOS_BLOCO_BUSCA;
  if (tipo === "todos") return todos;
  return (todos as readonly TipoBlocoBusca[]).includes(tipo) ? [tipo] : [];
};

async function buscarOficiais(banco: Banco, consulta: ConsultaBusca): Promise<IdentidadeVisivel[]> {
  const nome = sql`jaa_normalizar(i.nome_exibicao)`;
  const linhas = await comLimiaresDeTexto(banco, (transacao) =>
    transacao.execute<{ id: string; nome_exibicao: string; nome_usuario: string }>(sql`
      select i.id, i.nome_exibicao, i.nome_usuario from ${identidadesOficiais} o
        join ${identidades} i on i.id = o.identidade_id
       where ${casaTexto(nome, consulta.texto)} or ${casaTexto(sql`i.nome_usuario`, consulta.texto)}
       order by i.nome_exibicao limit 3`),
  );
  const fotos = await fotosParaObservador(banco, consulta, linhas.rows.map((linha) => linha.id));
  return linhas.rows.map((linha) => ({ identidadeId: linha.id, tipo: "empresarial" as const, nomeExibicao: linha.nome_exibicao, nomeUsuario: linha.nome_usuario, fotoUrl: fotos.get(linha.id) ?? null }));
}

export async function buscarUnificado(
  banco: Banco,
  entrada: unknown,
  contexto: { observador: ObservadorBusca | null; urlPublica: MontarUrlPublica; agora?: Date; aoFalhar?: (tipo: TipoBlocoBusca, erro: unknown) => void },
): Promise<ResultadoBuscaUnificada> {
  const dados = buscaUnificadaEntradaSchema.safeParse(entrada);
  if (!dados.success) return { tipo: "dados-invalidos", mensagem: dados.error.issues[0]?.message ?? "Busca inválida." };

  const consulta = await interpretar(banco, dados.data, { observador: contexto.observador, urlPublica: contexto.urlPublica, agora: contexto.agora ?? new Date() });
  // Um domínio com problema não derruba a busca inteira: o bloco dele avisa, e a falha fica registrada.
  const provedorProtegido = async (tipo: TipoBlocoBusca): Promise<BlocoBusca> => {
    try {
      return await PROVEDORES[tipo](banco, consulta);
    } catch (erro) {
      contexto.aoFalhar?.(tipo, erro);
      const comum = { total: 0, pagina: 0, temMais: false, raioKm: null, ampliado: false, precisaDeLocal: false, indisponivel: true, itens: [] };
      return tipo === "profissionais" ? { tipo, ...comum, intencoes: [] } : ({ tipo, ...comum } as BlocoBusca);
    }
  };
  const vazia = consulta.texto.normalizado.length < 2;
  const tipos = vazia ? [] : tiposDaConsulta(dados.data.tipo, consulta.modo);
  const [blocos, oficiais] = await Promise.all([
    Promise.all(tipos.map(provedorProtegido)),
    dados.data.tipo === "todos" && !vazia ? buscarOficiais(banco, consulta) : Promise.resolve([]),
  ]);
  return { tipo: "resposta", resposta: { termo: consulta.termo, oficiais, blocos } };
}
