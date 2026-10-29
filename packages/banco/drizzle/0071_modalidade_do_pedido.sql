CREATE TYPE "public"."modalidade_pedido" AS ENUM('entrega', 'retirada');--> statement-breakpoint
ALTER TYPE "public"."capacidade_empresa" ADD VALUE 'retirada' BEFORE 'agenda';--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "modalidade" "modalidade_pedido" DEFAULT 'entrega' NOT NULL;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_retirada_sem_frete" CHECK ("pedidos"."modalidade"::text <> 'retirada' or ("pedidos"."frete_original_centavos" = 0 and "pedidos"."desconto_frete_centavos" = 0 and "pedidos"."frete_final_centavos" = 0 and "pedidos"."zona_entrega_id" is null and "pedidos"."zona_entrega_nome" is null));--> statement-breakpoint
-- DEPENDÊNCIAS das capacidades com as duas MODALIDADES (substitui a regra da 0070, em que pedidos e
-- entrega andavam juntos): entrega e retirada exigem pedidos; pedidos exige AO MENOS UMA delas.
-- Mantido em sincronia com DEPENDENCIAS_CAPACIDADE/MODALIDADES_PEDIDO em @jaa/contratos. Comparações
-- como texto: o valor 'retirada' foi acrescentado ao enum nesta mesma migration.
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
  JOIN (VALUES ('pedidos', 'catalogo'), ('opcoes_produto', 'catalogo'), ('programacao_semanal', 'opcoes_produto'), ('entrega', 'pedidos'), ('retirada', 'pedidos'), ('equipe', 'agenda')) AS d(capacidade, exige)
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
-- RETIRADA NÃO ENTRA NA LOGÍSTICA: pedido de retirada não tem destino, não recebe entregador e não
-- entra em saída. Os casos de uso já recusam; isto é a última barreira, no banco.
CREATE FUNCTION "public"."pedidos_exigir_modalidade_entrega"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "public"."pedidos" WHERE "id" = NEW."pedido_id" AND "modalidade"::text = 'retirada') THEN
    RAISE EXCEPTION 'pedido % é de retirada: % não se aplica', NEW."pedido_id", TG_TABLE_NAME
      USING ERRCODE = '23514', CONSTRAINT = 'pedidos_retirada_sem_logistica';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "destinos_pedido_so_entrega" BEFORE INSERT OR UPDATE OF "pedido_id" ON "public"."destinos_pedido"
  FOR EACH ROW EXECUTE FUNCTION "public"."pedidos_exigir_modalidade_entrega"();--> statement-breakpoint
CREATE TRIGGER "atribuicoes_entrega_so_entrega" BEFORE INSERT OR UPDATE OF "pedido_id" ON "public"."atribuicoes_entrega"
  FOR EACH ROW EXECUTE FUNCTION "public"."pedidos_exigir_modalidade_entrega"();--> statement-breakpoint
CREATE TRIGGER "paradas_saida_so_entrega" BEFORE INSERT OR UPDATE OF "pedido_id" ON "public"."paradas_saida"
  FOR EACH ROW EXECUTE FUNCTION "public"."pedidos_exigir_modalidade_entrega"();--> statement-breakpoint
-- A modalidade é HISTÓRICO: depois de criado, o pedido não troca de entrega para retirada nem o contrário.
CREATE FUNCTION "public"."pedidos_modalidade_imutavel"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."modalidade" IS DISTINCT FROM OLD."modalidade" THEN
    RAISE EXCEPTION 'a modalidade do pedido % não muda depois de criado', OLD."id"
      USING ERRCODE = '23514', CONSTRAINT = 'pedidos_modalidade_imutavel';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "pedidos_modalidade_imutavel" BEFORE UPDATE OF "modalidade" ON "public"."pedidos"
  FOR EACH ROW EXECUTE FUNCTION "public"."pedidos_modalidade_imutavel"();
