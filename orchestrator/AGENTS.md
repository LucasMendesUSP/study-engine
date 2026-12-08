# AGENTS.md — Regras de Orquestração do Study Engine

## 1. Stack Travada (Zero Desvios)
- React 19 + TypeScript + Vite + Tailwind CSS + `vite-plugin-pwa` (Workbox offline-first).
- Persistência: `dexie` (IndexedDB). Proibido usar backend, Firebase ou `localStorage` para questões/logs.
- Renderização: `katex` (+ `mhchem`), `mermaid`, `recharts`.
- Validação de pacotes: `zod`.

## 2. Invariantes Arquiteturais
- `src/` NUNCA pode conter nomes de matérias fixos (ex: "Biologia", "Química") nem cores hardcoded. Tudo vem de `domain_config.json`.
- `orchestrator/CONTRACTS.ts` é somente leitura durante a execução dos subagentes. Alterações exigem aprovação humana.
- Alvos de toque móveis >= 48px de altura; layout otimizado para uso com uma mão.
- Proibido vazar a resposta correta no estado `feedback_wrong`.

## 3. Fronteira de Subagentes (One Folder, One Owner)
- **Agente A (Data & Persistence):** edita APENAS `src/core/db/` e `scripts/validate_pack.ts`.
- **Agente B (Learning Engine):** edita APENAS `src/core/engine/` e testes unitários `*.test.ts`.
- **Agente C (Renderers & Theme):** edita APENAS `src/core/theme/` e `src/core/renderers/`.
- **Agente D (UI Features):** edita APENAS `src/features/` (só inicia após Agentes A, B e C passarem nos testes).

## 4. Definition of Done (Gate de Aceite)
Nenhuma tarefa é considerada concluída sem:
1. `npm run typecheck` (zero erros TypeScript).
2. `npm run test` (testes de fila FIFO, mod 5, mod 30, streak ΔD e cursor circular verdes).
3. `npx tsx scripts/validate_pack.ts public/packs/_template_mock` retornando exit code 0.
