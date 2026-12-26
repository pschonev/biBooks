# Trailer

Source of the biBooks trailer, made with [HyperFrames](https://github.com/heygen-com/hyperframes) (Apache-2.0). Recordings, clips and renders are not committed.

1. Serve the web app: `cd ../web && npm run build && npx vite preview --port 4173`
2. Record both demo books (needs a Chromium build, path in `CHROME_PATH`):

   ```bash
   npm install
   CLEAN_LINE="Illustration" SPOT=1 ZOOM=2 VIEW_W=800 VIEW_H=780 node scripts/record.mjs quijote out/quijote3/don_quijote_es.epub out/quijote3/don_quixote_en.epub "Don Quijote de la Mancha" "Miguel de Cervantes" 0
   ```

   `out/quijote3/` holds two small EPUBs with chapters 1-3 of Don Quijote (Gutenberg #2000 Spanish, #996 Ormsby's English). The English one has an "[Illustration: …]" caption line at the start of chapter 1 for the Clean up step to delete. The recording drags both files onto the drop zones and shows an arrow cursor. `ZOOM=2` renders the 800x780 app at double resolution so the clips can be cropped close and stay sharp. `CLEAN_LINE` is the line deleted in Clean up. `SPOT=1` approves the second flagged pair, a real sentence pair rather than the chapter heading.

   Each run writes `out/clips/<name>.webm` and `<name>.json` with the time of every step. Cursor moves are eased and take 0.45-0.9 s depending on distance, so they stay smooth after speed-up. `verne-long` (chapters 1-3) only records matching, so the progress bar visibly runs through its stages; the short excerpt keeps a clean "Looks good" review.
3. Cut the clips into `assets/clips/` with ffmpeg. The JSON marks drift from the video, so find the page changes in the video itself: `ffmpeg -i out/clips/verne.webm -vf "crop=1600:900:0:0,scale=320:-1,select='gt(scene,0.02)',metadata=print:file=-" -an -f null -`. Filter: `crop=1600:900:0:0,setpts=PTS/<speed>,fps=30,scale=1920:1080:flags=lanczos`. Last cut (from `out/clips/quijote-smooth.webm`; for frame-exact ends use `trim=start=..:end=..,setpts=(PTS-STARTPTS)/<speed>` instead of `-ss/-to`):

   | Clip | Crop (w:h:x:y in 1600x1560) | From–to (s) | Speed | Length |
   |---|---|---|---|---|
   | upload.mp4 | 1470:1039:65:500 | 3.5–8.3 | 1.4545 | 3.3 s |
   | cleanup.mp4 | 1408:995:96:0 | 11.7–15.3 | 1.0 | 3.6 s |
   | matching.mp4 | 1408:995:96:205 | 20.3–34.76, then hold 0.4 s | 4.5175 | 3.6 s |
   | review.mp4 | 1408:995:96:120 | 44.3–47.3, then hold 0.3 s | 1.0 | 3.3 s |

   Filter: `crop=<w>:<h>:<x>:<y>,setpts=PTS/<speed>,fps=30,scale=1104:780:flags=lanczos`. Each clip is the window's exact size (1104x780), so it is shown unscaled.

   Add, Match and Review share one window (`#tour`) and crossfade, so each clip is one 3 s beat plus 0.3 s per neighbour. All three use the same framing (the whole app column, `scale(0.785)`). End every clip before the next step's page appears.

   The opening e-reader page is the body of a real CLI build of the first Don Quijote paragraphs (`out/quijote/`, Gutenberg #2000 Spanish and #996 Ormsby's English, both public domain), pasted into `#book-page`.

   The opening shows the alternating layout. Step 5 (25.9 s) shows the same Don Quijote passage side by side, then in Translation on tap. Both pages are HTML in `index.html`, not recordings. The T2 marker opens the English translation at 29.55 s (T1 is the chapter title). Keep the marker, the note and the text in sync if you change the excerpt.

   The four examples starting at 32.4 s use HTML and CSS. Adjust `tileAt` for their stagger. The flags and closing card take their timing from their respective `data-start` values.
4. Check and render: `npm run check`, then `npx hyperframes render -q delivery -o renders/trailer.mp4`. The delivery render is close to GitHub's 10 MB attachment limit, so compress it: `ffmpeg -i renders/trailer.mp4 -c:v libx264 -crf 22 -preset slow -pix_fmt yuv420p -movflags +faststart -an renders/trailer-small.mp4` (about 4 MB, visually identical).

`texts/` holds the short excerpt used for the first recording, with one clean chapter title per side. `../books/verne/` holds chapters 1-3 used for the matching clip (Verne in French and George Makepeace Towle's English translation, both public domain).

## Assets

- `assets/flags/`: country flags from [flag-icons](https://github.com/lipis/flag-icons) 7.5.0 (MIT, license in `assets/flags/LICENSE`). Flags stand for languages here, which is a simplification (e.g. the UK flag for English).
- `assets/fonts/`: Literata (SIL Open Font License).
- `assets/gsap.min.js`: GSAP 3.15.0 ([GSAP Standard License](https://gsap.com/standard-license), free to use and redistribute).
