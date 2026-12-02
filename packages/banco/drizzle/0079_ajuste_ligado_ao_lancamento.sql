ALTER TABLE "lancamentos_financeiros" DROP CONSTRAINT "lancamentos_financeiros_campos_do_tipo";--> statement-breakpoint
ALTER TABLE "pedidos_correcao_financeira" DROP CONSTRAINT "pedidos_correcao_original_do_tipo";--> statement-breakpoint
ALTER TABLE "lancamentos_financeiros" ADD CONSTRAINT "lancamentos_financeiros_campos_do_tipo" CHECK (case "lancamentos_financeiros"."tipo"::text
        when 'atendimento' then "lancamentos_financeiros"."snapshot_id" is not null and "lancamentos_financeiros"."original_id" is null and "lancamentos_financeiros"."id_cliente" is null and "lancamentos_financeiros"."motivo" is null and "lancamentos_financeiros"."forma" is null and "lancamentos_financeiros"."pagador" is null
        when 'acerto' then "lancamentos_financeiros"."snapshot_id" is null and "lancamentos_financeiros"."original_id" is null and "lancamentos_financeiros"."id_cliente" is not null and "lancamentos_financeiros"."forma" is not null and "lancamentos_financeiros"."pagador" is not null and "lancamentos_financeiros"."motivo" is null and "lancamentos_financeiros"."efeito_centavos" <> 0
          and (("lancamentos_financeiros"."pagador"::text = 'empresa') = ("lancamentos_financeiros"."efeito_centavos" < 0))
        when 'ajuste' then "lancamentos_financeiros"."snapshot_id" is null and "lancamentos_financeiros"."id_cliente" is not null and "lancamentos_financeiros"."motivo" is not null and "lancamentos_financeiros"."forma" is null and "lancamentos_financeiros"."pagador" is null and "lancamentos_financeiros"."efeito_centavos" <> 0
        else "lancamentos_financeiros"."snapshot_id" is null and "lancamentos_financeiros"."original_id" is not null and "lancamentos_financeiros"."id_cliente" is not null and "lancamentos_financeiros"."motivo" is not null and "lancamentos_financeiros"."forma" is null and "lancamentos_financeiros"."pagador" is null and "lancamentos_financeiros"."efeito_centavos" <> 0
      end);--> statement-breakpoint
ALTER TABLE "pedidos_correcao_financeira" ADD CONSTRAINT "pedidos_correcao_original_do_tipo" CHECK ("pedidos_correcao_financeira"."tipo"::text <> 'estorno' or "pedidos_correcao_financeira"."original_id" is not null);--> statement-breakpoint

-- AJUSTE LIGADO A UM LANÇAMENTO: só corrige atendimento ou pagamento, e o valor efetivo da operação (original +
-- ajustes e estornos ligados a ele) fica entre zero e a base: o recebido do cliente no atendimento, o valor pago no
-- pagamento. A aplicação confere o mesmo com o vínculo travado; aqui é a última barreira.
CREATE FUNCTION public.lancamentos_financeiros_ajuste_coerente() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  v_tipo text;
  v_efeito bigint;
  v_snapshot uuid;
  v_sentido integer;
  v_base bigint;
  v_ajustado bigint;
  v_efetivo bigint;
BEGIN
  IF NEW.tipo::text <> 'ajuste' OR NEW.original_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT l.tipo::text, l.efeito_centavos, l.snapshot_id INTO v_tipo, v_efeito, v_snapshot FROM public.lancamentos_financeiros l WHERE l.id = NEW.original_id FOR KEY SHARE;
  IF v_tipo = 'acerto' THEN
    v_sentido := sign(v_efeito);
    v_base := abs(v_efeito);
  ELSIF v_tipo = 'atendimento' THEN
    SELECT CASE WHEN s.recebedor::text = 'profissional' THEN -1 ELSE 1 END, s.cobrado_centavos INTO v_sentido, v_base FROM public.snapshots_financeiros_atendimento s WHERE s.id = v_snapshot;
  ELSE
    RAISE EXCEPTION 'Ajuste só corrige atendimento ou pagamento.' USING ERRCODE = 'check_violation', CONSTRAINT = 'lancamentos_financeiros_ajuste_coerente';
  END IF;
  SELECT coalesce(sum(l.efeito_centavos), 0) INTO v_ajustado FROM public.lancamentos_financeiros l WHERE l.original_id = NEW.original_id;
  v_efetivo := (v_efeito + v_ajustado + NEW.efeito_centavos) * v_sentido;
  IF v_efetivo < 0 OR v_efetivo > v_base THEN
    RAISE EXCEPTION 'Ajuste fora do limite do lançamento.' USING ERRCODE = 'check_violation', CONSTRAINT = 'lancamentos_financeiros_ajuste_coerente';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER lancamentos_financeiros_ajuste_coerente BEFORE INSERT ON public.lancamentos_financeiros
  FOR EACH ROW EXECUTE FUNCTION public.lancamentos_financeiros_ajuste_coerente();--> statement-breakpoint

-- A exceção "contestar um pagamento registrado pelo OUTRO lado" vale só para DESFAZER o pagamento (sinal contrário):
-- com ajuste ligado a pagamento, aumentar o pagamento alheio a seu favor continua exigindo o aceite.
CREATE OR REPLACE FUNCTION public.lancamentos_financeiros_sem_favorecer_o_autor() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.tipo::text NOT IN ('ajuste', 'estorno') THEN
    RETURN NULL;
  END IF;
  IF (NEW.autor_lado::text = 'empresa' AND NEW.efeito_centavos > 0) OR (NEW.autor_lado::text = 'profissional' AND NEW.efeito_centavos < 0) THEN
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM public.lancamentos_financeiros o WHERE o.id = NEW.original_id AND o.tipo::text = 'acerto' AND o.autor_lado::text <> NEW.autor_lado::text AND sign(o.efeito_centavos) <> sign(NEW.efeito_centavos)) THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.pedidos_correcao_financeira p WHERE p.lancamento_id = NEW.id AND p.situacao::text = 'aceito') THEN
    RAISE EXCEPTION 'Correção a favor de quem registra exige o aceite da outra parte.' USING ERRCODE = 'check_violation', CONSTRAINT = 'lancamentos_financeiros_sem_favorecer_o_autor';
  END IF;
  RETURN NULL;
END;
$$;
