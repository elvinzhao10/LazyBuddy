---
description: "Verify the requested outcome independently using current evidence and the checks required by its workflow."
---

Use the `lazy-verifier` skill for this request.

# /lazy-verifier

```
/lazy-verifier [task-id] [--adversarial=all|class1,class2]
```

For a bounded claim, choose the smallest independent check that can expose a
material error. When a formal DoneClaim is assigned, follow its current
evidence and terminal report contract. Apply the requested adversarial scope
and retain the checks required by the selected gate. Return the verdict,
observable result, evidence references and any unresolved proof.
