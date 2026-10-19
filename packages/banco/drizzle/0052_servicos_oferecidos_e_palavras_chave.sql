-- MOTOR PROFISSIONAL: SERVIÇOS OFERECIDOS (criados pelo profissional, com preço em centavos e duração,
-- dentro de uma atividade do perfil) e PALAVRAS-CHAVE livres do perfil (até 10, regra do servidor).
-- Nenhum dos dois altera o catálogo global. Colunas normalizadas + GIN de trigramas preparam a busca.
CREATE TABLE "servicos_oferecidos" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"perfil_id" uuid NOT NULL,
	"servico_perfil_id" uuid NOT NULL,
	"nome" text NOT NULL,
	"nome_normalizado" text GENERATED ALWAYS AS (jaa_normalizar(nome)) STORED NOT NULL,
	"descricao" text,
	"preco_centavos" integer NOT NULL,
	"duracao_minutos" integer NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"ordem" integer DEFAULT 0 NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "servicos_oferecidos_nome_valido" CHECK (char_length("servicos_oferecidos"."nome") between 1 and 60 and "servicos_oferecidos"."nome" = btrim("servicos_oferecidos"."nome")),
	CONSTRAINT "servicos_oferecidos_descricao_valida" CHECK ("servicos_oferecidos"."descricao" is null or (char_length("servicos_oferecidos"."descricao") between 1 and 300 and "servicos_oferecidos"."descricao" = btrim("servicos_oferecidos"."descricao"))),
	CONSTRAINT "servicos_oferecidos_preco_positivo" CHECK ("servicos_oferecidos"."preco_centavos" > 0),
	CONSTRAINT "servicos_oferecidos_duracao_valida" CHECK ("servicos_oferecidos"."duracao_minutos" between 5 and 720),
	CONSTRAINT "servicos_oferecidos_ordem_valida" CHECK ("servicos_oferecidos"."ordem" >= 0)
);
--> statement-breakpoint
CREATE TABLE "palavras_chave_perfil" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"perfil_id" uuid NOT NULL,
	"termo" text NOT NULL,
	"termo_normalizado" text GENERATED ALWAYS AS (jaa_normalizar(termo)) STORED NOT NULL,
	"termo_compacto" text GENERATED ALWAYS AS (regexp_replace(jaa_normalizar(termo), '[^a-z0-9]', '', 'g')) STORED NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "palavras_chave_perfil_termo_valido" CHECK (char_length("palavras_chave_perfil"."termo") between 2 and 40 and "palavras_chave_perfil"."termo" = btrim("palavras_chave_perfil"."termo") and "palavras_chave_perfil"."termo" !~ '\s{2,}'),
	CONSTRAINT "palavras_chave_perfil_compacto_valido" CHECK (char_length("palavras_chave_perfil"."termo_compacto") >= 2)
);
--> statement-breakpoint
ALTER TABLE "servicos_oferecidos" ADD CONSTRAINT "servicos_oferecidos_atividade_do_perfil_fk" FOREIGN KEY ("servico_perfil_id","perfil_id") REFERENCES "public"."servicos_perfil"("id","perfil_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "palavras_chave_perfil" ADD CONSTRAINT "palavras_chave_perfil_perfil_id_perfis_profissionais_id_fk" FOREIGN KEY ("perfil_id") REFERENCES "public"."perfis_profissionais"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "servicos_oferecidos_nome_por_atividade_unico" ON "servicos_oferecidos" USING btree ("servico_perfil_id","nome_normalizado");--> statement-breakpoint
CREATE INDEX "servicos_oferecidos_atividade_ordem_idx" ON "servicos_oferecidos" USING btree ("servico_perfil_id","ordem");--> statement-breakpoint
CREATE INDEX "servicos_oferecidos_nome_trgm" ON "servicos_oferecidos" USING gin ("nome_normalizado" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "palavras_chave_perfil_unica" ON "palavras_chave_perfil" USING btree ("perfil_id","termo_compacto");--> statement-breakpoint
CREATE INDEX "palavras_chave_perfil_trgm" ON "palavras_chave_perfil" USING gin ("termo_normalizado" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "palavras_chave_perfil_compacto_idx" ON "palavras_chave_perfil" USING btree ("termo_compacto");