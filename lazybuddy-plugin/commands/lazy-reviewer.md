---
description: "Review a deliverable against its goal and evidence. Report PASS, FAIL or INCONCLUSIVE for the selected dimensions."
---

Use the `lazy-reviewer` skill for this request.

# /lazy-reviewer

```
/lazy-reviewer [--dimensions=all|correctness,security,...] [--files=<glob>]
```

Review the deliverable or selected files against the goal, constraints, and
current evidence. With no dimensions specified, choose the checks relevant to
the deliverable. An explicit list limits the review to those dimensions.
`--dimensions=all` requests correctness, code quality, security, design
coherence, and context completeness. Apply an assigned formal gate when the
current workflow requires it.

Return PASS, FAIL, or INCONCLUSIVE for each required dimension and an
aggregate verdict for that scope. Cite concrete evidence and actionable
findings. Explain missing evidence for any INCONCLUSIVE result.
