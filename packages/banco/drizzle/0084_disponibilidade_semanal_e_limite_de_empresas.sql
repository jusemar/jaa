-- DISPONIBILIDADE SEMANAL DE PRODUTOS e EXCEÇÃO AO TETO DE EMPRESAS POR CONTA — só acrescenta.
-- `produtos.dias_semana` NULL = todos os dias (todo produto existente continua como estava).
-- `limites_empresas_conta` vazia = regra geral para todas as contas. Ver docs/empresas-catalogo-pedidos.md.
CREATE TABLE "limites_empresas_conta" (
	"usuario_id" text PRIMARY KEY NOT NULL,
	"maximo_empresas_criadas" smallint NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "limites_empresas_conta_maximo_valido" CHECK ("limites_empresas_conta"."maximo_empresas_criadas" between 1 and 20)
);
--> statement-breakpoint
ALTER TABLE "produtos" ADD COLUMN "dias_semana" smallint[];--> statement-breakpoint
ALTER TABLE "limites_empresas_conta" ADD CONSTRAINT "limites_empresas_conta_usuario_id_users_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "produtos" ADD CONSTRAINT "produtos_dias_semana_validos" CHECK ("produtos"."dias_semana" is null or (cardinality("produtos"."dias_semana") between 1 and 7 and "produtos"."dias_semana" <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]));