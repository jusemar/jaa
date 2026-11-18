-- IDENTIDADES OFICIAIS do Jaaa (ex.: Suporte): identidade EMPRESARIAL marcada com um papel oficial,
-- sem comércio nem vitrine. Só ESTRUTURA: a identidade em si é criada por script controlado
-- (apps/api/scripts/criar-identidade-suporte.ts), nunca por migration nem por rota.
CREATE TYPE "public"."papel_identidade_oficial" AS ENUM('suporte');--> statement-breakpoint
CREATE TABLE "identidades_oficiais" (
	"identidade_id" uuid PRIMARY KEY NOT NULL,
	"identidade_tipo" "tipo_identidade" DEFAULT 'empresarial' NOT NULL,
	"papel" "papel_identidade_oficial" NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "identidades_oficiais_somente_empresarial" CHECK ("identidades_oficiais"."identidade_tipo"::text = 'empresarial')
);
--> statement-breakpoint
ALTER TABLE "identidades_oficiais" ADD CONSTRAINT "identidades_oficiais_identidade_empresarial_fk" FOREIGN KEY ("identidade_id","identidade_tipo") REFERENCES "public"."identidades"("id","tipo") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "identidades_oficiais_papel_unico" ON "identidades_oficiais" USING btree ("papel");