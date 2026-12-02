# Source and modification notice

Copyright (c) 2026 0xfunboy.

This package contains selected functions adapted from the supplied GoonersBot
source archive (`GoonersBot-main`). The original **0xfunboy Non-Commercial
License** is preserved without alteration in `GOONERSBOT_LICENSE.md` and applies
to the inherited portions. This extraction does not change or grant additional
rights under that license.

Material modifications made for the VEIL development prototype on 2026-11-23:

- Extracted social scoring, standing bands, friendship qualification and negative
  rapport decay from `src/social/standingService.ts` and
  `src/storage/repositories/socialStanding.ts` into pure ESM functions.
- Adapted the separate short-lived heat model from `src/services/heat.ts`;
  retained decay and de-escalation concepts, changed the escalation signals and
  mapped heat to a calm, firm reply plan rather than hostile reply directives.
- Adapted Unicode token/Jaccard logic from `src/memory/memoryDeduper.ts` and
  cosine similarity from `src/rag/types.ts`, adding dimension and finite-value
  validation.
- Adapted selected credential detection patterns from `src/utils/secrets.ts`,
  adding whole-message omission, email redaction and bounded input handling.
- Replaced Telegram handles and MongoDB repositories with opaque stable IDs and
  an isolated `(roomId, actorId, characterId)` JSON store.
- Added a transport-independent API, provenance, corrections, retractions,
  atomic file replacement, writer locking, optional HTTP inference adapters and
  the VEIL scene/decision/reply-plan output contract.
- Reimplemented a small deterministic planning and dialogue fallback following
  the architecture's separation of decision, memory and expression. The full
  GoonersBot Cortex, Telegram application and tool DAG are not included.

This is a modified VEIL extraction. It is not represented as an official
GoonersBot release or as an unchanged upstream implementation. No original
configuration, credentials, chat history, database content or user profiles
were included.

The complete implementation map, API and limitations are documented in
`../../docs/CORTEX_EXTRACTION.md`.
