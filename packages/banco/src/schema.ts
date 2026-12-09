// Ponto único de exportação das tabelas e relações do Jaa.
// Cada domínio define suas tabelas em src/tabelas/<dominio>/ e as reexporta aqui.

// Gerado pela CLI oficial do Better Auth; não editar manualmente.
// Regenerar após mudar opções que afetam tabelas: npm run autenticacao:gerar-schema -w @jaa/api
// Nomes de tabelas/campos seguem a biblioteca (exceção prevista no CLAUDE.md).
export * from "./tabelas/autenticacao/better-auth.js";
// Tabela própria do Jaa (segue as convenções do projeto): dispositivos autorizados a entrar com PIN.
export * from "./tabelas/autenticacao/dispositivos-autorizados.js";

export * from "./tabelas/empresas/tipos-empresa.js";
export * from "./tabelas/empresas/empresas.js";
export * from "./tabelas/empresas/capacidades-empresa.js";
export * from "./tabelas/empresas/membros-empresa.js";
export * from "./tabelas/empresas/limites-empresas-conta.js";
export * from "./tabelas/empresas/periodos-funcionamento-empresa.js";
export * from "./tabelas/empresas/relacoes.js";

export * from "./tabelas/produtos/categorias-produto.js";
export * from "./tabelas/produtos/produtos.js";
export * from "./tabelas/produtos/grupos-opcoes-produto.js";
export * from "./tabelas/produtos/opcoes-produto.js";
export * from "./tabelas/produtos/opcoes-produto-dias.js";
export * from "./tabelas/produtos/relacoes.js";

export * from "./tabelas/enderecos/enderecos-cliente.js";
export * from "./tabelas/enderecos/relacoes.js";
export * from "./tabelas/pedidos/pedidos.js";
export * from "./tabelas/empresas/bases-empresa.js";
export * from "./tabelas/entregas/entregadores-empresa.js";
export * from "./tabelas/entregas/historico-fila.js";
export * from "./tabelas/entregas/atribuicoes-entrega.js";
export * from "./tabelas/entregas/zonas-entrega.js";
export * from "./tabelas/entregas/configuracoes-despacho.js";
export * from "./tabelas/entregas/saidas-entrega.js";
export * from "./tabelas/entregas/consumos-roteamento.js";
export * from "./tabelas/entregas/posicoes-saida.js";
export * from "./tabelas/entregas/paradas-saida.js";
export * from "./tabelas/entregas/recusas-saida.js";
export * from "./tabelas/entregas/relacoes.js";
export * from "./tabelas/pedidos/destinos-pedido.js";
export * from "./tabelas/pedidos/itens-pedido.js";
export * from "./tabelas/pedidos/escolhas-item-pedido.js";
export * from "./tabelas/pedidos/historico-status-pedido.js";
export * from "./tabelas/pedidos/relacoes.js";

export * from "./tabelas/identidades/identidades.js";
export * from "./tabelas/identidades/preferencias-identidade.js";
export * from "./tabelas/identidades/excecoes-privacidade.js";
export * from "./tabelas/identidades/bloqueios-identidade.js";
export * from "./tabelas/identidades/identidades-visitantes.js";
export * from "./tabelas/identidades/identidades-oficiais.js";
export * from "./tabelas/contatos/contatos.js";
export * from "./tabelas/contatos/relacoes.js";
export * from "./tabelas/identidades/relacoes.js";

export * from "./tabelas/conversas/conversas.js";
export * from "./tabelas/conversas/participantes-conversa.js";
export * from "./tabelas/conversas/relacoes.js";

export * from "./tabelas/mensagens/mensagens.js";
export * from "./tabelas/mensagens/anexos-mensagem.js";
export * from "./tabelas/mensagens/recebimentos-mensagem.js";
export * from "./tabelas/mensagens/mensagens-excluidas-para-identidade.js";
export * from "./tabelas/mensagens/relacoes.js";

// Agenda: a dona da configuração, bloqueios, atividades com serviços e agendamentos (de uma identidade).
export * from "./tabelas/agendas/agendas.js";

// Motor Profissional (Camada 1): território, taxonomia, perfil profissional e áreas de atuação.
export * from "./tabelas/territorio/municipios.js";
export * from "./tabelas/profissionais/taxonomia.js";
export * from "./tabelas/profissionais/perfis-profissionais.js";
export * from "./tabelas/profissionais/areas-atuacao.js";
export * from "./tabelas/profissionais/servicos-oferecidos.js";
export * from "./tabelas/profissionais/palavras-chave-perfil.js";
export * from "./tabelas/profissionais/agenda.js";

// Vínculo profissional ↔ empresa (equipe): propostas versionadas, ofertas e grade do vínculo.
export * from "./tabelas/equipe/vinculos-profissionais.js";

// Agendamento Jaa (reserva de horário de um serviço oferecido).
export * from "./tabelas/agendamentos/agendamentos.js";
export * from "./tabelas/agendamentos/atendimentos.js";
export * from "./tabelas/financeiro/financeiro.js";
export * from "./tabelas/notificacoes/notificacoes.js";
export * from "./tabelas/notificacoes/dispositivos-push.js";
export * from "./tabelas/notificacoes/preferencias-push.js";

// Pix direto (0083): recebimento da empresa e cobrança congelada por pedido.
export * from "./tabelas/pix/pix.js";

// Central de Pagamentos (0086/0087): ativação, conexão OAuth, rastro, cobranças e notificações de provedores.
export * from "./tabelas/pagamentos/pagamentos.js";
