import { bbox } from "@turf/bbox";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import { decompress } from "fzstd";
import { parquetReadObjects } from "hyparquet";
import { load, YAMLException } from "js-yaml";
import { z } from "zod";

import { answerText } from "./share";
import { YES_NO, type MyAnswer } from "./source";
import type { LocalAnswer, LocalProject } from "./store";

const text = z.string().min(1);
const CONFIG = z.object({
  title: text,
  question: text,
  description: z.string().default(""),
  features: text,
  imagery: text,
  margin: z.number().positive().default(10),
  swipe: z.boolean().default(true),
  zoom: z.boolean().default(true),
  class_column: text.optional(),
  answers: z
    .array(text)
    .min(2)
    .max(3)
    .refine((all) => new Set(all).size === all.length, "Each must be different")
    .optional(),
  answers_dataset: z
    .string()
    .regex(/^[\w.-]+\/[\w.-]+$/, "Write it as name/dataset")
    .optional(),
});
export type Config = z.infer<typeof CONFIG>;

export function readConfig(text: string): Config {
  let values: unknown;
  try {
    values = load(text);
  } catch (error) {
    if (!(error instanceof YAMLException)) throw error;
    throw new Error(`The project file is not valid YAML: ${error.message}`);
  }
  const { data, error } = CONFIG.safeParse(values);
  if (error)
    throw new Error(
      `The project file is not complete. ${z.prettifyError(error)}`,
    );
  return data;
}

function toFeature(
  { geometry, ...properties }: Record<string, unknown>,
  index: number,
): Feature {
  const shape = geometry as Geometry | null;
  const [west, south, east, north] = shape ? bbox(shape) : [NaN, NaN, NaN, NaN];
  const placed =
    -180 <= west && west <= east && east <= 180 && -90 <= south && north <= 90;
  if (!placed)
    throw new Error(
      `Feature ${index + 1} has no geometry in longitude and latitude. Build the project again.`,
    );
  return { type: "Feature", geometry: shape as Geometry, properties };
}

// Parquet integers arrive as BigInt, which JSON cannot hold; a Number would round the largest ones.
const toJson = (rows: unknown): Record<string, unknown>[] =>
  JSON.parse(
    JSON.stringify(rows, (_, value) => {
      if (typeof value !== "bigint") return value;
      return Number.isSafeInteger(Number(value))
        ? Number(value)
        : String(value);
    }),
  );

export async function readFeatures(
  file: ArrayBuffer,
): Promise<FeatureCollection> {
  let rows: Record<string, unknown>[];
  try {
    rows = await parquetReadObjects({
      file,
      compressors: { ZSTD: (input) => decompress(input) },
    });
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    throw new Error(`The features file could not be read: ${error.message}`);
  }
  if (!rows.length) throw new Error("The features file has no features.");
  return { type: "FeatureCollection", features: toJson(rows).map(toFeature) };
}

/** Leaves out answers that the project no longer offers. */
export const givenAnswers = (
  { answers = YES_NO }: Pick<LocalProject, "answers">,
  saved: LocalAnswer[],
): MyAnswer[] =>
  saved
    .map((answer) => ({
      tileId: answer.index,
      choice: answers.indexOf(answerText(answer)),
      at: answer.at ?? 0,
    }))
    .filter(({ choice }) => choice >= 0);

function winner(votes: number[]): number | null {
  const most = Math.max(...votes);
  return most && votes.indexOf(most) === votes.lastIndexOf(most)
    ? votes.indexOf(most)
    : null;
}

export function results(
  project: Pick<LocalProject, "features" | "answers" | "key">,
  saved: LocalAnswer[],
): FeatureCollection {
  const { answers = YES_NO } = project;
  const votes = project.features.features.map(() => answers.map(() => 0));
  for (const { tileId, choice } of givenAnswers(project, saved))
    if (votes[tileId]) votes[tileId][choice]++;
  return {
    ...project.features,
    features: project.features.features.map((feature, index) => {
      const choice = winner(votes[index]);
      const chosen = project.answers
        ? { answer: choice === null ? null : answers[choice] }
        : { valid: choice === null ? null : choice === 0 };
      const counts = project.key && {
        votes: Object.fromEntries(
          answers.map((answer, at) => [answer, votes[index][at]]),
        ),
      };
      return {
        ...feature,
        properties: { ...feature.properties, ...chosen, ...counts },
      };
    }),
  };
}
