---
paths:
  - "apps/api/**"
---

# API (apps/api)

- Antes de mexer num domínio, leia o documento dele em `docs/` (mapa em `docs/README.md`).
- Handlers finos; autorização centralizada (`autorizarEmpresa`, `autorizarOperacaoIdentidade`); eventos realtime só após o commit.
- Testes de banco só no banco descartável (importar o guarda `testes/apoio/exigir-banco-de-teste.ts`); provedores externos sempre falsos nos testes.
