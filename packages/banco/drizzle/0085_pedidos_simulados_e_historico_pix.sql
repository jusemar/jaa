-- PEDIDOS SIMULADOS e HISTÓRICO DA CHAVE PIX — só acrescenta, nenhum dado apagado.
-- `pedidos.simulado`: marca PERMANENTE dos pedidos do antigo modo demonstração da Compra Rápida (sem
-- Pix), para que nunca sejam confundidos com vendas reais depois que a demonstração acabar.
-- `alteracoes_recebimento_pix`: quem cadastrou, alterou ou removeu a chave Pix da empresa, e quando
-- (só o final da chave). Ver docs/empresas-catalogo-pedidos.md.
CREATE TYPE "public"."acao_recebimento_pix" AS ENUM('cadastrada', 'alterada', 'removida');--> statement-breakpoint
CREATE TABLE "alteracoes_recebimento_pix" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"usuario_id" text,
	"acao" "acao_recebimento_pix" NOT NULL,
	"tipo_chave" "tipo_chave_pix" NOT NULL,
	"final_chave" text NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "alteracoes_recebimento_pix_final_curto" CHECK (char_length("alteracoes_recebimento_pix"."final_chave") between 1 and 4)
);
--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "simulado" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "alteracoes_recebimento_pix" ADD CONSTRAINT "alteracoes_recebimento_pix_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alteracoes_recebimento_pix" ADD CONSTRAINT "alteracoes_recebimento_pix_usuario_id_users_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "alteracoes_recebimento_pix_empresa_idx" ON "alteracoes_recebimento_pix" USING btree ("empresa_id","criado_em");--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_simulado_so_compra_rapida" CHECK (not "pedidos"."simulado" or "pedidos"."origem"::text = 'compra_rapida');--> statement-breakpoint
-- Histórico: pedido da Compra Rápida SEM cobrança Pix congelada só pode ter vindo da demonstração (todo
-- pedido real recebe o BR Code na criação). Idempotente.
UPDATE "pedidos" SET "simulado" = true WHERE "origem"::text = 'compra_rapida' AND NOT "simulado" AND NOT EXISTS (SELECT 1 FROM "cobrancas_pix" c WHERE c."pedido_id" = "pedidos"."id");
