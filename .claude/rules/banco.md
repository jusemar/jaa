---
paths:
  - "packages/banco/**"
---

# Banco (packages/banco)

- Detalhes (PostGIS, IDs, Better Auth, nomenclatura): `docs/api-realtime-banco.md`.
- Nunca editar migration aplicada; `when` do journal crescente; FKs compostas depois dos índices únicos; aplicar só com `npm run banco:migrar` explícito.
