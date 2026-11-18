/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { conferirVarianteDoBinario, IDENTIDADE_DA_VARIANTE, lerVariante, resolverUrlApi, validarUrlApi, varianteDeclarada, varianteDoPacote, VARIANTES } from "./variante.ts";

describe("variante do app", () => {
  it("existem somente dois ambientes", () => {
    assert.deepEqual([...VARIANTES], ["development", "production"]);
  });

  it("development: Jaaa Dev, pacote e scheme próprios", () => {
    assert.equal(lerVariante("development"), "development");
    assert.deepEqual(IDENTIDADE_DA_VARIANTE.development, { nome: "Jaaa Dev", pacote: "com.jaa.app.dev", scheme: "jaa-dev", canal: "development" });
  });

  it("production: Jaaa, pacote e scheme definitivos", () => {
    assert.equal(lerVariante("production"), "production");
    assert.deepEqual(IDENTIDADE_DA_VARIANTE.production, { nome: "Jaaa", pacote: "com.jaa.app", scheme: "jaa", canal: "production" });
  });

  it("sem APP_VARIANT é development — produção nunca é o padrão", () => {
    assert.equal(lerVariante(undefined), "development");
    assert.equal(lerVariante(""), "development");
  });

  it("variante inválida falha com mensagem clara", () => {
    for (const valor of ["preview", "staging", "homologacao", "Production", "dev"]) {
      assert.throws(() => lerVariante(valor), /APP_VARIANT inválida/, valor);
    }
  });

  it("o pacote instalado diz o ambiente do binário", () => {
    assert.equal(varianteDoPacote("com.jaa.app.dev"), "development");
    assert.equal(varianteDoPacote("com.jaa.app"), "production");
    assert.equal(varianteDoPacote("com.anonymous.mobile"), null);
    assert.equal(varianteDoPacote(null), null);
  });

  it("a variante declarada na configuração só aceita os dois valores", () => {
    assert.equal(varianteDeclarada("production"), "production");
    assert.equal(varianteDeclarada("preview"), null);
    assert.equal(varianteDeclarada(undefined), null);
  });
});

describe("guarda Development × Production", () => {
  it("cada pacote aceita somente o JavaScript do seu ambiente", () => {
    assert.deepEqual(conferirVarianteDoBinario("com.jaa.app", "production"), { ok: true });
    assert.deepEqual(conferirVarianteDoBinario("com.jaa.app.dev", "development"), { ok: true });
  });

  it("update de development nunca roda no app de produção, nem o contrário", () => {
    assert.equal(conferirVarianteDoBinario("com.jaa.app", "development").ok, false);
    assert.equal(conferirVarianteDoBinario("com.jaa.app.dev", "production").ok, false);
  });

  it("variante ausente ou inventada é recusada em binário conhecido", () => {
    for (const declarada of [undefined, null, "", "preview", "staging"]) {
      assert.equal(conferirVarianteDoBinario("com.jaa.app", declarada).ok, false, String(declarada));
      assert.equal(conferirVarianteDoBinario("com.jaa.app.dev", declarada).ok, false, String(declarada));
    }
  });

  it("pacote que não é do Jaaa é recusado", () => {
    assert.equal(conferirVarianteDoBinario("com.anonymous.mobile", "production").ok, false);
  });

  it("sem pacote conhecido (binário sem o módulo nativo) não há o que conferir", () => {
    assert.deepEqual(conferirVarianteDoBinario(null, "development"), { ok: true });
    assert.deepEqual(conferirVarianteDoBinario(undefined, "production"), { ok: true });
  });
});

describe("URL da API por contexto", () => {
  const LOCAIS = ["http://localhost:3333", "http://127.0.0.1:3333", "http://10.0.2.2:3333", "http://192.168.0.10:3333", "http://172.20.5.1:3333", "https://localhost:3333", "https://192.168.0.10"];
  const TUNEIS = ["https://jaa.loca.lt", "https://abc123.ngrok-free.app", "https://abc.ngrok.io", "https://algo.trycloudflare.com"];

  it("Development Client local aceita localhost e IPs da máquina", () => {
    for (const url of LOCAIS) assert.equal(validarUrlApi(url, { variante: "development", local: true }).ok, true, url);
  });

  it("development distribuído (build/update do EAS) recusa localhost, IP interno e HTTP", () => {
    for (const url of [...LOCAIS, "http://api.exemplo.com"]) assert.equal(validarUrlApi(url, { variante: "development", local: false }).ok, false, url);
  });

  it("development distribuído recusa túnel temporário", () => {
    for (const url of TUNEIS) assert.equal(validarUrlApi(url, { variante: "development", local: false }).ok, false, url);
  });

  it("production recusa localhost — inclusive pedindo modo local", () => {
    for (const url of [...LOCAIS, ...TUNEIS]) {
      assert.equal(validarUrlApi(url, { variante: "production", local: false }).ok, false, url);
      assert.equal(validarUrlApi(url, { variante: "production", local: true }).ok, false, url);
    }
  });

  it("URL ausente ou ilegível é recusada", () => {
    assert.equal(validarUrlApi(undefined, { variante: "development", local: false }).ok, false);
    assert.equal(validarUrlApi("api.exemplo.com", { variante: "development", local: false }).ok, false);
    assert.equal(validarUrlApi("*****", { variante: "production", local: false }).ok, false);
  });

  it("HTTPS público é aceito e sai sem barra final", () => {
    assert.deepEqual(validarUrlApi("https://api-dev.exemplo.com/", { variante: "development", local: false }), { ok: true, url: "https://api-dev.exemplo.com" });
    assert.deepEqual(validarUrlApi("https://api.exemplo.com", { variante: "production", local: false }), { ok: true, url: "https://api.exemplo.com" });
  });
});

describe("qual API o app usa (Metro × distribuído × produção)", () => {
  const metro = { variante: "development", servidoPeloMetro: true, configurada: undefined, hostDoBundler: "192.168.0.50" } as const;
  const distribuido = { ...metro, servidoPeloMetro: false, hostDoBundler: null } as const;

  it("Jaaa Dev servido pelo Metro, sem variável: o host do Metro, na porta da API", () => {
    assert.deepEqual(resolverUrlApi(metro), { ok: true, url: "http://192.168.0.50:3333" });
    assert.deepEqual(resolverUrlApi({ ...metro, hostDoBundler: "10.0.2.2" }), { ok: true, url: "http://10.0.2.2:3333" });
  });

  it("Jaaa Dev servido pelo Metro, com variável: ela vale (inclusive local), desde que seja URL http(s)", () => {
    assert.deepEqual(resolverUrlApi({ ...metro, configurada: "http://127.0.0.1:3333/" }), { ok: true, url: "http://127.0.0.1:3333" });
    assert.equal(resolverUrlApi({ ...metro, configurada: "127.0.0.1:3333" }).ok, false);
  });

  it("Jaaa Dev distribuído (APK do EAS, sem Metro): sem URL configurada falha — nunca localhost nem host inventado", () => {
    const resultado = resolverUrlApi(distribuido);
    assert.equal(resultado.ok, false);
    assert.match(resultado.ok ? "" : resultado.motivo, /não foi definida.*Development Client/s);
    // Mesmo que algum host apareça, sem Metro ele não é usado.
    assert.equal(resolverUrlApi({ ...distribuido, hostDoBundler: "192.168.0.50" }).ok, false);
    assert.deepEqual(resolverUrlApi({ ...distribuido, configurada: "https://api-dev.exemplo.com" }), { ok: true, url: "https://api-dev.exemplo.com" });
    assert.equal(resolverUrlApi({ ...distribuido, configurada: "http://192.168.0.50:3333" }).ok, false);
  });

  it("production exige a URL HTTPS pública — com ou sem Metro, nunca o host do Metro", () => {
    for (const servidoPeloMetro of [false, true]) {
      const producao = { variante: "production", servidoPeloMetro, configurada: undefined, hostDoBundler: "192.168.0.50" } as const;
      assert.equal(resolverUrlApi(producao).ok, false);
      assert.deepEqual(resolverUrlApi({ ...producao, configurada: "https://api.exemplo.com" }), { ok: true, url: "https://api.exemplo.com" });
    }
  });

  it("production recusa localhost, IP privado e túnel temporário — inclusive servida pelo Metro", () => {
    const urls = ["http://localhost:3333", "https://localhost", "http://192.168.0.50:3333", "https://192.168.0.50", "https://172.20.5.1", "https://10.0.0.2", "https://jaa.loca.lt", "https://abc.ngrok-free.app", "https://x.trycloudflare.com", "http://api.exemplo.com"];
    for (const configurada of urls) {
      for (const servidoPeloMetro of [false, true]) assert.equal(resolverUrlApi({ variante: "production", servidoPeloMetro, configurada, hostDoBundler: "192.168.0.50" }).ok, false, `${configurada} metro=${servidoPeloMetro}`);
    }
  });
});
