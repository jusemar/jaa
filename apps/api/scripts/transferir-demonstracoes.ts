/*
 * Transfere os estabelecimentos de DEMONSTRAÇÃO do Compra Rápida do PostgreSQL LOCAL para outro banco
 * (produção), vinculados a UMA conta operadora, sem copiar o banco: só perfil, capacidades, categorias,
 * produtos, horários e imagens (WebP, mesma chave) de cada @usuario listado. Nunca pedidos, clientes,
 * membros locais ou chave Pix.
 *
 *   ORIGEM_DATABASE_URL=<local> DATABASE_URL=<destino> DESTINO_R2_*=<armazenamento do destino> \
 *     npx tsx scripts/transferir-demonstracoes.ts --operador=junior --producao
 *
 * Idempotente: a empresa é localizada pelo @usuario (criada uma vez, pelo mesmo caminho das empresas
 * de atendimento); categorias e produtos mantêm o id de origem (`on conflict` atualiza); horários são
 * os da origem; imagem já presente no destino não é reenviada. Com a migration 0088 no destino, o
 * layout da Compra Rápida também vai.
 *
 * Opções:
 *   --somente=acaitropical[,…]  só as demonstrações listadas (as outras nem são lidas).
 *   --somente-imagens           SÓ imagens: envia os WebP e troca a `imagem_chave` dos produtos que JÁ
 *                               existem no destino (mesmo id; senão, nome único igual na empresa). Nunca
 *                               cria empresa/produto nem muda nome, preço, disponibilidade, categoria,
 *                               horário, capacidade, layout ou perfil (a foto da empresa só entra se o
 *                               destino não tiver nenhuma). Produto sem par no destino é só listado.
 *   --simular                   mostra o que faria, sem enviar imagem nem gravar nada.
 */
import { createInterface } from "node:readline/promises";
import { criarConexaoBanco } from "@jaa/banco";
import { identidades, identidadesVisitantes } from "@jaa/banco/schema";
import { and, eq, isNull, sql } from "drizzle-orm";
import { provisionarEmpresaDeAtendimento } from "../src/features/empresas/casos-de-uso/provisionar-empresa-de-atendimento.js";
import { criarArmazenamentoR2 } from "../src/lib/armazenamento/armazenamento-r2.js";

const DEMONSTRACOES = ["sabordacasa", "acaitropical", "fornodacasa"] as const;
type Demonstracao = (typeof DEMONSTRACOES)[number];
const ehDemonstracao = (valor: string): valor is Demonstracao => (DEMONSTRACOES as readonly string[]).includes(valor);
const LOCAIS = ["127.0.0.1", "localhost", "::1"];

function falhar(mensagem: string): never {
  console.error(`\nERRO: ${mensagem}\n`);
  process.exit(1);
}
const hostDe = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
};

const origemUrl = process.env.ORIGEM_DATABASE_URL ?? "";
const destinoUrl = process.env.DATABASE_URL ?? "";
if (!LOCAIS.includes(hostDe(origemUrl))) falhar("ORIGEM_DATABASE_URL precisa ser o PostgreSQL local.");
const hostDestino = hostDe(destinoUrl);
if (!hostDestino) falhar("DATABASE_URL (destino) ausente ou inválida.");
if (!LOCAIS.includes(hostDestino)) {
  if (!process.argv.includes("--producao")) falhar(`${hostDestino} não é local: exige --producao (e autorização explícita).`);
  const leitor = createInterface({ input: process.stdin, output: process.stdout });
  const resposta = (await leitor.question(`Banco REMOTO (${hostDestino}). Digite "PRODUCTION" para continuar: `)).trim();
  leitor.close();
  if (resposta !== "PRODUCTION") falhar("Cancelado. Nada foi alterado.");
}
const argumento = (nome: string) => process.argv.find((a) => a.startsWith(`--${nome}=`))?.slice(nome.length + 3);
const somenteImagens = process.argv.includes("--somente-imagens");
const simular = process.argv.includes("--simular");
const filtro = argumento("somente");
const escolhidas: readonly Demonstracao[] = (() => {
  if (filtro === undefined) return DEMONSTRACOES;
  const nomes = filtro.split(",").map((parte) => parte.trim().replace(/^@/, "").toLowerCase()).filter(Boolean);
  if (nomes.length === 0) falhar("--somente vazio: informe ao menos uma demonstração.");
  const desconhecidas = nomes.filter((nome) => !ehDemonstracao(nome));
  if (desconhecidas.length > 0) falhar(`--somente: ${desconhecidas.join(", ")} não é demonstração (${DEMONSTRACOES.join(", ")}).`);
  return [...new Set(nomes.filter(ehDemonstracao))];
})();
console.log(`Demonstrações: ${escolhidas.join(", ")} · modo: ${somenteImagens ? "SÓ IMAGENS" : "completo"}${simular ? " · SIMULAÇÃO (nada é gravado)" : ""}`);
const operador = process.argv.find((a) => a.startsWith("--operador="))?.slice("--operador=".length).replace(/^@/, "").toLowerCase();
if (!operador) falhar("Informe a conta operadora: --operador=<@usuario>");

const local = (() => {
  const { R2_CONTA_ID, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_URL_PUBLICA } = process.env;
  if (!R2_URL_PUBLICA || !R2_CONTA_ID || !R2_BUCKET || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) falhar("armazenamento local (R2_*) não configurado.");
  return R2_URL_PUBLICA.replace(/\/+$/, "");
})();
const destino = (() => {
  const { DESTINO_R2_CONTA_ID, DESTINO_R2_BUCKET, DESTINO_R2_ACCESS_KEY_ID, DESTINO_R2_SECRET_ACCESS_KEY, DESTINO_R2_URL_PUBLICA } = process.env;
  if (!DESTINO_R2_CONTA_ID || !DESTINO_R2_BUCKET || !DESTINO_R2_ACCESS_KEY_ID || !DESTINO_R2_SECRET_ACCESS_KEY || !DESTINO_R2_URL_PUBLICA) {
    falhar("armazenamento do destino (DESTINO_R2_*) não configurado.");
  }
  if (DESTINO_R2_BUCKET === process.env.R2_BUCKET) falhar("o bucket de destino é o mesmo da origem.");
  return {
    armazenamento: criarArmazenamentoR2({
      contaId: DESTINO_R2_CONTA_ID,
      bucket: DESTINO_R2_BUCKET,
      accessKeyId: DESTINO_R2_ACCESS_KEY_ID,
      secretAccessKey: DESTINO_R2_SECRET_ACCESS_KEY,
      urlPublica: DESTINO_R2_URL_PUBLICA,
    }),
    publica: DESTINO_R2_URL_PUBLICA.replace(/\/+$/, ""),
  };
})();

const enderecoDe = (base: string, chave: string) => `${base}/${chave.split("/").map(encodeURIComponent).join("/")}`;

// Mesma chave no destino; só WebP (o padrão do pipeline de imagens), conferido pelos bytes.
async function transferirImagem(chave: string): Promise<"enviada" | "existente" | "a-enviar"> {
  const noDestino = await fetch(enderecoDe(destino.publica, chave), { method: "HEAD" });
  if (noDestino.ok) return "existente";
  if (simular) {
    const naOrigem = await fetch(enderecoDe(local, chave), { method: "HEAD" });
    if (!naOrigem.ok) throw new Error(`imagem ausente na origem (${naOrigem.status}): ${chave}`);
    return "a-enviar";
  }
  const resposta = await fetch(enderecoDe(local, chave));
  if (!resposta.ok) throw new Error(`imagem ausente na origem (${resposta.status}): ${chave}`);
  const conteudo = Buffer.from(await resposta.arrayBuffer());
  if (conteudo.subarray(0, 4).toString("latin1") !== "RIFF" || conteudo.subarray(8, 12).toString("latin1") !== "WEBP") throw new Error(`não é WebP: ${chave}`);
  await destino.armazenamento.salvar({ chave, conteudo, tipoConteudo: "image/webp" });
  return "enviada";
}

type Linha = Record<string, unknown>;
const origem = criarConexaoBanco(origemUrl);
const alvo = criarConexaoBanco(destinoUrl);
const linhas = async (consulta: ReturnType<typeof sql>) => (await origem.banco.execute(consulta)).rows as Linha[];

// Empresa de demonstração já existente no destino (nunca criada por aqui).
async function empresaNoDestino(nomeUsuario: string): Promise<{ empresaId: string; identidadeId: string } | null> {
  const [linha] = (await alvo.banco.execute(sql`select empresa_id, id from identidades where nome_usuario = ${nomeUsuario} and tipo = 'empresarial'`)).rows as Linha[];
  return linha && typeof linha.empresa_id === "string" && typeof linha.id === "string" ? { empresaId: linha.empresa_id, identidadeId: linha.id } : null;
}

// A coluna do layout só existe com a migration 0088 aplicada no destino.
async function colunaLayoutNoDestino(): Promise<boolean> {
  const [linha] = (await alvo.banco.execute(sql`select 1 as existe from information_schema.columns where table_name = 'empresas' and column_name = 'layout_compra_rapida'`)).rows as Linha[];
  return Boolean(linha);
}

const normalizar = (texto: unknown) => String(texto ?? "").trim().toLocaleLowerCase("pt-BR");

/*
 * SÓ IMAGENS. Pareia cada produto da origem com o do destino (mesmo id na mesma empresa; senão, nome
 * ÚNICO igual) e troca só `imagem_chave`, depois de o WebP estar no destino. Tudo o mais fica como está.
 */
async function transferirSoImagens(nomeUsuario: Demonstracao): Promise<void> {
  const noDestino = await empresaNoDestino(nomeUsuario);
  if (!noDestino) falhar(`@${nomeUsuario} não existe no destino: o modo --somente-imagens não cria empresa.`);
  const [perfil] = await linhas(sql`select e.id, i.foto_chave from identidades i join empresas e on e.id = i.empresa_id where i.nome_usuario = ${nomeUsuario} and i.tipo = 'empresarial'`);
  if (!perfil) falhar(`@${nomeUsuario} não existe na origem.`);
  const produtosOrigem = await linhas(sql`select id, nome, imagem_chave from produtos where empresa_id = ${String(perfil.id)} and imagem_chave is not null`);
  const produtosDestino = (await alvo.banco.execute(sql`select id, nome, imagem_chave from produtos where empresa_id = ${noDestino.empresaId}`)).rows as Linha[];
  const [identidadeDestino] = (await alvo.banco.execute(sql`select foto_chave from identidades where id = ${noDestino.identidadeId}`)).rows as Linha[];

  const porId = new Map(produtosDestino.map((p) => [String(p.id), p]));
  const porNome = new Map<string, Linha | null>();
  for (const p of produtosDestino) porNome.set(normalizar(p.nome), porNome.has(normalizar(p.nome)) ? null : p);

  const trocas: { produtoId: string; chave: string }[] = [];
  const semPar: string[] = [];
  let iguais = 0;
  for (const p of produtosOrigem) {
    const par = porId.get(String(p.id)) ?? porNome.get(normalizar(p.nome)) ?? null;
    if (!par) {
      semPar.push(String(p.nome));
      continue;
    }
    if (par.imagem_chave === p.imagem_chave) iguais++;
    else trocas.push({ produtoId: String(par.id), chave: String(p.imagem_chave) });
  }
  const fotoPerfil = !identidadeDestino?.foto_chave && typeof perfil.foto_chave === "string" && perfil.foto_chave ? perfil.foto_chave : null;

  // Imagens primeiro: o banco só passa a apontar para chaves que já existem no destino.
  const chaves = [...new Set([...trocas.map((t) => t.chave), ...(fotoPerfil ? [fotoPerfil] : [])])];
  let enviadas = 0;
  for (const chave of chaves) if ((await transferirImagem(chave)) !== "existente") enviadas++;

  if (!simular) {
    await alvo.banco.transaction(async (tx) => {
      for (const { produtoId, chave } of trocas) {
        await tx.execute(sql`update produtos set imagem_chave = ${chave}, atualizado_em = now() where id = ${produtoId} and empresa_id = ${noDestino.empresaId}`);
      }
      if (fotoPerfil) {
        await tx.execute(sql`update identidades set foto_chave = ${fotoPerfil}, atualizado_em = now() where id = ${noDestino.identidadeId} and foto_chave is null`);
      }
    });
  }
  console.log(
    `@${nomeUsuario}${simular ? " (simulação)" : ""}: ${trocas.length} produtos ${simular ? "teriam" : "com"} imagem nova, ${iguais} já iguais, ` +
      `${chaves.length} imagens (${enviadas} ${simular ? "a enviar" : "enviadas agora"})${fotoPerfil ? ", foto da empresa (destino sem foto)" : ""}.`,
  );
  if (semPar.length > 0) console.log(`  Sem par no destino (nada feito): ${semPar.join("; ")}`);
}

try {
  const [conta] = await alvo.banco
    .select({ usuarioId: identidades.usuarioId })
    .from(identidades)
    .leftJoin(identidadesVisitantes, eq(identidadesVisitantes.identidadeId, identidades.id))
    .where(and(eq(identidades.nomeUsuario, operador), eq(identidades.tipo, "pessoal"), isNull(identidadesVisitantes.identidadeId)));
  if (!conta?.usuarioId) falhar(`nenhuma conta com identidade pessoal @${operador} no destino.`);
  const usuarioId = conta.usuarioId;

  for (const nomeUsuario of escolhidas) {
    if (somenteImagens) {
      await transferirSoImagens(nomeUsuario);
      continue;
    }
    const [perfil] = await linhas(sql`
      select e.id, e.status, e.fuso_horario, to_jsonb(e) ->> 'layout_compra_rapida' as layout_compra_rapida, e.horario_funcionamento_ativo, e.tipo_empresa_id, e.tipo_descricao,
             i.nome_exibicao, i.foto_chave, i.frase_status, i.cidade, i.sobre
      from identidades i join empresas e on e.id = i.empresa_id
      where i.nome_usuario = ${nomeUsuario} and i.tipo = 'empresarial'`);
    if (!perfil) falhar(`@${nomeUsuario} não existe na origem.`);
    const empresaOrigem = String(perfil.id);

    const existente = await empresaNoDestino(nomeUsuario);
    const resultado = simular
      ? existente
        ? { tipo: "existente" as const, ...existente }
        : { tipo: "criada" as const, empresaId: "", identidadeId: "" }
      : await provisionarEmpresaDeAtendimento(alvo.banco, usuarioId, { nome: String(perfil.nome_exibicao), nomeUsuario });
    if (resultado.tipo !== "criada" && resultado.tipo !== "existente") falhar(`@${nomeUsuario} indisponível no destino (${resultado.tipo}).`);
    const { empresaId, identidadeId } = resultado;

    const capacidades = await linhas(sql`select capacidade::text as capacidade, origem::text as origem from capacidades_empresa where empresa_id = ${empresaOrigem}`);
    const categorias = await linhas(sql`select id, nome, posicao from categorias_produto where empresa_id = ${empresaOrigem}`);
    const produtos = await linhas(sql`
      select id, nome, descricao, preco_centavos, disponibilidade::text as disponibilidade, categoria_id, imagem_chave, compra_rapida, dias_semana
      from produtos where empresa_id = ${empresaOrigem}`);
    const periodos = await linhas(sql`select dia_semana, inicio::text as inicio, fim::text as fim from periodos_funcionamento_empresa where empresa_id = ${empresaOrigem}`);
    const montagens = await linhas(sql`select count(*)::int as total from grupos_opcoes_produto where empresa_id = ${empresaOrigem}`);
    if (Number(montagens[0]?.total) > 0) falhar(`@${nomeUsuario} tem grupos de opções: não previstos nesta transferência.`);

    // Imagens primeiro: o banco só passa a apontar para chaves que já existem no destino.
    const chaves = [perfil.foto_chave, ...produtos.map((p) => p.imagem_chave)].filter((c): c is string => typeof c === "string" && c.length > 0);
    let enviadas = 0;
    for (const chave of chaves) if ((await transferirImagem(chave)) !== "existente") enviadas++;
    if (simular) {
      console.log(`@${nomeUsuario} (simulação): ${resultado.tipo === "criada" ? "SERIA CRIADA" : "existente"}; ${produtos.length} produtos, ${categorias.length} categorias, ${periodos.length} horários, ${chaves.length} imagens (${enviadas} a enviar).`);
      continue;
    }
    const destinoTemLayout = await colunaLayoutNoDestino();

    await alvo.banco.transaction(async (tx) => {
      await tx.execute(sql`
        update empresas set status = ${perfil.status}::status_empresa, fuso_horario = ${perfil.fuso_horario},
          horario_funcionamento_ativo = ${perfil.horario_funcionamento_ativo}, tipo_empresa_id = ${perfil.tipo_empresa_id},
          tipo_descricao = ${perfil.tipo_descricao}, atualizado_em = now()
        where id = ${empresaId}`);
      if (destinoTemLayout && (perfil.layout_compra_rapida === "lista" || perfil.layout_compra_rapida === "grade")) {
        await tx.execute(sql`update empresas set layout_compra_rapida = ${perfil.layout_compra_rapida}::layout_compra_rapida where id = ${empresaId}`);
      }
      await tx.execute(sql`
        update identidades set nome_exibicao = ${perfil.nome_exibicao}, foto_chave = ${perfil.foto_chave}, frase_status = ${perfil.frase_status},
          cidade = ${perfil.cidade}, sobre = ${perfil.sobre}, atualizado_em = now()
        where id = ${identidadeId}`);
      // Todas de uma vez: o gatilho de dependências (pedidos → catálogo, canal) confere o conjunto.
      for (const { capacidade, origem: de } of capacidades) {
        await tx.execute(sql`insert into capacidades_empresa (empresa_id, capacidade, origem)
          values (${empresaId}, ${capacidade}::capacidade_empresa, ${de}::origem_capacidade_empresa) on conflict do nothing`);
      }
      for (const c of categorias) {
        await tx.execute(sql`insert into categorias_produto (id, empresa_id, nome, posicao) values (${c.id}, ${empresaId}, ${c.nome}, ${c.posicao})
          on conflict (id) do update set nome = excluded.nome, posicao = excluded.posicao, atualizado_em = now()
          where categorias_produto.empresa_id = excluded.empresa_id`);
      }
      for (const p of produtos) {
        const dias = Array.isArray(p.dias_semana) ? sql`${`{${p.dias_semana.join(",")}}`}::smallint[]` : sql`null`;
        await tx.execute(sql`insert into produtos (id, empresa_id, nome, descricao, preco_centavos, disponibilidade, categoria_id, imagem_chave, compra_rapida, dias_semana)
          values (${p.id}, ${empresaId}, ${p.nome}, ${p.descricao}, ${p.preco_centavos}, ${p.disponibilidade}::disponibilidade_produto, ${p.categoria_id}, ${p.imagem_chave}, ${p.compra_rapida}, ${dias})
          on conflict (id) do update set nome = excluded.nome, descricao = excluded.descricao, preco_centavos = excluded.preco_centavos,
            disponibilidade = excluded.disponibilidade, categoria_id = excluded.categoria_id, imagem_chave = excluded.imagem_chave,
            compra_rapida = excluded.compra_rapida, dias_semana = excluded.dias_semana, atualizado_em = now()
          where produtos.empresa_id = excluded.empresa_id`);
      }
      await tx.execute(sql`delete from periodos_funcionamento_empresa where empresa_id = ${empresaId}`);
      for (const h of periodos) {
        await tx.execute(sql`insert into periodos_funcionamento_empresa (empresa_id, dia_semana, inicio, fim) values (${empresaId}, ${h.dia_semana}, ${h.inicio}::time, ${h.fim}::time)`);
      }
    });

    const [conferencia] = (await alvo.banco.execute(sql`select
        (select count(*)::int from produtos where empresa_id = ${empresaId}) as produtos,
        (select count(*)::int from categorias_produto where empresa_id = ${empresaId}) as categorias,
        (select count(*)::int from periodos_funcionamento_empresa where empresa_id = ${empresaId}) as horarios`)).rows as Linha[];
    if (Number(conferencia?.produtos) !== produtos.length || Number(conferencia?.categorias) !== categorias.length) {
      falhar(`@${nomeUsuario}: contagem no destino não confere (${JSON.stringify(conferencia)}).`);
    }
    console.log(
      `@${nomeUsuario}: ${resultado.tipo}; ${produtos.length} produtos, ${categorias.length} categorias, ${periodos.length} horários, ` +
        `${capacidades.length} capacidades, ${chaves.length} imagens (${enviadas} enviadas agora).`,
    );
  }
} finally {
  await origem.encerrar();
  await alvo.encerrar();
}
