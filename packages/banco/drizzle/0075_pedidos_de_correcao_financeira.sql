CREATE TYPE "public"."situacao_pedido_correcao" AS ENUM('pendente', 'aceito', 'recusado', 'retirado');--> statement-breakpoint
CREATE TYPE "public"."tipo_pedido_correcao" AS ENUM('ajuste', 'estorno');--> statement-breakpoint
CREATE TABLE "pedidos_correcao_financeira" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"vinculo_id" uuid NOT NULL,
	"tipo" "tipo_pedido_correcao" NOT NULL,
	"original_id" uuid,
	"valor_centavos" bigint NOT NULL,
	"motivo" text NOT NULL,
	"id_cliente" uuid NOT NULL,
	"situacao" "situacao_pedido_correcao" DEFAULT 'pendente' NOT NULL,
	"solicitante_lado" "lado_vinculo" NOT NULL,
	"solicitante_identidade_id" uuid NOT NULL,
	"operador_usuario_id" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"respondido_em" timestamp with time zone,
	"respondido_por_lado" "lado_vinculo",
	"respondido_por_identidade_id" uuid,
	"respondido_por_usuario_id" text,
	"lancamento_id" uuid,
	CONSTRAINT "pedidos_correcao_valor_positivo" CHECK ("pedidos_correcao_financeira"."valor_centavos" > 0),
	CONSTRAINT "pedidos_correcao_motivo_valido" CHECK (char_length("pedidos_correcao_financeira"."motivo") between 3 and 200 and "pedidos_correcao_financeira"."motivo" = btrim("pedidos_correcao_financeira"."motivo")),
	CONSTRAINT "pedidos_correcao_original_do_tipo" CHECK (("pedidos_correcao_financeira"."tipo"::text = 'estorno') = ("pedidos_correcao_financeira"."original_id" is not null)),
	CONSTRAINT "pedidos_correcao_resposta_coerente" CHECK (case "pedidos_correcao_financeira"."situacao"::text
        when 'pendente' then "pedidos_correcao_financeira"."respondido_em" is null and "pedidos_correcao_financeira"."respondido_por_lado" is null and "pedidos_correcao_financeira"."lancamento_id" is null
        when 'aceito' then "pedidos_correcao_financeira"."respondido_em" is not null and "pedidos_correcao_financeira"."respondido_por_lado"::text <> "pedidos_correcao_financeira"."solicitante_lado"::text and "pedidos_correcao_financeira"."lancamento_id" is not null
        when 'recusado' then "pedidos_correcao_financeira"."respondido_em" is not null and "pedidos_correcao_financeira"."respondido_por_lado"::text <> "pedidos_correcao_financeira"."solicitante_lado"::text and "pedidos_correcao_financeira"."lancamento_id" is null
        else "pedidos_correcao_financeira"."respondido_em" is not null and "pedidos_correcao_financeira"."respondido_por_lado"::text = "pedidos_correcao_financeira"."solicitante_lado"::text and "pedidos_correcao_financeira"."lancamento_id" is null
      end)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "pedidos_correcao_id_cliente_unico" ON "pedidos_correcao_financeira" USING btree ("vinculo_id","id_cliente");--> statement-breakpoint
CREATE UNIQUE INDEX "pedidos_correcao_um_pendente_por_original" ON "pedidos_correcao_financeira" USING btree ("original_id") WHERE "pedidos_correcao_financeira"."situacao" = 'pendente' and "pedidos_correcao_financeira"."original_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "pedidos_correcao_lancamento_unico" ON "pedidos_correcao_financeira" USING btree ("lancamento_id") WHERE "pedidos_correcao_financeira"."lancamento_id" is not null;--> statement-breakpoint
ALTER TABLE "pedidos_correcao_financeira" ADD CONSTRAINT "pedidos_correcao_financeira_vinculo_id_vinculos_profissionais_id_fk" FOREIGN KEY ("vinculo_id") REFERENCES "public"."vinculos_profissionais"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos_correcao_financeira" ADD CONSTRAINT "pedidos_correcao_financeira_solicitante_identidade_id_identidades_id_fk" FOREIGN KEY ("solicitante_identidade_id") REFERENCES "public"."identidades"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos_correcao_financeira" ADD CONSTRAINT "pedidos_correcao_financeira_operador_usuario_id_users_id_fk" FOREIGN KEY ("operador_usuario_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos_correcao_financeira" ADD CONSTRAINT "pedidos_correcao_financeira_respondido_por_identidade_id_identidades_id_fk" FOREIGN KEY ("respondido_por_identidade_id") REFERENCES "public"."identidades"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos_correcao_financeira" ADD CONSTRAINT "pedidos_correcao_financeira_respondido_por_usuario_id_users_id_fk" FOREIGN KEY ("respondido_por_usuario_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos_correcao_financeira" ADD CONSTRAINT "pedidos_correcao_original_fk" FOREIGN KEY ("original_id","vinculo_id") REFERENCES "public"."lancamentos_financeiros"("id","vinculo_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos_correcao_financeira" ADD CONSTRAINT "pedidos_correcao_lancamento_fk" FOREIGN KEY ("lancamento_id","vinculo_id") REFERENCES "public"."lancamentos_financeiros"("id","vinculo_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pedidos_correcao_pendentes_idx" ON "pedidos_correcao_financeira" USING btree ("vinculo_id","id") WHERE "pedidos_correcao_financeira"."situacao" = 'pendente';--> statement-breakpoint

-- PEDIDO: o que foi pedido não muda; só a resposta, uma vez, a partir de pendente. Nunca é apagado.
CREATE FUNCTION public.pedidos_correcao_alteracao_valida() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Pedido de correção não é apagado.' USING ERRCODE = 'check_violation', CONSTRAINT = 'pedidos_correcao_alteracao_valida';
  END IF;
  IF OLD.situacao::text <> 'pendente' OR NEW.situacao::text = 'pendente'
     OR NEW.vinculo_id IS DISTINCT FROM OLD.vinculo_id OR NEW.tipo IS DISTINCT FROM OLD.tipo OR NEW.original_id IS DISTINCT FROM OLD.original_id
     OR NEW.valor_centavos IS DISTINCT FROM OLD.valor_centavos OR NEW.motivo IS DISTINCT FROM OLD.motivo OR NEW.id_cliente IS DISTINCT FROM OLD.id_cliente
     OR NEW.solicitante_lado IS DISTINCT FROM OLD.solicitante_lado OR NEW.solicitante_identidade_id IS DISTINCT FROM OLD.solicitante_identidade_id
     OR NEW.criado_em IS DISTINCT FROM OLD.criado_em THEN
    RAISE EXCEPTION 'Pedido de correção só recebe a resposta, uma vez.' USING ERRCODE = 'check_violation', CONSTRAINT = 'pedidos_correcao_alteracao_valida';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER pedidos_correcao_alteracao_valida BEFORE UPDATE OR DELETE ON public.pedidos_correcao_financeira
  FOR EACH ROW EXECUTE FUNCTION public.pedidos_correcao_alteracao_valida();--> statement-breakpoint

-- BARREIRA FINAL: no COMMIT, ajuste ou estorno que favorece o próprio autor só existe com pedido ACEITO pelo outro
-- lado. Única exceção: contestar um acerto que o OUTRO lado registrou (senão um acerto falso seria definitivo).
CREATE FUNCTION public.lancamentos_financeiros_sem_favorecer_o_autor() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.tipo::text NOT IN ('ajuste', 'estorno') THEN
    RETURN NULL;
  END IF;
  IF (NEW.autor_lado::text = 'empresa' AND NEW.efeito_centavos > 0) OR (NEW.autor_lado::text = 'profissional' AND NEW.efeito_centavos < 0) THEN
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM public.lancamentos_financeiros o WHERE o.id = NEW.original_id AND o.tipo::text = 'acerto' AND o.autor_lado::text <> NEW.autor_lado::text) THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.pedidos_correcao_financeira p WHERE p.lancamento_id = NEW.id AND p.situacao::text = 'aceito') THEN
    RAISE EXCEPTION 'Correção a favor de quem registra exige o aceite da outra parte.' USING ERRCODE = 'check_violation', CONSTRAINT = 'lancamentos_financeiros_sem_favorecer_o_autor';
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER lancamentos_financeiros_sem_favorecer_o_autor AFTER INSERT ON public.lancamentos_financeiros
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.lancamentos_financeiros_sem_favorecer_o_autor();
