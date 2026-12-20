---
description: "Run a durable goal with checkpointed evidence and native collaboration."
---

Use the [lazy-ulw-loop skill](../skills/lazy-ulw-loop/SKILL.md) for this request.

`/lazy-ulw-loop "task" [--completion-promise=TEXT] [--strategy=reset|continue]`

Use the completion promise as an acceptance criterion. Continue from the
current loop state when asked to resume. Follow the configured iteration
budget and the applicable completion gates. Report verified results and
any criteria that remain open.
