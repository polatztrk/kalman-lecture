# Kalman filtering: lecture slides

An animated HTML slide deck. Part I builds the Kalman filter on an RL circuit; Parts II (drives) and III (SMPS) come later.
Everything is static and vendored (KaTeX, fonts), so it runs from GitHub Pages **and** offline from a USB stick.

## Run it

- **Locally:** open `index.html` in Chrome, Edge or Firefox. No server needed.
- **GitHub Pages:**
  ```bash
  git init && git add . && git commit -m "Kalman lecture, Part I"
  git branch -M main
  git remote add origin https://github.com/polatztrk/kalman-lecture.git
  git push -u origin main
  ```
  Then on GitHub: *Settings → Pages → Build and deployment → Deploy from a branch → `main` / root*.
  The deck appears at `https://polatztrk.github.io/kalman-lecture/` after a minute.
  `.nojekyll` is included so Pages serves every file as-is.

## Presenting

| Key | Action |
|---|---|
| → Space PgDn | next step (clickers work) |
| ← PgUp | previous step |
| Shift + → / ← | skip to next / previous slide |
| number, Enter | jump to slide |
| S | speaker window: notes, timer, next step |
| F | full screen |
| T | light (projector in a lit room) / dark theme |
| R | replay the current slide |
| B | black screen |
| H | help |

The URL keeps your place (`#/10.2` = slide 10, step 2), so a reload does not lose it.
Sliders on the live slides can be dragged during the talk; any automatic sweep stops when you touch one.

## Files

```
index.html          all slides: text, equations, speaker notes
assets/deck.js      slide engine (steps, keys, speaker view, scaling to 1920×1080)
assets/plot.js      small canvas plotting kit (axes, Gaussians, ellipses, scrolling scopes)
assets/part1.js     the Part I animations, one Deck.anim(...) per slide
assets/drives.js    PMSM and induction-machine EKFs (Part II) and the averaged DAB with its two-state filter (Part III); plain JS, testable in node
assets/part2.js     the Part II animations; BENCH_CFG at the top sets the bench-data channels and speed scale
assets/part3.js     the Part III animations (DAB waveforms, live load steps)
assets/data/        bench-data.js: the decimated scope captures shown on the bench slide
assets/deck.css     theme and layout
vendor/             KaTeX and Atkinson Hyperlegible Next, for offline use
```

## Adding slides

```html
<section class="slide" data-anim="myAnim" data-part="Part II: drives">
  <h2>A sentence that states the point of the slide</h2>
  <canvas style="width:1200px;height:600px"></canvas>
  <p data-step="1">Appears at step 1.</p>
  <p data-step="1" data-until="2">Visible only at step 1.</p>
  <div class="ctl" data-ctl="q" data-label="noise \(\sigma\)" data-min="0.01" data-max="1" data-value="0.1" data-unit="A" data-log></div>
  <aside class="notes">Speaker notes.</aside>
</section>
```

```js
// assets/part2.js, loaded after part1.js in index.html
Deck.anim('myAnim', (api) => {
  const S = api.surface('canvas'), q = api.ctl('q');
  let st = 0;
  return {
    steps: 2,                       // optional: more steps than the fragments define
    step(n, { seq }) { st = n; },   // seq = true when arriving by a single forward step
    frame(dt) { /* simulate and draw; runs only while the slide is on screen */ },
  };
});
```

Equations use `\( … \)` inline and `\[ … \]` display. `\htmlClass{hl1}{…}` inside an equation highlights that term at step 1 (`hl2` at step 2, and so on).

## Bench data

The bench slide plots `assets/data/bench-data.js`, decimated from the two scope captures (CH3, CH4, 80 µs, 20 s).
Set the channel mapping and the DAC scale at the top of `assets/part2.js`:

```js
window.BENCH_CFG = { ekf: 'ch4', enc: 'ch3', zeroV: 1.5, scale: 4096 / 3750, unit: 'pu' };
```

The scale follows the firmware's `DACVALS = Speed*1250 + 2048` on a 12-bit, 3.0 V DAC, so speed is in pu. Use `scale: null` to show % of the test's top speed instead.

## Colour meanings (kept for the whole lecture)

| Colour | Meaning |
|---|---|
| magenta dots | sensor samples \(y_k\) |
| amber | model / prediction \(\hat x^-, P^-\) |
| blue | Kalman estimate \(\hat x, P\), with ±2σ band |
| dashed ink | ground truth (never available to the DSP) |

Fonts: Atkinson Hyperlegible Next (SIL OFL), KaTeX (MIT). Licences are in `vendor/`.
