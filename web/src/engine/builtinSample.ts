const BASE_SENTENCES: readonly string[] = [
  "It was a quiet morning.",
  "She opened the window and looked out over the garden.",
  "Nobody had come.",
  "The old clock in the hall struck nine, and the sound drifted slowly through the empty house.",
  "He waited.",
  "A thin rain had begun to fall, covering the path with small, bright drops.",
  "\"Are you sure about this?\" she asked.",
  "He did not answer at once, because the question was harder than it sounded.",
  "The road to the village was long, and the travellers were tired.",
  "At last they saw the lights.",
  "Behind the church, a narrow lane led down to the river, where the boats lay quietly in the mud.",
  "Years later, he would remember that evening as the moment everything changed.",
  "Yes.",
  "The letter was short, but every word seemed to have been chosen with great care.",
  "Outside, the wind was rising.",
  "They sat by the fire and talked for hours about nothing in particular, which was exactly what they needed.",
  "The doctor shook his head.",
  "It was not the first time that the family had faced a difficult winter, but this one felt different from all the others.",
  "\"Come in,\" said the old man.",
  "On the table lay a map, a pair of gloves, and a cup of tea that had gone cold.",
  "She smiled.",
  "Whatever happened next, they would face it together.",
  "The market was crowded, loud, and full of the smell of fresh bread.",
  "He closed the book and put it back on the shelf where it had always stood.",
];

const MAX_WINDOW = 5;

function windows(size: number): string[] {
  return Array.from({ length: BASE_SENTENCES.length - size + 1 }, (_, start) =>
    BASE_SENTENCES.slice(start, start + size).join(" "),
  );
}

const REPEATS = 3;

const PASSAGES: readonly string[] = Array.from({ length: MAX_WINDOW }, (_, i) =>
  windows(i + 1),
).flat();

export const BUILTIN_SAMPLE: readonly string[] = Array.from(
  { length: REPEATS },
  () => PASSAGES,
).flat();
