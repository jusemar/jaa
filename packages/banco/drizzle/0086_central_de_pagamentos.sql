-- CENTRAL DE PAGAMENTOS — só acrescenta (tabelas novas), nenhum dado existente alterado.
-- `ativacoes_provedor_pagamento`: provedor ATIVO ou desativado por empresa (sem linha = ativo, então o Pix
-- direto de quem nunca mexeu continua igual). `conexoes_provedor_pagamento`: conexão OAuth com provedor
-- externo (Mercado Pago, E3), tokens CIFRADOS. `autorizacoes_oauth_pagamento`: `state` (hash) + PKCE, uso
-- único e prazo curto. `eventos_provedor_pagamento`: rastro mínimo. Ver docs/pagamentos.md.
CREATE TYPE "public"."acao_provedor_pagamento" AS ENUM('ativado', 'desativado', 'conectado', 'reconectado', 'desconectado');--> statement-breakpoint
CREATE TYPE "public"."provedor_pagamento" AS ENUM('pix_direto', 'mercado_pago');--> statement-breakpoint
CREATE TABLE "ativacoes_provedor_pagamento" (
	"empresa_id" uuid NOT NULL,
	"provedor" "provedor_pagamento" NOT NULL,
	"ativo" boolean NOT NULL,
	"atualizado_por_usuario_id" text,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ativacoes_provedor_pagamento_empresa_id_provedor_pk" PRIMARY KEY("empresa_id","provedor")
);
--> statement-breakpoint
CREATE TABLE "autorizacoes_oauth_pagamento" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"estado_hash" text NOT NULL,
	"empresa_id" uuid NOT NULL,
	"provedor" "provedor_pagamento" NOT NULL,
	"usuario_id" text NOT NULL,
	"code_verifier_cifrado" text NOT NULL,
	"expira_em" timestamp with time zone NOT NULL,
	"usado_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "autorizacoes_oauth_pagamento_hash_valido" CHECK ("autorizacoes_oauth_pagamento"."estado_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "conexoes_provedor_pagamento" (
	"empresa_id" uuid NOT NULL,
	"provedor" "provedor_pagamento" NOT NULL,
	"conta_externa_id" text NOT NULL,
	"access_token_cifrado" text NOT NULL,
	"refresh_token_cifrado" text,
	"escopo" text,
	"modo_teste" boolean NOT NULL,
	"expira_em" timestamp with time zone,
	"conectado_por_usuario_id" text,
	"conectado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conexoes_provedor_pagamento_empresa_id_provedor_pk" PRIMARY KEY("empresa_id","provedor"),
	CONSTRAINT "conexoes_provedor_pagamento_conta_valida" CHECK (char_length("conexoes_provedor_pagamento"."conta_externa_id") between 1 and 64)
);
--> statement-breakpoint
CREATE TABLE "eventos_provedor_pagamento" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"provedor" "provedor_pagamento" NOT NULL,
	"acao" "acao_provedor_pagamento" NOT NULL,
	"usuario_id" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ativacoes_provedor_pagamento" ADD CONSTRAINT "ativacoes_provedor_pagamento_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ativacoes_provedor_pagamento" ADD CONSTRAINT "ativacoes_provedor_pagamento_atualizado_por_usuario_id_users_id_fk" FOREIGN KEY ("atualizado_por_usuario_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "autorizacoes_oauth_pagamento" ADD CONSTRAINT "autorizacoes_oauth_pagamento_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "autorizacoes_oauth_pagamento" ADD CONSTRAINT "autorizacoes_oauth_pagamento_usuario_id_users_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conexoes_provedor_pagamento" ADD CONSTRAINT "conexoes_provedor_pagamento_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conexoes_provedor_pagamento" ADD CONSTRAINT "conexoes_provedor_pagamento_conectado_por_usuario_id_users_id_fk" FOREIGN KEY ("conectado_por_usuario_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eventos_provedor_pagamento" ADD CONSTRAINT "eventos_provedor_pagamento_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eventos_provedor_pagamento" ADD CONSTRAINT "eventos_provedor_pagamento_usuario_id_users_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "autorizacoes_oauth_pagamento_estado_unico" ON "autorizacoes_oauth_pagamento" USING btree ("estado_hash");--> statement-breakpoint
CREATE INDEX "autorizacoes_oauth_pagamento_empresa_idx" ON "autorizacoes_oauth_pagamento" USING btree ("empresa_id","criado_em");--> statement-breakpoint
CREATE INDEX "conexoes_provedor_pagamento_conta_idx" ON "conexoes_provedor_pagamento" USING btree ("provedor","conta_externa_id");--> statement-breakpoint
CREATE INDEX "eventos_provedor_pagamento_empresa_idx" ON "eventos_provedor_pagamento" USING btree ("empresa_id","criado_em");