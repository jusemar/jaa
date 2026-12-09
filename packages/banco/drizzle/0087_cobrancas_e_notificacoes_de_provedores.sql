-- COBRANÇAS E NOTIFICAÇÕES DE PROVEDORES (Central de Pagamentos, E4) — só acrescenta, nenhum dado alterado.
-- `cobrancas_provedor_pagamento`: cobrança Pix num provedor externo (Mercado Pago), no máximo uma EM ABERTO
-- por pedido; o id é a chave de idempotência e a referência externa. `notificacoes_provedor_pagamento`:
-- webhooks gravados antes de responder e processados depois (a verdade vem da consulta ao provedor).
-- `conexoes_provedor_pagamento.revogada_em`: autorização desfeita pela empresa no provedor. Ver docs/pagamentos.md.
CREATE TYPE "public"."situacao_cobranca_provedor" AS ENUM('criando', 'pendente', 'paga', 'expirada', 'cancelada', 'estornada', 'falhou');--> statement-breakpoint
ALTER TYPE "public"."acao_provedor_pagamento" ADD VALUE 'renovado';--> statement-breakpoint
ALTER TYPE "public"."acao_provedor_pagamento" ADD VALUE 'revogado';--> statement-breakpoint
CREATE TABLE "cobrancas_provedor_pagamento" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"pedido_id" uuid NOT NULL,
	"provedor" "provedor_pagamento" NOT NULL,
	"conta_externa_id" text NOT NULL,
	"modo_teste" boolean NOT NULL,
	"id_externo" text,
	"valor_centavos" integer NOT NULL,
	"situacao" "situacao_cobranca_provedor" DEFAULT 'criando' NOT NULL,
	"status_externo" text,
	"detalhe_externo" text,
	"copia_e_cola" text,
	"email_pagador_cifrado" text,
	"expira_em" timestamp with time zone,
	"paga_em" timestamp with time zone,
	"pagamento_excedente" boolean DEFAULT false NOT NULL,
	"consultada_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cobrancas_provedor_pagamento_valor_positivo" CHECK ("cobrancas_provedor_pagamento"."valor_centavos" > 0),
	CONSTRAINT "cobrancas_provedor_pagamento_paga_tem_data" CHECK ("cobrancas_provedor_pagamento"."situacao" <> 'paga' or "cobrancas_provedor_pagamento"."paga_em" is not null)
);
--> statement-breakpoint
CREATE TABLE "notificacoes_provedor_pagamento" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"provedor" "provedor_pagamento" NOT NULL,
	"chave" text NOT NULL,
	"tipo" text NOT NULL,
	"acao" text,
	"recurso_id" text,
	"conta_externa_id" text,
	"recebida_em" timestamp with time zone DEFAULT now() NOT NULL,
	"processada_em" timestamp with time zone,
	"tentativas" integer DEFAULT 0 NOT NULL,
	"proxima_tentativa_em" timestamp with time zone DEFAULT now() NOT NULL,
	"ultimo_erro" text,
	CONSTRAINT "notificacoes_provedor_pagamento_chave_curta" CHECK (char_length("notificacoes_provedor_pagamento"."chave") between 1 and 200)
);
--> statement-breakpoint
ALTER TABLE "conexoes_provedor_pagamento" ADD COLUMN "revogada_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cobrancas_provedor_pagamento" ADD CONSTRAINT "cobrancas_provedor_pagamento_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobrancas_provedor_pagamento" ADD CONSTRAINT "cobrancas_provedor_pagamento_pedido_id_pedidos_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedidos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cobrancas_provedor_pagamento_externo_unico" ON "cobrancas_provedor_pagamento" USING btree ("provedor","id_externo");--> statement-breakpoint
CREATE UNIQUE INDEX "cobrancas_provedor_pagamento_uma_aberta_por_pedido" ON "cobrancas_provedor_pagamento" USING btree ("pedido_id") WHERE "cobrancas_provedor_pagamento"."situacao" in ('criando', 'pendente');--> statement-breakpoint
CREATE INDEX "cobrancas_provedor_pagamento_pendentes_idx" ON "cobrancas_provedor_pagamento" USING btree ("consultada_em") WHERE "cobrancas_provedor_pagamento"."situacao" in ('criando', 'pendente');--> statement-breakpoint
CREATE INDEX "cobrancas_provedor_pagamento_empresa_idx" ON "cobrancas_provedor_pagamento" USING btree ("empresa_id","criado_em");--> statement-breakpoint
CREATE UNIQUE INDEX "notificacoes_provedor_pagamento_chave_unica" ON "notificacoes_provedor_pagamento" USING btree ("provedor","chave");--> statement-breakpoint
CREATE INDEX "notificacoes_provedor_pagamento_pendentes_idx" ON "notificacoes_provedor_pagamento" USING btree ("proxima_tentativa_em") WHERE "notificacoes_provedor_pagamento"."processada_em" is null;