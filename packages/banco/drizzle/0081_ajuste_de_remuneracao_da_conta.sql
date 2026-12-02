ALTER TABLE "lancamentos_financeiros" DROP CONSTRAINT "lancamentos_financeiros_campos_do_tipo";--> statement-breakpoint
ALTER TABLE "lancamentos_financeiros" ADD CONSTRAINT "lancamentos_financeiros_campos_do_tipo" CHECK (case "lancamentos_financeiros"."tipo"::text
        when 'atendimento' then "lancamentos_financeiros"."snapshot_id" is not null and "lancamentos_financeiros"."original_id" is null and "lancamentos_financeiros"."id_cliente" is null and "lancamentos_financeiros"."motivo" is null and "lancamentos_financeiros"."forma" is null and "lancamentos_financeiros"."pagador" is null
        when 'acerto' then "lancamentos_financeiros"."snapshot_id" is null and "lancamentos_financeiros"."original_id" is null and "lancamentos_financeiros"."id_cliente" is not null and "lancamentos_financeiros"."forma" is not null and "lancamentos_financeiros"."pagador" is not null and "lancamentos_financeiros"."motivo" is null and "lancamentos_financeiros"."efeito_centavos" <> 0
          and (("lancamentos_financeiros"."pagador"::text = 'empresa') = ("lancamentos_financeiros"."efeito_centavos" < 0))
        when 'ajuste' then "lancamentos_financeiros"."snapshot_id" is null and "lancamentos_financeiros"."id_cliente" is not null and "lancamentos_financeiros"."motivo" is not null and "lancamentos_financeiros"."forma" is null and "lancamentos_financeiros"."pagador" is null
          and (("lancamentos_financeiros"."efeito_centavos" <> 0 and "lancamentos_financeiros"."ajuste_remuneracao_centavos" = 0) or ("lancamentos_financeiros"."efeito_centavos" = 0 and "lancamentos_financeiros"."ajuste_remuneracao_centavos" <> 0))
        else "lancamentos_financeiros"."snapshot_id" is null and "lancamentos_financeiros"."original_id" is not null and "lancamentos_financeiros"."id_cliente" is not null and "lancamentos_financeiros"."motivo" is not null and "lancamentos_financeiros"."forma" is null and "lancamentos_financeiros"."pagador" is null and "lancamentos_financeiros"."efeito_centavos" <> 0
      end);--> statement-breakpoint

-- AJUSTE DE REMUNERAÇÃO DA CONTA (sem atendimento escolhido): a remuneração ACUMULADA dos atendimentos recebidos pela
-- empresa no vínculo (originais + tudo o que foi ligado a eles + os ajustes da conta) fica entre zero e o recebido dos
-- clientes. O ajuste ligado a um lançamento (0079/0080) continua conferido como antes.
CREATE OR REPLACE FUNCTION public.lancamentos_financeiros_ajuste_coerente() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  v_tipo text;
  v_efeito bigint;
  v_snapshot uuid;
  v_recebedor text;
  v_sentido integer;
  v_base bigint;
  v_ajustado bigint;
  v_efetivo bigint;
BEGIN
  IF NEW.tipo::text <> 'ajuste' THEN
    RETURN NEW;
  END IF;
  IF NEW.original_id IS NULL THEN
    IF NEW.ajuste_remuneracao_centavos = 0 THEN
      RETURN NEW;
    END IF;
    SELECT coalesce(sum(s.cobrado_centavos), 0), coalesce(sum(l.efeito_centavos), 0) INTO v_base, v_efetivo
      FROM public.lancamentos_financeiros l JOIN public.snapshots_financeiros_atendimento s ON s.id = l.snapshot_id
      WHERE l.vinculo_id = NEW.vinculo_id AND l.tipo::text = 'atendimento' AND s.recebedor::text = 'empresa';
    SELECT coalesce(sum(l.efeito_centavos + l.ajuste_remuneracao_centavos), 0) INTO v_ajustado
      FROM public.lancamentos_financeiros l JOIN public.lancamentos_financeiros o ON o.id = l.original_id JOIN public.snapshots_financeiros_atendimento s ON s.id = o.snapshot_id
      WHERE l.vinculo_id = NEW.vinculo_id AND s.recebedor::text = 'empresa';
    v_efetivo := v_efetivo + v_ajustado + NEW.ajuste_remuneracao_centavos
      + (SELECT coalesce(sum(l.ajuste_remuneracao_centavos), 0) FROM public.lancamentos_financeiros l WHERE l.vinculo_id = NEW.vinculo_id AND l.tipo::text = 'ajuste' AND l.original_id IS NULL);
    IF v_efetivo < 0 OR v_efetivo > v_base THEN
      RAISE EXCEPTION 'Ajuste fora do limite da conta.' USING ERRCODE = 'check_violation', CONSTRAINT = 'lancamentos_financeiros_ajuste_coerente';
    END IF;
    RETURN NEW;
  END IF;
  SELECT l.tipo::text, l.efeito_centavos, l.snapshot_id INTO v_tipo, v_efeito, v_snapshot FROM public.lancamentos_financeiros l WHERE l.id = NEW.original_id FOR KEY SHARE;
  IF v_tipo = 'acerto' THEN
    v_sentido := sign(v_efeito);
    v_base := abs(v_efeito);
  ELSIF v_tipo = 'atendimento' THEN
    SELECT s.recebedor::text, CASE WHEN s.recebedor::text = 'profissional' THEN -1 ELSE 1 END, s.cobrado_centavos INTO v_recebedor, v_sentido, v_base FROM public.snapshots_financeiros_atendimento s WHERE s.id = v_snapshot;
  ELSE
    RAISE EXCEPTION 'Ajuste só corrige atendimento ou pagamento.' USING ERRCODE = 'check_violation', CONSTRAINT = 'lancamentos_financeiros_ajuste_coerente';
  END IF;
  IF NEW.ajuste_remuneracao_centavos <> 0 AND (v_tipo <> 'atendimento' OR v_recebedor <> 'empresa') THEN
    RAISE EXCEPTION 'Ajuste de remuneração só em atendimento recebido pela empresa.' USING ERRCODE = 'check_violation', CONSTRAINT = 'lancamentos_financeiros_ajuste_coerente';
  END IF;
  SELECT coalesce(sum(l.efeito_centavos + l.ajuste_remuneracao_centavos), 0) INTO v_ajustado FROM public.lancamentos_financeiros l WHERE l.original_id = NEW.original_id;
  v_efetivo := (v_efeito + v_ajustado + NEW.efeito_centavos + NEW.ajuste_remuneracao_centavos) * v_sentido;
  IF v_efetivo < 0 OR v_efetivo > v_base THEN
    RAISE EXCEPTION 'Ajuste fora do limite do lançamento.' USING ERRCODE = 'check_violation', CONSTRAINT = 'lancamentos_financeiros_ajuste_coerente';
  END IF;
  RETURN NEW;
END;
$$;
