-- COMPRA RÁPIDA — RETIRADA NO LOCAL (ver docs/empresas-catalogo-pedidos.md, "Compra Rápida").
--
-- CAPACIDADE `compra_rapida`: o tipo do enum é RECRIADO (e não `ADD VALUE`) porque o migrator aplica
-- todas as migrations pendentes numa transação só, e o PostgreSQL recusa usar na mesma transação um valor
-- acrescentado por `ADD VALUE` — e esta migration já o usa ao semear o tipo de empresa "Compra rápida".
-- Valores de um tipo CRIADO na mesma transação podem ser usados. As duas colunas são convertidas por texto;
-- a função de dependências compara como texto e não depende do tipo.
ALTER TYPE "public"."capacidade_empresa" RENAME TO "capacidade_empresa_anterior";--> statement-breakpoint
CREATE TYPE "public"."capacidade_empresa" AS ENUM('catalogo', 'pedidos', 'opcoes_produto', 'programacao_semanal', 'entrega', 'retirada', 'compra_rapida', 'agenda', 'equipe');--> statement-breakpoint
ALTER TABLE "capacidades_empresa" ALTER COLUMN "capacidade" TYPE "public"."capacidade_empresa" USING "capacidade"::text::"public"."capacidade_empresa";--> statement-breakpoint
ALTER TABLE "tipos_empresa_capacidades" ALTER COLUMN "capacidade" TYPE "public"."capacidade_empresa" USING "capacidade"::text::"public"."capacidade_empresa";--> statement-breakpoint
DROP TYPE "public"."capacidade_empresa_anterior";--> statement-breakpoint
-- `pix` e `compra_rapida` (origem) só aparecem em CHECKs comparados como TEXTO nesta migration.
ALTER TYPE "public"."forma_pagamento_entrega" ADD VALUE 'pix';--> statement-breakpoint
ALTER TYPE "public"."origem_pedido" ADD VALUE 'compra_rapida';--> statement-breakpoint
ALTER TABLE "pedidos" DROP CONSTRAINT "pedidos_troco_por_forma";--> statement-breakpoint
ALTER TABLE "produtos" ADD COLUMN "compra_rapida" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "pagamento_confirmado_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "pagamento_confirmado_por_usuario_id" text;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_pagamento_confirmado_por_usuario_id_users_id_fk" FOREIGN KEY ("pagamento_confirmado_por_usuario_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "produtos_compra_rapida_idx" ON "produtos" USING btree ("empresa_id","criado_em") WHERE "produtos"."compra_rapida" and "produtos"."disponibilidade" = 'disponivel';--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_compra_rapida_coerente" CHECK ("pedidos"."origem"::text <> 'compra_rapida' or ("pedidos"."conversa_id" is null and "pedidos"."modalidade"::text = 'retirada' and "pedidos"."forma_pagamento_na_entrega"::text = 'pix'));--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_pix_so_compra_rapida" CHECK ("pedidos"."forma_pagamento_na_entrega"::text <> 'pix' or "pedidos"."origem"::text = 'compra_rapida');--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_pagamento_confirmado_valido" CHECK (("pedidos"."pagamento_confirmado_em" is null or "pedidos"."origem"::text = 'compra_rapida') and ("pedidos"."pagamento_confirmado_por_usuario_id" is null or "pedidos"."pagamento_confirmado_em" is not null));--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_compra_rapida_entregue_pago" CHECK ("pedidos"."origem"::text <> 'compra_rapida' or "pedidos"."status"::text <> 'entregue' or "pedidos"."pagamento_confirmado_em" is not null);--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_troco_por_forma" CHECK (("pedidos"."forma_pagamento_na_entrega"::text in ('cartao', 'pix') and "pedidos"."troco_para_centavos" is null) or ("pedidos"."forma_pagamento_na_entrega" = 'dinheiro' and ("pedidos"."troco_para_centavos" is null or "pedidos"."troco_para_centavos" > "pedidos"."total_centavos")));--> statement-breakpoint
-- DEPENDÊNCIAS das capacidades (substitui a regra da 0071): compra_rapida exige retirada (que exige pedidos
-- → catálogo). Mantido em sincronia com DEPENDENCIAS_CAPACIDADE em @jaa/contratos.
CREATE OR REPLACE FUNCTION "public"."capacidades_empresa_verificar_dependencias"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  alvo uuid;
  faltando text;
BEGIN
  IF TG_OP = 'DELETE' THEN alvo := OLD."empresa_id"; ELSE alvo := NEW."empresa_id"; END IF;
  -- Empresa apagada (cascata): não há o que conferir.
  IF NOT EXISTS (SELECT 1 FROM "public"."empresas" WHERE "id" = alvo) THEN
    RETURN NULL;
  END IF;
  SELECT string_agg(d.capacidade || ' exige ' || d.exige, ', ') INTO faltando
  FROM "public"."capacidades_empresa" c
  JOIN (VALUES ('pedidos', 'catalogo'), ('opcoes_produto', 'catalogo'), ('programacao_semanal', 'opcoes_produto'), ('entrega', 'pedidos'), ('retirada', 'pedidos'), ('compra_rapida', 'retirada'), ('equipe', 'agenda')) AS d(capacidade, exige)
    ON c."capacidade"::text = d.capacidade
  WHERE c."empresa_id" = alvo
    AND NOT EXISTS (SELECT 1 FROM "public"."capacidades_empresa" e WHERE e."empresa_id" = alvo AND e."capacidade"::text = d.exige);
  IF faltando IS NULL
    AND EXISTS (SELECT 1 FROM "public"."capacidades_empresa" WHERE "empresa_id" = alvo AND "capacidade"::text = 'pedidos')
    AND NOT EXISTS (SELECT 1 FROM "public"."capacidades_empresa" WHERE "empresa_id" = alvo AND "capacidade"::text IN ('entrega', 'retirada')) THEN
    faltando := 'pedidos exige entrega ou retirada';
  END IF;
  IF faltando IS NOT NULL THEN
    RAISE EXCEPTION 'empresa %: capacidades incoerentes (%)', alvo, faltando
      USING ERRCODE = '23514', CONSTRAINT = 'capacidades_empresa_dependencias';
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
-- PAGAMENTO CONFIRMADO é FATO: gravado uma vez, nunca desfeito nem trocado (quem e quando ficam como
-- foram). Pedido terminal (entregue/cancelado) não recebe confirmação nova. Última barreira, no banco.
CREATE FUNCTION "public"."pedidos_pagamento_confirmado_imutavel"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."pagamento_confirmado_em" IS NOT NULL
     AND (NEW."pagamento_confirmado_em" IS DISTINCT FROM OLD."pagamento_confirmado_em"
          OR (NEW."pagamento_confirmado_por_usuario_id" IS DISTINCT FROM OLD."pagamento_confirmado_por_usuario_id" AND NEW."pagamento_confirmado_por_usuario_id" IS NOT NULL)) THEN
    RAISE EXCEPTION 'o pagamento do pedido % já foi confirmado', OLD."id"
      USING ERRCODE = '23514', CONSTRAINT = 'pedidos_pagamento_confirmado_imutavel';
  END IF;
  IF OLD."pagamento_confirmado_em" IS NULL AND NEW."pagamento_confirmado_em" IS NOT NULL AND OLD."status"::text IN ('entregue', 'cancelado') THEN
    RAISE EXCEPTION 'pedido % já encerrado não recebe confirmação de pagamento', OLD."id"
      USING ERRCODE = '23514', CONSTRAINT = 'pedidos_pagamento_confirmado_imutavel';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "pedidos_pagamento_confirmado_imutavel" BEFORE UPDATE OF "pagamento_confirmado_em", "pagamento_confirmado_por_usuario_id" ON "public"."pedidos"
  FOR EACH ROW EXECUTE FUNCTION "public"."pedidos_pagamento_confirmado_imutavel"();--> statement-breakpoint
-- TIPO "Compra rápida" (Alimentação e Comércio), ids ESTÁVEIS = ID_TIPO_EMPRESA em @jaa/contratos.
-- Ordem igual à do "Outro" do segmento: o desempate pelo nome deixa "Compra rápida" antes de "Outro".
INSERT INTO "public"."tipos_empresa" ("id", "segmento", "codigo", "nome", "descricao", "exige_descricao", "ordem")
SELECT v.id::uuid, v.segmento::"public"."segmento_empresa", v.codigo, v.nome, v.descricao, false, v.ordem::smallint
FROM (VALUES
  ('019a7e00-0000-7000-8000-000000000110', 'alimentacao', 'compra-rapida-alimentacao', 'Compra rápida', 'Venda no balcão: o cliente escolhe, paga com Pix e retira.', 10),
  ('019a7e00-0000-7000-8000-000000000207', 'comercio', 'compra-rapida-comercio', 'Compra rápida', 'Venda no balcão: o cliente escolhe, paga com Pix e retira.', 17)
) AS v(id, segmento, codigo, nome, descricao, ordem)
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "public"."tipos_empresa_capacidades" ("tipo_empresa_id", "capacidade")
SELECT v.tipo::uuid, v.capacidade::"public"."capacidade_empresa"
FROM (VALUES
  ('019a7e00-0000-7000-8000-000000000110', 'catalogo'),
  ('019a7e00-0000-7000-8000-000000000110', 'pedidos'),
  ('019a7e00-0000-7000-8000-000000000110', 'retirada'),
  ('019a7e00-0000-7000-8000-000000000110', 'compra_rapida'),
  ('019a7e00-0000-7000-8000-000000000207', 'catalogo'),
  ('019a7e00-0000-7000-8000-000000000207', 'pedidos'),
  ('019a7e00-0000-7000-8000-000000000207', 'retirada'),
  ('019a7e00-0000-7000-8000-000000000207', 'compra_rapida')
) AS v(tipo, capacidade)
ON CONFLICT DO NOTHING;
