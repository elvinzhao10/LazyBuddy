# LazySeries 2.0.0 professional-work evaluation

## Scope

This evaluation uses [GDPval](https://openai.com/index/gdpval/) public professional briefs and original reference files, followed by an iterative document and dashboard workflow. GDPval covers 44 occupations in nine industries. The public dataset and expert-comparison methodology provide a more demanding starting point than a short synthetic coding demo. [Public dataset](https://huggingface.co/datasets/openai/gdpval) · [Grading methodology](https://evals.openai.com/gdpval/grading).

The tested host was Kimi Code CLI 2.10.1 with Magpie serving `openai/gpt-5.4`. The matched general arm used native Kimi without LazyKimi. The guided arm used LazyKimi 2.0.0 from installed revision `55deae48b56c0ec3352b4ed9919d279ec617e6ac`, native project tools, and adaptive coordination guidance. Both arms had the same local document, spreadsheet, presentation, PDF and statistical libraries. Each session used a separate project and profile. The initial guided portfolio used the six-server connector; the extended portfolio used a single dashboard connector with the native tool allowlist `project`, `visualize`, `dashboard_service`.

## Work performed

- **Initial portfolio.** five public briefs (rows 4, 104, 179, 204, 79), covering financial reporting, industrial engineering, event logistics, procurement and interview scheduling. All 258 published criteria were graded.
- **Extended portfolio.** twenty additional public briefs (rows 0, 1, 2, 75, 76, 78, 100, 103, 128, 150, 153, 154, 175, 176, 177, 178, 200, 201, 202, 203). All expected deliverable format sets were inspected. Six rows (2, 75, 103, 150, 177, 202) were selected for detailed rubric scoring before their results were available.
- **Revision.** both sessions inherited the same general-arm draft of the twenty-brief portfolio. They reviewed the source files, revised deliverables, produced initial/final audit manifests, and built an offline interactive portfolio dashboard.
- **Correction.** each session received independent quality feedback on the same six sampled tasks and its browser findings. They repaired the actual artifacts and dashboard. This is a coached iterative workflow, so the final rubric counts are separate from one-shot GDPval results.

## Hosted performance

| Stage | Arm | Wall time | Model requests | Uncached input tokens | Output tokens |
| --- | --- | ---: | ---: | ---: | ---: |
| Five-brief creation | General | 5.66 min | 16 | 65,394 | 32,753 |
| Five-brief creation | LazyKimi | 4.97 min | 105 | 214,509 | 78,119 |
| Twenty-brief creation | General | 4.19 min | 17 | 81,512 | 22,879 |
| Twenty-brief creation | LazyKimi | 7.51 min | 94 | 230,013 | 101,766 |
| Common-draft revision | General | 3.06 min | 23 | 91,195 | 21,227 |
| Common-draft revision | LazyKimi | 5.70 min | 68 | 301,256 | 76,557 |
| Feedback-driven correction | General | 5.54 min | 22 | 143,846 | 33,326 |
| Feedback-driven correction | LazyKimi | 5.28 min | 25 | 140,071 | 30,468 |
| **Extended stages (sum)** | **General** | **12.79 min** | **62** | **316,553** | **77,432** |
| **Extended stages (sum)** | **LazyKimi** | **18.48 min** | **187** | **671,340** | **208,791** |

The extended guided workflow used 18.48 minutes of actual summed agent-session wall time across creation, revision and correction. The general workflow took 12.79 minutes. Individual sessions finished in under 15 minutes; the longer duration is the sum of the three substantive stages, with no artificial delays. The revision comparison starts both arms from the same common draft to isolate the corrective workflow. Wall time excludes external grading and profile installation.

The initial guided session had five overlapping native role starts and completed sooner than the general session. The extended creation and revision sessions had four overlapping native role starts each and consumed more time and tokens than general Kimi. The corrective session used direct work with no observed native child start and comparable token use. Kimi hooks report session and role, so these counts do not identify distinct worker IDs or demonstrate peer messages.

The extended general arm received 4,750,729 total input tokens, including 4,434,176 cached tokens. The guided arm received 8,550,124 total input tokens, including 7,878,784 cached tokens. Provider-reported cached and uncached tokens are reported separately.

## Deliverable quality

The independent judge used the hosted model ID `openai/gpt-5.6-luna`, the published criteria, original references and independently extracted artifact contents. Criteria that could not be established from the extract were marked unknown. The table reports weighted points, with unknowns retained in the denominator. These are unofficial criterion estimates. The official GDPval methodology uses expert preference.

| Stage | Arm | Confirmed pass | Fail | Unknown |
| --- | --- | ---: | ---: | ---: |
| Five-brief creation | General | 209/455 (45.9%) | 172 | 74 |
| Five-brief creation | LazyKimi | 247/455 (54.3%) | 126 | 82 |
| Twenty-brief creation | General | 160/609 (26.3%) | 217 | 232 |
| Twenty-brief creation | LazyKimi | 216/609 (35.5%) | 186 | 207 |
| Common-draft revision | General | 177/609 (29.1%) | 207 | 225 |
| Common-draft revision | LazyKimi | 311/609 (51.1%) | 204 | 94 |
| Feedback-driven correction | General | 328/609 (53.9%) | 89 | 192 |
| Feedback-driven correction | LazyKimi | 357/609 (58.6%) | 147 | 105 |

All twenty expanded briefs produced parseable artifacts in the expected format sets in both creation sessions. Format completeness does not establish professional correctness. In the five-brief initial portfolio, neither arm produced the two required bazaar layout PDFs. One criterion about exact spreadsheet headers conflicted with the provided reference; both ratings were marked unknown in the adjusted totals. The original ratings were retained.

Both revision dashboards loaded all twenty tasks and passed their generated model/digest tests. Independent Chrome checks found horizontal overflow at 380 px in both, and the guided dashboard initially omitted source links. After the corrective stage both displayed source links, the twenty-task list, search empty results, selected task details, and fit the 380 px viewport. These checks exercise the generated portfolio workspace. Product dashboard acceptance is documented in the host guide.

### Detailed sampled criteria

Confirmed weighted points per sampled brief. Unknown criteria remain in each denominator.

| Public task row | Creation general / guided | Revision general / guided | Correction general / guided |
| --- | ---: | ---: | ---: |
| 2 | 29/95 · 25/95 | 31/95 · 33/95 | 29/95 · 32/95 |
| 75 | 16/67 · 19/67 | 16/67 · 11/67 | 48/67 · 25/67 |
| 103 | 15/62 · 48/62 | 9/62 · 23/62 | 59/62 · 39/62 |
| 150 | 10/163 · 11/163 | 14/163 · 137/163 | 39/163 · 134/163 |
| 177 | 51/125 · 61/125 | 53/125 · 55/125 | 67/125 · 57/125 |
| 202 | 39/97 · 52/97 | 54/97 · 52/97 | 86/97 · 70/97 |

The final guided arm established 29 more weighted passing points than general Kimi, while the general arm had fewer confirmed failures and more uninspectable points. The difference in unknowns prevents a definitive ranking of the true professional quality. The guided arm consumed 44.5% more cumulative execution time over the extended stages and approximately 2.1 times the uncached input tokens. In the final direct corrective stage, it was 4.7% faster with slightly fewer uncached input and output tokens.

## What this evaluation establishes

- Professional artifact creation and iterative correction can be coordinated through the native harness. A larger team can increase quality on selected tasks at substantial inference cost.
- Choose direct work for clear corrections and small groups for substantial independent work. Add slots where there are enough genuinely independent outcomes and integration cost is acceptable. Native worker availability alone does not justify dispatch.
- The single dashboard connector reduces the advertised connector surface for the extended tests. The different workloads and guidance prevent attributing their timing differences solely to connector scope.
- The results apply to the tested Kimi Code CLI, provider and tasks. Buddy, TRAE, Qoder, ZCode and DeepSeek have separate host-specific acceptance records. See [host compatibility](host-status-2.0.0.md) for those integrations.

## Reproducibility and limitations

At evaluation time the dataset reported revision `11e7900cdcac61bc4daf59e65feb238acda98fbf`. Use the public dataset task rows listed above and their original references in separate project directories. Keep grading rubrics outside generation workspaces until the explicit feedback-driven phase. Install the same native client and model provider, use the same document libraries, and compare one fresh general session with one fresh plugin-enabled session; record model response identifiers, elapsed time, total/cached/uncached input and output tokens. Inspect actual deliverables rather than relying on completion text. For the revision, give both arms an identical starting draft; for corrective delivery, use their observed feedback. The sampled rubric is fixed in advance.

The tasks are public and may appear in model training. This is one nonrandom sample and one run per arm, with shared gateway capacity and possible judge variability. Document extraction cannot establish all visual and recalculation requirements. A professional human review remains the standard for the official benchmark. Treat these results as workload-specific observations. [METR time horizons](https://metr.org/time-horizons/) measure difficulty in human expert time rather than agent wall time. [OSWorld](https://arxiv.org/abs/2404.07972) and [WorkArena++](https://arxiv.org/abs/2407.05291) are complementary computer and enterprise interaction benchmarks that were not executed in this comparison.
