# dawnproof identity

The sun is rising; its missing slice is a check. The mark stands for a verified morning handover, **not** a successful run or an approval. Pair state icons with explicit status text in the product.

## Use

- Write **dawnproof** in lowercase. The headline is “Autonomous engineering. Verified by morning.” Keep the two sentences together. It is brand copy, not an operational claim.
- On night (`#0B0E14`), use the primary `logo.svg`: dawn amber (`#F5B96B`) and paper (`#F4F5F7`). `symbol.svg` and `wordmark.svg` are amber on transparent. For single-ink lockups and wordmarks the suffix names the **ink**: `-light` for paper, `-dark` for night. On paper use `logo-dark.svg`, `wordmark-dark.svg` or `symbol-monochrome.svg`, never amber alone.
- The lockup is 192 × 32. Leave 8 units of clear space on each side at that size. Keep it at least 120 px wide; in tighter spaces use the 32 × 32 symbol down to 16 px. The standalone wordmark is 152 × 32. Scale uniformly. Do not redraw the check, stretch, rotate, outline, add shadow, or fill its cutout.
- Use the favicon family on browser chrome. Its dark backplate keeps the negative space readable. Use the full-bleed Apple and app tiles for OS shortcuts; let the platform apply its own corner mask.
- Use `alt="dawnproof"` for the identifying lockup and `alt=""` for decorative repeats, including a mark adjacent to the accessible product name. The banner and social image need the full headline in their text equivalent.

## Source and exports

`design.ts` holds the original geometry. The mark uses a radius-14 disc about (16, 18), cropped at y = 22. The long check edges follow x + y = 29 and 35. A 28 × 4 horizon starts at (2, 24). The single-storey a shares the d bowl and the p is a rotated d. The lettering is bespoke vector work, not a font download.

The two headline paths in `headline.json` are fixed Hanken Grotesk 600 artwork. Copyright 2021 The Hanken Grotesk Project Authors; [SIL OFL 1.1](https://openfontlicense.org/open-font-license-official-text/), distributed in `@fontsource/hanken-grotesk/LICENSE`. Use Hanken Grotesk for accompanying live type. No export needs a font installed.

From `apps/web` with the locked dependencies installed and Node 26 active:

```sh
node brand/generate.ts
node brand/verify.ts
```

The generator writes the public set to `public/brand` and the [study sheet](../../../runs/stage-06/brand/concepts.svg) to the run evidence. Regenerate rather than editing those files directly. Only to re-outline the headline artwork, run `python3 brand/outline.py` before generating (optional design tool: FontTools 4.62.1; local Latin WOFF from Fontsource 5.3.1). Normal generation, testing and deployment need no Python or network access for these assets.
