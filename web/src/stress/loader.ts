import {
  AutoModelForSequenceClassification,
  AutoModelForTokenClassification,
  type DeviceType,
  PreTrainedTokenizer,
  PretrainedConfig,
  type ProgressInfo,
  Tensor,
} from "@huggingface/transformers";
import { type CharTokenizer, encodeWord, parseVocab } from "./charTokenizer";
import {
  type RawDictionaries,
  buildDictionaries,
  gunzipText,
} from "./dictionaries";
import {
  type DownloadSummary,
  type FileProgressMap,
  summarizeDownload,
  withFileProgress,
} from "./downloadProgress";
import type { Dictionaries, StressEngine, StressModels } from "./models";
import {
  type Entity,
  aggregateWords,
  locateTokens,
  softmaxRow,
} from "./wordPieces";

export const REPO = "ruaccent/accentuator";
export const REVISION = "b78ae5ea1e62beaf138bed1865cd8c3b0b5ca855";

const ACCENT_DIR = "nn/nn_accent";
const OMOGRAPH_DIR = "nn/nn_omograph/tiny2";
const YO_DIR = "nn/nn_yo_homograph_resolver";
const MAX_TOKENS = 512;
const OMOGRAPH_BATCH_SIZE = 32;
const SPECIAL_TOKENS_PER_SEQUENCE = 2;
const PRIMARY_LABEL = "STRESS_PRIMARY";

export type ByteProgress = (loaded: number, total: number) => void;
export type DownloadListener = (summary: DownloadSummary) => void;

export interface StressFiles {
  modelRoot: string;
  device: DeviceType;
  readBytes(path: string, onProgress: ByteProgress): Promise<Uint8Array<ArrayBuffer>>;
}

interface ModelConfig {
  id2label: Record<string, string>;
  max_position_embeddings: number;
}

interface ModelOutput {
  logits: Tensor;
}

type ModelRun = (inputs: object) => Promise<ModelOutput>;
type ModelKind = "token" | "sequence";

const decoder = new TextDecoder();

function labelsOf(config: ModelConfig): string[] {
  return Object.entries(config.id2label)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([, label]) => label);
}

function floats(tensor: Tensor): Float32Array {
  const { data } = tensor;
  if (!(data instanceof Float32Array)) {
    throw new Error(`Unexpected model output type: ${tensor.type}`);
  }
  return data;
}

function int64Row(values: readonly number[]): Tensor {
  return new Tensor("int64", BigInt64Array.from(values, BigInt), [1, values.length]);
}

class Downloads {
  private files: FileProgressMap = new Map();
  private readonly listener: DownloadListener;

  constructor(listener: DownloadListener) {
    this.listener = listener;
  }

  update = (file: string, loaded: number, total: number): void => {
    this.files = withFileProgress(this.files, file, loaded, total);
    this.listener(summarizeDownload(this.files));
  };

  finish(file: string): void {
    const seen = this.files.get(file);
    if (seen !== undefined) this.update(file, seen.total, seen.total);
  }

  onModelProgress = (info: ProgressInfo): void => {
    if (info.status === "progress") this.update(info.file, info.loaded, info.total);
    if (info.status === "done") this.finish(info.file);
  };
}

async function readBytes(
  files: StressFiles,
  downloads: Downloads,
  path: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = await files.readBytes(path, (loaded, total) =>
    downloads.update(path, loaded, total),
  );
  downloads.finish(path);
  return bytes;
}

async function readJson<T>(
  files: StressFiles,
  downloads: Downloads,
  path: string,
): Promise<T> {
  return JSON.parse(decoder.decode(await readBytes(files, downloads, path))) as T;
}

async function readDictionary<T>(
  files: StressFiles,
  downloads: Downloads,
  name: string,
): Promise<T> {
  const bytes = await readBytes(files, downloads, `dictionary/${name}.json.gz`);
  return JSON.parse(await gunzipText(bytes)) as T;
}

async function loadDictionaries(
  files: StressFiles,
  downloads: Downloads,
): Promise<Dictionaries> {
  const [accents, omographs, yoWords, yoHomographs] = await Promise.all([
    readDictionary<RawDictionaries["accents"]>(files, downloads, "accents_nn"),
    readDictionary<RawDictionaries["omographs"]>(files, downloads, "omographs"),
    readDictionary<RawDictionaries["yoWords"]>(files, downloads, "yo_words"),
    readDictionary<RawDictionaries["yoHomographs"]>(files, downloads, "yo_homographs"),
  ]);
  return buildDictionaries({ accents, omographs, yoWords, yoHomographs });
}

async function loadTokenizer(
  files: StressFiles,
  downloads: Downloads,
  dir: string,
): Promise<PreTrainedTokenizer> {
  const [tokenizerJson, tokenizerConfig] = await Promise.all([
    readJson<object>(files, downloads, `${dir}/tokenizer.json`),
    readJson<object>(files, downloads, `${dir}/tokenizer_config.json`),
  ]);
  return new PreTrainedTokenizer(tokenizerJson, tokenizerConfig);
}

async function loadModel(
  files: StressFiles,
  downloads: Downloads,
  dir: string,
  config: ModelConfig,
  kind: ModelKind,
): Promise<ModelRun> {
  const options = {
    subfolder: dir,
    model_file_name: "model",
    revision: REVISION,
    dtype: "fp32" as const,
    device: files.device,
    config: new PretrainedConfig(config),
    progress_callback: downloads.onModelProgress,
  };
  const model =
    kind === "sequence"
      ? await AutoModelForSequenceClassification.from_pretrained(files.modelRoot, options)
      : await AutoModelForTokenClassification.from_pretrained(files.modelRoot, options);
  return (inputs) => model(inputs) as Promise<ModelOutput>;
}

async function loadYo(files: StressFiles, downloads: Downloads) {
  const config = await readJson<ModelConfig>(files, downloads, `${YO_DIR}/config.json`);
  const [tokenizer, run] = await Promise.all([
    loadTokenizer(files, downloads, YO_DIR),
    loadModel(files, downloads, YO_DIR, config, "token"),
  ]);
  const labels = labelsOf(config);
  return async (text: string): Promise<Entity[]> => {
    const tokens = tokenizer.tokenize(text);
    if (tokens.length === 0) return [];
    const inputs = tokenizer(text, { truncation: true, max_length: MAX_TOKENS });
    const { logits } = await run(inputs);
    const [, length, labelCount] = logits.dims;
    const kept = Math.min(tokens.length, length - SPECIAL_TOKENS_PER_SEQUENCE);
    const data = floats(logits);
    const scores = Array.from({ length: kept }, (_, i) =>
      softmaxRow(data, (i + 1) * labelCount, labelCount),
    );
    logits.dispose();
    const spans = locateTokens(text, tokens.slice(0, kept), tokenizer.unk_token);
    return aggregateWords(spans, scores, labels);
  };
}

async function loadOmograph(files: StressFiles, downloads: Downloads) {
  const config = await readJson<ModelConfig>(
    files,
    downloads,
    `${OMOGRAPH_DIR}/config.json`,
  );
  const [tokenizer, run] = await Promise.all([
    loadTokenizer(files, downloads, OMOGRAPH_DIR),
    loadModel(files, downloads, OMOGRAPH_DIR, config, "sequence"),
  ]);
  const scoreBatch = async (texts: string[], hypotheses: string[]) => {
    const inputs = tokenizer(texts, {
      text_pair: hypotheses,
      padding: true,
      truncation: true,
      max_length: MAX_TOKENS,
    });
    const { logits } = await run(inputs);
    const labelCount = logits.dims[1];
    const data = floats(logits);
    const scores = texts.map((_, row) => softmaxRow(data, row * labelCount, labelCount)[1]);
    logits.dispose();
    return scores;
  };
  return async (texts: readonly string[], hypotheses: readonly string[]) => {
    const scores: number[] = [];
    for (let start = 0; start < texts.length; start += OMOGRAPH_BATCH_SIZE) {
      const end = start + OMOGRAPH_BATCH_SIZE;
      scores.push(
        ...(await scoreBatch(texts.slice(start, end), hypotheses.slice(start, end))),
      );
    }
    return scores;
  };
}

async function loadAccent(files: StressFiles, downloads: Downloads) {
  const config = await readJson<ModelConfig>(files, downloads, `${ACCENT_DIR}/config.json`);
  const [vocabBytes, run] = await Promise.all([
    readBytes(files, downloads, `${ACCENT_DIR}/vocab.txt`),
    loadModel(files, downloads, ACCENT_DIR, config, "token"),
  ]);
  const chars: CharTokenizer = parseVocab(decoder.decode(vocabBytes));
  const labels = labelsOf(config);
  const probabilities = async (word: string): Promise<number[][]> => {
    const encoded = encodeWord(chars, word);
    const { logits } = await run({
      input_ids: int64Row(encoded.inputIds),
      attention_mask: int64Row(encoded.attentionMask),
      token_type_ids: int64Row(encoded.tokenTypeIds),
    });
    const data = floats(logits);
    const rows = Array.from({ length: logits.dims[1] }, (_, i) =>
      softmaxRow(data, i * labels.length, labels.length),
    );
    logits.dispose();
    return rows.slice(1, -1);
  };
  return {
    probabilities,
    maxWordLength: config.max_position_embeddings - SPECIAL_TOKENS_PER_SEQUENCE,
    primaryId: labels.indexOf(PRIMARY_LABEL),
  };
}

export async function loadStressEngine(
  files: StressFiles,
  onDownload: DownloadListener,
): Promise<StressEngine> {
  const downloads = new Downloads(onDownload);
  const [dictionaries, accent, omograph, yo] = await Promise.all([
    loadDictionaries(files, downloads),
    loadAccent(files, downloads),
    loadOmograph(files, downloads),
    loadYo(files, downloads),
  ]);
  const models: StressModels = {
    maxWordLength: accent.maxWordLength,
    accentPrimaryId: accent.primaryId,
    yoEntities: yo,
    omographScores: omograph,
    accentProbabilities: accent.probabilities,
  };
  return { dictionaries, models };
}
