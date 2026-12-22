# Trailer

Source of the biBooks trailer, made with [HyperFrames](https://github.com/heygen-com/hyperframes) (Apache-2.0). Recordings, clips and renders are not committed.

1. Serve the web app: `cd ../web && npm run build && npx vite preview --port 4173`
2. Record both demo books (needs a Chromium build, path in `CHROME_PATH`):

   ```bash
   npm install
   node scripts/record.mjs verne texts/verne_fr.txt texts/verne_en.txt "Le tour du monde en quatre-vingts jours" "Jules Verne" 0
   MATCH_ONLY=1 node scripts/record.mjs verne-long ../books/verne/verne_fr.txt ../books/verne/verne_en.txt "Le tour du monde en quatre-vingts jours" "Jules Verne" 0
   ```

   Each run writes `out/clips/<name>.webm` and `<name>.json` with the time of every step. The recording shows a cursor dot. `verne-long` (chapters 1-3) only records matching, so the progress bar visibly runs through its stages; the short excerpt keeps a clean "Looks good" review.
3. Cut the clips into `assets/clips/` with ffmpeg. The JSON marks drift from the video, so find the page changes in the video itself: `ffmpeg -i out/clips/verne.webm -vf "crop=1600:900:0:0,scale=320:-1,select='gt(scene,0.02)',metadata=print:file=-" -an -f null -`. Filter: `crop=1600:900:0:0,setpts=PTS/<speed>,fps=30,scale=1920:1080:flags=lanczos`. Last cut:

   | Clip | Source | From–to (s) | Speed | Length |
   |---|---|---|---|---|
   | upload.mp4 | verne | 3.8–8.2 | 1.128 | 3.9 s |
   | matching.mp4 | verne-long | 14.9–46.9 | 7.619 | 4.2 s |
   | review.mp4 | verne | 20.9–26.3 | 1.385 | 3.9 s |

   Add, Match and Review share one window (`#tour`) and crossfade, so each clip is one 3.6 s beat plus 0.3 s per neighbour. All three use the same framing (the whole app column, `scale(0.785)`). End every clip before the next step's page appears.

   The Read slide uses no clip: the recording also saves both book previews (`out/clips/verne-preview-*.html`), whose body is pasted into the two e-reader pages in `index.html`.
4. Check and render: `npm run check`, then `npx hyperframes render -q delivery -o renders/trailer.mp4`.

`texts/` holds the short excerpt used for the first recording, with one clean chapter title per side. `../books/verne/` holds chapters 1-3 used for the matching clip (Verne in French and George Makepeace Towle's English translation, both public domain).

## Assets

- `assets/flags/`: country flags from [flag-icons](https://github.com/lipis/flag-icons) 7.5.0 (MIT, license in `assets/flags/LICENSE`). Flags stand for languages here, which is a simplification (e.g. the UK flag for English).
- `assets/fonts/`: Literata (SIL Open Font License).
- `assets/gsap.min.js`: GSAP 3.15.0 ([GSAP Standard License](https://gsap.com/standard-license), free to use and redistribute).
