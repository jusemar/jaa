-- PIX DIRETO (Pix Estático / BR Code) — ver docs/empresas-catalogo-pedidos.md, "Pix direto".
-- `recebimentos_pix_empresa`: a chave Pix PRÓPRIA da empresa (o dinheiro cai direto na conta dela; sem
-- gateway, API bancária ou taxa do Jaaa). `cobrancas_pix`: o BR Code de cada pedido, CONGELADO na
-- primeira cobrança — trocar a chave depois não muda o que o cliente já recebeu. Só cria; não altera nada.
CREATE TYPE "public"."tipo_chave_pix" AS ENUM('cpf', 'cnpj', 'telefone', 'email', 'aleatoria');--> statement-breakpoint
CREATE TABLE "cobrancas_pix" (
	"pedido_id" uuid PRIMARY KEY NOT NULL,
	"empresa_id" uuid NOT NULL,
	"txid" text NOT NULL,
	"valor_centavos" integer NOT NULL,
	"copia_e_cola" text NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cobrancas_pix_txid_valido" CHECK ("cobrancas_pix"."txid" ~ '^[A-Za-z0-9]{1,25}$'),
	CONSTRAINT "cobrancas_pix_valor_valido" CHECK ("cobrancas_pix"."valor_centavos" between 1 and 999999999)
);
--> statement-breakpoint
CREATE TABLE "recebimentos_pix_empresa" (
	"empresa_id" uuid PRIMARY KEY NOT NULL,
	"tipo_chave" "tipo_chave_pix" NOT NULL,
	"chave" text NOT NULL,
	"nome_recebedor" text NOT NULL,
	"cidade" text NOT NULL,
	"atualizado_por_usuario_id" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recebimentos_pix_chave_valida" CHECK (char_length("recebimentos_pix_empresa"."chave") between 1 and 77 and "recebimentos_pix_empresa"."chave" ~ '^[\x21-\x7e]+$'),
	CONSTRAINT "recebimentos_pix_nome_valido" CHECK (char_length("recebimentos_pix_empresa"."nome_recebedor") between 2 and 25 and "recebimentos_pix_empresa"."nome_recebedor" ~ '^[\x20-\x7e]+$'),
	CONSTRAINT "recebimentos_pix_cidade_valida" CHECK (char_length("recebimentos_pix_empresa"."cidade") between 2 and 15 and "recebimentos_pix_empresa"."cidade" ~ '^[\x20-\x7e]+$')
);
--> statement-breakpoint
ALTER TABLE "cobrancas_pix" ADD CONSTRAINT "cobrancas_pix_pedido_fk" FOREIGN KEY ("pedido_id","empresa_id") REFERENCES "public"."pedidos"("id","empresa_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recebimentos_pix_empresa" ADD CONSTRAINT "recebimentos_pix_empresa_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recebimentos_pix_empresa" ADD CONSTRAINT "recebimentos_pix_empresa_atualizado_por_usuario_id_users_id_fk" FOREIGN KEY ("atualizado_por_usuario_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cobrancas_pix_txid_por_empresa_unico" ON "cobrancas_pix" USING btree ("empresa_id","txid");