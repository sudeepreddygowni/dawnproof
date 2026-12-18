# Brand study and local export QA

![Three original dawnproof symbol studies, comparing a checked D, a rising horizon with a check, and a geometric checkpoint](concepts.svg)

[Open the 1048 × 580 study at 100%](concepts.svg) for the native 16 and 32 px comparisons. At 16 px the check in A comes close to the D's right wall. C's center becomes a very small dot. **B was selected**: the open diagonal remains legible, the dark row separates the sun from its horizon, and the silhouette conveys morning without another detail.

[Usage and generation](../../../apps/web/brand/README.md) · [Public assets](../../../apps/web/public/brand/)

| Local check | Result |
| --- | --- |
| Inventory and full pixel decoding | Passed: 10 SVG, 8 PNG, 1 ICO with three embedded PNG frames. No extra public files. |
| SVG dimensions | Three 192 × 32 lockups, three 152 × 32 wordmarks, two 32 × 32 symbols, 32 × 32 favicon, 1600 × 480 banner. Explicit view boxes, titles, no live text or linked fonts/images. |
| Transparent artwork | All lockups, wordmarks and symbols have clear corners and opaque ink. |
| PNG dimensions | Favicons 16, 32, 48 px square; Apple 180 px; app 192 and 512 px. Opaque 1200 × 630 OG and 1600 × 480 GitHub cards. |
| ICO container | Type 1; directory entries 16, 32, 48 px, 32 bpp. Offsets, lengths and payloads match the separately decoded PNGs. |
| Native 16 px favicon | Check sampled along both arms. For x = 1…14, row 11 is night, rows 12 and 13 are amber (zero-based). |
| Flat-fill contrast | Amber/night 11.07:1; paper/night 17.71:1. Amber/paper only 1.60:1: use the night-ink variant on light surfaces. |
| Repeat build | All 19 exports and the study sheet had identical SHA-256 digests before and after regeneration on the same host. |

Verified locally with Node 26.13.1, sharp 0.35.6, strict TypeScript and `node brand/verify.ts` from `apps/web`. Checks concern the exported files, not browser cache behavior, remote previews or publication.
