CREATE TYPE "public"."capacidade_empresa" AS ENUM('catalogo', 'pedidos', 'opcoes_produto', 'programacao_semanal', 'entrega', 'agenda', 'equipe');--> statement-breakpoint
CREATE TYPE "public"."segmento_empresa" AS ENUM('alimentacao', 'comercio', 'servicos');--> statement-breakpoint
CREATE TYPE "public"."origem_capacidade_empresa" AS ENUM('padrao', 'manual');--> statement-breakpoint
CREATE TABLE "termos_busca_tipo_empresa" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tipo_empresa_id" uuid NOT NULL,
	"termo" text NOT NULL,
	"termo_normalizado" text GENERATED ALWAYS AS (jaa_normalizar(termo)) STORED NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "termos_busca_tipo_empresa_termo_valido" CHECK (char_length(btrim("termos_busca_tipo_empresa"."termo")) between 1 and 80)
);
--> statement-breakpoint
CREATE TABLE "tipos_empresa" (
	"id" uuid PRIMARY KEY NOT NULL,
	"segmento" "segmento_empresa" NOT NULL,
	"codigo" text NOT NULL,
	"nome" text NOT NULL,
	"descricao" text,
	"exige_descricao" boolean DEFAULT false NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"ordem" smallint NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tipos_empresa_codigo_formato" CHECK ("tipos_empresa"."codigo" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "tipos_empresa_nome_valido" CHECK (char_length(btrim("tipos_empresa"."nome")) between 1 and 60)
);
--> statement-breakpoint
CREATE TABLE "tipos_empresa_capacidades" (
	"tipo_empresa_id" uuid NOT NULL,
	"capacidade" "capacidade_empresa" NOT NULL,
	CONSTRAINT "tipos_empresa_capacidades_pk" PRIMARY KEY("tipo_empresa_id","capacidade")
);
--> statement-breakpoint
CREATE TABLE "capacidades_empresa" (
	"empresa_id" uuid NOT NULL,
	"capacidade" "capacidade_empresa" NOT NULL,
	"origem" "origem_capacidade_empresa" NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "capacidades_empresa_pk" PRIMARY KEY("empresa_id","capacidade")
);
--> statement-breakpoint
ALTER TABLE "empresas" ADD COLUMN "tipo_empresa_id" uuid;--> statement-breakpoint
ALTER TABLE "empresas" ADD COLUMN "tipo_descricao" text;--> statement-breakpoint
ALTER TABLE "termos_busca_tipo_empresa" ADD CONSTRAINT "termos_busca_tipo_empresa_tipo_empresa_id_tipos_empresa_id_fk" FOREIGN KEY ("tipo_empresa_id") REFERENCES "public"."tipos_empresa"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tipos_empresa_capacidades" ADD CONSTRAINT "tipos_empresa_capacidades_tipo_empresa_id_tipos_empresa_id_fk" FOREIGN KEY ("tipo_empresa_id") REFERENCES "public"."tipos_empresa"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "capacidades_empresa" ADD CONSTRAINT "capacidades_empresa_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "termos_busca_tipo_empresa_unico" ON "termos_busca_tipo_empresa" USING btree ("tipo_empresa_id","termo_normalizado");--> statement-breakpoint
CREATE INDEX "termos_busca_tipo_empresa_trgm" ON "termos_busca_tipo_empresa" USING gin ("termo_normalizado" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "tipos_empresa_codigo_unico" ON "tipos_empresa" USING btree ("codigo");--> statement-breakpoint
ALTER TABLE "empresas" ADD CONSTRAINT "empresas_tipo_empresa_id_tipos_empresa_id_fk" FOREIGN KEY ("tipo_empresa_id") REFERENCES "public"."tipos_empresa"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "empresas_tipo_empresa_id_idx" ON "empresas" USING btree ("tipo_empresa_id");--> statement-breakpoint
ALTER TABLE "empresas" ADD CONSTRAINT "empresas_tipo_descricao_valida" CHECK ("empresas"."tipo_descricao" is null or ("empresas"."tipo_empresa_id" is not null and char_length("empresas"."tipo_descricao") between 3 and 60));--> statement-breakpoint
-- TIPOS DE EMPRESA semeados (dado de produto, ids ESTÁVEIS = ID_TIPO_EMPRESA em @jaa/contratos).
-- Idempotente: rodar de novo não duplica nem altera nada. O enum novo é convertido a partir de texto.
INSERT INTO "public"."tipos_empresa" ("id", "segmento", "codigo", "nome", "exige_descricao", "ordem")
SELECT v.id::uuid, v.segmento::"public"."segmento_empresa", v.codigo, v.nome, v.exige, v.ordem::smallint
FROM (VALUES
  ('019a7e00-0000-7000-8000-000000000101', 'alimentacao', 'restaurante', 'Restaurante', false, 1),
  ('019a7e00-0000-7000-8000-000000000102', 'alimentacao', 'marmitaria', 'Marmitaria', false, 2),
  ('019a7e00-0000-7000-8000-000000000103', 'alimentacao', 'pizzaria', 'Pizzaria', false, 3),
  ('019a7e00-0000-7000-8000-000000000104', 'alimentacao', 'hamburgueria', 'Hamburgueria', false, 4),
  ('019a7e00-0000-7000-8000-000000000105', 'alimentacao', 'lanchonete', 'Lanchonete', false, 5),
  ('019a7e00-0000-7000-8000-000000000106', 'alimentacao', 'salgados', 'Salgados', false, 6),
  ('019a7e00-0000-7000-8000-000000000107', 'alimentacao', 'doces-e-bolos', 'Doces e bolos', false, 7),
  ('019a7e00-0000-7000-8000-000000000108', 'alimentacao', 'padaria', 'Padaria', false, 8),
  ('019a7e00-0000-7000-8000-000000000109', 'alimentacao', 'distribuidora-de-bebidas', 'Distribuidora de bebidas', false, 9),
  ('019a7e00-0000-7000-8000-000000000199', 'alimentacao', 'outro-alimentacao', 'Outro', true, 10),
  ('019a7e00-0000-7000-8000-000000000201', 'comercio', 'roupas', 'Roupas', false, 11),
  ('019a7e00-0000-7000-8000-000000000202', 'comercio', 'agropecuaria', 'Casa de ração / Agropecuária', false, 12),
  ('019a7e00-0000-7000-8000-000000000203', 'comercio', 'pet-shop', 'Pet shop', false, 13),
  ('019a7e00-0000-7000-8000-000000000204', 'comercio', 'eletronicos', 'Eletrônicos', false, 14),
  ('019a7e00-0000-7000-8000-000000000205', 'comercio', 'material-de-construcao', 'Material de construção', false, 15),
  ('019a7e00-0000-7000-8000-000000000206', 'comercio', 'mercado', 'Mercado', false, 16),
  ('019a7e00-0000-7000-8000-000000000299', 'comercio', 'outro-comercio', 'Outro', true, 17),
  ('019a7e00-0000-7000-8000-000000000301', 'servicos', 'salao-de-beleza', 'Salão de beleza', false, 18),
  ('019a7e00-0000-7000-8000-000000000302', 'servicos', 'barbearia', 'Barbearia', false, 19),
  ('019a7e00-0000-7000-8000-000000000303', 'servicos', 'clinica-estetica', 'Clínica/Estética', false, 20),
  ('019a7e00-0000-7000-8000-000000000304', 'servicos', 'manicure', 'Manicure', false, 21),
  ('019a7e00-0000-7000-8000-000000000305', 'servicos', 'oficina', 'Oficina', false, 22),
  ('019a7e00-0000-7000-8000-000000000306', 'servicos', 'assistencia-tecnica', 'Assistência técnica', false, 23),
  ('019a7e00-0000-7000-8000-000000000399', 'servicos', 'outro-servicos', 'Outro', true, 24)
) AS v(id, segmento, codigo, nome, exige, ordem)
ON CONFLICT DO NOTHING;--> statement-breakpoint
-- Capacidades PADRÃO de cada tipo (só sugestão na criação).
INSERT INTO "public"."tipos_empresa_capacidades" ("tipo_empresa_id", "capacidade")
SELECT v.tipo::uuid, v.capacidade::"public"."capacidade_empresa"
FROM (VALUES
  ('019a7e00-0000-7000-8000-000000000101', 'catalogo'),
  ('019a7e00-0000-7000-8000-000000000101', 'pedidos'),
  ('019a7e00-0000-7000-8000-000000000101', 'opcoes_produto'),
  ('019a7e00-0000-7000-8000-000000000101', 'programacao_semanal'),
  ('019a7e00-0000-7000-8000-000000000101', 'entrega'),
  ('019a7e00-0000-7000-8000-000000000102', 'catalogo'),
  ('019a7e00-0000-7000-8000-000000000102', 'pedidos'),
  ('019a7e00-0000-7000-8000-000000000102', 'opcoes_produto'),
  ('019a7e00-0000-7000-8000-000000000102', 'programacao_semanal'),
  ('019a7e00-0000-7000-8000-000000000102', 'entrega'),
  ('019a7e00-0000-7000-8000-000000000103', 'catalogo'),
  ('019a7e00-0000-7000-8000-000000000103', 'pedidos'),
  ('019a7e00-0000-7000-8000-000000000103', 'opcoes_produto'),
  ('019a7e00-0000-7000-8000-000000000103', 'entrega'),
  ('019a7e00-0000-7000-8000-000000000104', 'catalogo'),
  ('019a7e00-0000-7000-8000-000000000104', 'pedidos'),
  ('019a7e00-0000-7000-8000-000000000104', 'opcoes_produto'),
  ('019a7e00-0000-7000-8000-000000000104', 'entrega'),
  ('019a7e00-0000-7000-8000-000000000105', 'catalogo'),
  ('019a7e00-0000-7000-8000-000000000105', 'pedidos'),
  ('019a7e00-0000-7000-8000-000000000105', 'opcoes_produto'),
  ('019a7e00-0000-7000-8000-000000000105', 'entrega'),
  ('019a7e00-0000-7000-8000-000000000106', 'catalogo'),
  ('019a7e00-0000-7000-8000-000000000106', 'pedidos'),
  ('019a7e00-0000-7000-8000-000000000106', 'opcoes_produto'),
  ('019a7e00-0000-7000-8000-000000000106', 'entrega'),
  ('019a7e00-0000-7000-8000-000000000107', 'catalogo'),
  ('019a7e00-0000-7000-8000-000000000107', 'pedidos'),
  ('019a7e00-0000-7000-8000-000000000107', 'opcoes_produto'),
  ('019a7e00-0000-7000-8000-000000000107', 'entrega'),
  ('019a7e00-0000-7000-8000-000000000108', 'catalogo'),
  ('019a7e00-0000-7000-8000-000000000108', 'pedidos'),
  ('019a7e00-0000-7000-8000-000000000108', 'entrega'),
  ('019a7e00-0000-7000-8000-000000000109', 'catalogo'),
  ('019a7e00-0000-7000-8000-000000000109', 'pedidos'),
  ('019a7e00-0000-7000-8000-000000000109', 'entrega'),
  ('019a7e00-0000-7000-8000-000000000199', 'catalogo'),
  ('019a7e00-0000-7000-8000-000000000199', 'pedidos'),
  ('019a7e00-0000-7000-8000-000000000199', 'opcoes_produto'),
  ('019a7e00-0000-7000-8000-000000000199', 'entrega'),
  ('019a7e00-0000-7000-8000-000000000201', 'catalogo'),
  ('019a7e00-0000-7000-8000-000000000201', 'pedidos'),
  ('019a7e00-0000-7000-8000-000000000201', 'entrega'),
  ('019a7e00-0000-7000-8000-000000000202', 'catalogo'),
  ('019a7e00-0000-7000-8000-000000000202', 'pedidos'),
  ('019a7e00-0000-7000-8000-000000000202', 'entrega'),
  ('019a7e00-0000-7000-8000-000000000203', 'catalogo'),
  ('019a7e00-0000-7000-8000-000000000203', 'pedidos'),
  ('019a7e00-0000-7000-8000-000000000203', 'entrega'),
  ('019a7e00-0000-7000-8000-000000000204', 'catalogo'),
  ('019a7e00-0000-7000-8000-000000000204', 'pedidos'),
  ('019a7e00-0000-7000-8000-000000000204', 'entrega'),
  ('019a7e00-0000-7000-8000-000000000205', 'catalogo'),
  ('019a7e00-0000-7000-8000-000000000205', 'pedidos'),
  ('019a7e00-0000-7000-8000-000000000205', 'entrega'),
  ('019a7e00-0000-7000-8000-000000000206', 'catalogo'),
  ('019a7e00-0000-7000-8000-000000000206', 'pedidos'),
  ('019a7e00-0000-7000-8000-000000000206', 'entrega'),
  ('019a7e00-0000-7000-8000-000000000299', 'catalogo'),
  ('019a7e00-0000-7000-8000-000000000299', 'pedidos'),
  ('019a7e00-0000-7000-8000-000000000299', 'entrega'),
  ('019a7e00-0000-7000-8000-000000000301', 'agenda'),
  ('019a7e00-0000-7000-8000-000000000301', 'equipe'),
  ('019a7e00-0000-7000-8000-000000000302', 'agenda'),
  ('019a7e00-0000-7000-8000-000000000302', 'equipe'),
  ('019a7e00-0000-7000-8000-000000000303', 'agenda'),
  ('019a7e00-0000-7000-8000-000000000303', 'equipe'),
  ('019a7e00-0000-7000-8000-000000000304', 'agenda'),
  ('019a7e00-0000-7000-8000-000000000305', 'agenda'),
  ('019a7e00-0000-7000-8000-000000000306', 'agenda'),
  ('019a7e00-0000-7000-8000-000000000399', 'agenda')
) AS v(tipo, capacidade)
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "public"."termos_busca_tipo_empresa" ("tipo_empresa_id", "termo")
SELECT v.tipo::uuid, v.termo
FROM (VALUES
  ('019a7e00-0000-7000-8000-000000000101', 'restaurante'),
  ('019a7e00-0000-7000-8000-000000000101', 'comida caseira'),
  ('019a7e00-0000-7000-8000-000000000101', 'self-service'),
  ('019a7e00-0000-7000-8000-000000000102', 'marmitaria'),
  ('019a7e00-0000-7000-8000-000000000102', 'marmita'),
  ('019a7e00-0000-7000-8000-000000000102', 'marmitex'),
  ('019a7e00-0000-7000-8000-000000000102', 'quentinha'),
  ('019a7e00-0000-7000-8000-000000000103', 'pizzaria'),
  ('019a7e00-0000-7000-8000-000000000103', 'pizza'),
  ('019a7e00-0000-7000-8000-000000000104', 'hamburgueria'),
  ('019a7e00-0000-7000-8000-000000000104', 'hamburguer'),
  ('019a7e00-0000-7000-8000-000000000104', 'burger'),
  ('019a7e00-0000-7000-8000-000000000105', 'lanchonete'),
  ('019a7e00-0000-7000-8000-000000000105', 'lanche'),
  ('019a7e00-0000-7000-8000-000000000105', 'sanduiche'),
  ('019a7e00-0000-7000-8000-000000000106', 'salgados'),
  ('019a7e00-0000-7000-8000-000000000106', 'coxinha'),
  ('019a7e00-0000-7000-8000-000000000106', 'salgadinho'),
  ('019a7e00-0000-7000-8000-000000000107', 'doces'),
  ('019a7e00-0000-7000-8000-000000000107', 'bolos'),
  ('019a7e00-0000-7000-8000-000000000107', 'confeitaria'),
  ('019a7e00-0000-7000-8000-000000000107', 'docaria'),
  ('019a7e00-0000-7000-8000-000000000108', 'padaria'),
  ('019a7e00-0000-7000-8000-000000000108', 'pao'),
  ('019a7e00-0000-7000-8000-000000000108', 'panificadora'),
  ('019a7e00-0000-7000-8000-000000000109', 'distribuidora'),
  ('019a7e00-0000-7000-8000-000000000109', 'bebidas'),
  ('019a7e00-0000-7000-8000-000000000109', 'deposito de bebidas'),
  ('019a7e00-0000-7000-8000-000000000109', 'cerveja'),
  ('019a7e00-0000-7000-8000-000000000201', 'roupas'),
  ('019a7e00-0000-7000-8000-000000000201', 'moda'),
  ('019a7e00-0000-7000-8000-000000000201', 'loja de roupas'),
  ('019a7e00-0000-7000-8000-000000000201', 'boutique'),
  ('019a7e00-0000-7000-8000-000000000202', 'casa de racao'),
  ('019a7e00-0000-7000-8000-000000000202', 'racao'),
  ('019a7e00-0000-7000-8000-000000000202', 'agropecuaria'),
  ('019a7e00-0000-7000-8000-000000000203', 'pet shop'),
  ('019a7e00-0000-7000-8000-000000000203', 'petshop'),
  ('019a7e00-0000-7000-8000-000000000203', 'pet'),
  ('019a7e00-0000-7000-8000-000000000204', 'eletronicos'),
  ('019a7e00-0000-7000-8000-000000000204', 'celulares'),
  ('019a7e00-0000-7000-8000-000000000204', 'informatica'),
  ('019a7e00-0000-7000-8000-000000000205', 'material de construcao'),
  ('019a7e00-0000-7000-8000-000000000205', 'construcao'),
  ('019a7e00-0000-7000-8000-000000000205', 'deposito'),
  ('019a7e00-0000-7000-8000-000000000206', 'mercado'),
  ('019a7e00-0000-7000-8000-000000000206', 'supermercado'),
  ('019a7e00-0000-7000-8000-000000000206', 'mercearia'),
  ('019a7e00-0000-7000-8000-000000000206', 'sacolao'),
  ('019a7e00-0000-7000-8000-000000000301', 'salao de beleza'),
  ('019a7e00-0000-7000-8000-000000000301', 'salao'),
  ('019a7e00-0000-7000-8000-000000000301', 'cabeleireiro'),
  ('019a7e00-0000-7000-8000-000000000301', 'cabeleireira'),
  ('019a7e00-0000-7000-8000-000000000302', 'barbearia'),
  ('019a7e00-0000-7000-8000-000000000302', 'barbeiro'),
  ('019a7e00-0000-7000-8000-000000000303', 'clinica de estetica'),
  ('019a7e00-0000-7000-8000-000000000303', 'estetica'),
  ('019a7e00-0000-7000-8000-000000000303', 'esteticista'),
  ('019a7e00-0000-7000-8000-000000000304', 'manicure'),
  ('019a7e00-0000-7000-8000-000000000304', 'pedicure'),
  ('019a7e00-0000-7000-8000-000000000304', 'unhas'),
  ('019a7e00-0000-7000-8000-000000000305', 'oficina'),
  ('019a7e00-0000-7000-8000-000000000305', 'mecanico'),
  ('019a7e00-0000-7000-8000-000000000305', 'oficina mecanica'),
  ('019a7e00-0000-7000-8000-000000000306', 'assistencia tecnica'),
  ('019a7e00-0000-7000-8000-000000000306', 'conserto'),
  ('019a7e00-0000-7000-8000-000000000306', 'reparo')
) AS v(tipo, termo)
ON CONFLICT DO NOTHING;--> statement-breakpoint
-- DEPENDÊNCIAS das capacidades, conferidas no COMMIT (constraint trigger diferido): ligar/desligar
-- várias numa transação só é avaliado no fim. Mantido em sincronia com DEPENDENCIAS_CAPACIDADE em
-- @jaa/contratos (pedidos ⇄ entrega andam juntos enquanto não existe retirada).
CREATE FUNCTION "public"."capacidades_empresa_verificar_dependencias"() RETURNS trigger LANGUAGE plpgsql AS $$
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
  JOIN (VALUES ('pedidos', 'catalogo'), ('pedidos', 'entrega'), ('opcoes_produto', 'catalogo'), ('programacao_semanal', 'opcoes_produto'), ('entrega', 'pedidos'), ('equipe', 'agenda')) AS d(capacidade, exige)
    ON c."capacidade"::text = d.capacidade
  WHERE c."empresa_id" = alvo
    AND NOT EXISTS (SELECT 1 FROM "public"."capacidades_empresa" e WHERE e."empresa_id" = alvo AND e."capacidade"::text = d.exige);
  IF faltando IS NOT NULL THEN
    RAISE EXCEPTION 'empresa %: capacidades incoerentes (%)', alvo, faltando
      USING ERRCODE = '23514', CONSTRAINT = 'capacidades_empresa_dependencias';
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "capacidades_empresa_dependencias"
  AFTER INSERT OR DELETE ON "public"."capacidades_empresa"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "public"."capacidades_empresa_verificar_dependencias"();--> statement-breakpoint
-- BACKFILL CONSERVADOR: até aqui TODA empresa tinha Produtos, Pedidos, opções (com programação semanal)
-- e Logística, e podia ativar a Agenda. Nenhuma perde nada: todas recebem essas seis
-- (CAPACIDADES_SEM_TIPO em @jaa/contratos), com tipo NULL (o proprietário escolhe depois). `equipe` é
-- nova e não entra. A empresa técnica de uma identidade OFICIAL (Suporte) não tem comércio nem agenda.
INSERT INTO "public"."capacidades_empresa" ("empresa_id", "capacidade", "origem")
SELECT e."id", c.capacidade::"public"."capacidade_empresa", 'padrao'::"public"."origem_capacidade_empresa"
FROM "public"."empresas" e
CROSS JOIN (VALUES ('catalogo'), ('pedidos'), ('opcoes_produto'), ('programacao_semanal'), ('entrega'), ('agenda')) AS c(capacidade)
WHERE NOT EXISTS (
  SELECT 1 FROM "public"."identidades_oficiais" o JOIN "public"."identidades" i ON i."id" = o."identidade_id" WHERE i."empresa_id" = e."id"
)
ON CONFLICT DO NOTHING;