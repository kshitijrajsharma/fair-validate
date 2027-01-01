import { bbox } from "@turf/bbox";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import { decompress } from "fzstd";
import { parquetReadObjects } from "hyparquet";
import { load, YAMLException } from "js-yaml";
import { z } from "zod";

import { YES_NO, type MyAnswer } from "./source";
import type { LocalAnswer, LocalProject } from "./store";
import type { MapTile } from "./tiles";

const text = z.string().min(1);
const differentTexts = (least: number, most: number) =>
  z
    .array(text)
    .min(least)
    .max(most)
    .refine((all) => new Set(all).size === all.length, "Each must be different")
    .optional();
const SETTINGS = z.object({
  title: text,
  question: text,
  instructions: z.string().default(""),
  credit: z.string().optional(),
  margin_meters: z.number().positive().default(10),
  allow_swipe: z.boolean().default(true),
  allow_zoom: z.boolean().default(true),
  photos: text.optional(),
  color_by: text.optional(),
  model_answer: text.optional(),
  model_areas: text.optional(),
  review_by: z.enum(["feature", "tile"]).default("feature"),
  answers: differentTexts(2, 3),
  reasons: differentTexts(2, 6),
  multiple_reasons: z.boolean().default(false),
  save_answers_to: z
    .string()
    .regex(/^[\w.-]+\/[\w.-]+$/, "Write it as name/dataset")
    .optional(),
});
// The build refuses review_by next to photos, so photos alone decide.
const CONFIG = SETTINGS.transform(({ photos, review_by, ...rest }) => ({
  ...rest,
  review_by: photos ? ("photo" as const) : review_by,
}));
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

const MOST_ZOOM = 24;

/** The map tile that a feature of a tile project stands for. */
export function mapTile({
  properties,
}: Pick<Feature, "properties">): MapTile | undefined {
  const [, z, x, y] =
    String(properties?.tile)
      .match(/^(\d+)\/(\d+)\/(\d+)$/)
      ?.map(Number) ?? [];
  return z <= MOST_ZOOM && Math.max(x, y) < 2 ** z ? { z, x, y } : undefined;
}

/** The parts of a model's answer, from text with commas or from a list. */
export const suggestions = (value: unknown): string[] =>
  String(value ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

function isPlaced(shape: Geometry): boolean {
  const [west, south, east, north] = bbox(shape);
  return (
    -180 <= west && west <= east && east <= 180 && -90 <= south && north <= 90
  );
}

const AREAS = z.object({
  type: z.enum(["Polygon", "MultiPolygon"]),
  coordinates: z.array(z.array(z.any())),
});

function isPlacedText(text: unknown): boolean {
  try {
    const shape = JSON.parse(String(text));
    return AREAS.safeParse(shape).success && isPlaced(shape);
  } catch (error) {
    // Text that is not JSON has no place, and the caller names the feature.
    if (!(error instanceof SyntaxError)) throw error;
    return false;
  }
}

function toFeature(
  { geometry, ...properties }: Record<string, unknown>,
  index: number,
  item: Config["review_by"],
  boxes?: string,
): Feature {
  if (item === "tile" && !mapTile({ properties }))
    throw new Error(
      `Feature ${index + 1} names no map tile. Build the project again.`,
    );
  const shape = geometry as Geometry | null;
  if (shape ? !isPlaced(shape) : item === "feature")
    throw new Error(
      `Feature ${index + 1} has no geometry in longitude and latitude. Build the project again.`,
    );
  if (boxes && properties[boxes] != null && !isPlacedText(properties[boxes]))
    throw new Error(
      `Feature ${index + 1} has no GeoJSON areas in ${boxes}. Build the project again.`,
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
  item: Config["review_by"] = "feature",
  boxes?: string,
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
  return {
    type: "FeatureCollection",
    features: toJson(rows).map((row, index) =>
      toFeature(row, index, item, boxes),
    ),
  };
}

/** Leaves out answers that the project no longer offers. */
export const givenAnswers = (
  { answers = YES_NO }: Pick<LocalProject, "answers">,
  saved: LocalAnswer[],
): MyAnswer[] =>
  saved
    .map((answer) => ({
      tileId: answer.index,
      choice: answers.indexOf(answer.answer),
      at: answer.at ?? 0,
      reasons: answer.reasons,
    }))
    .filter(({ choice }) => choice >= 0);

function winner(votes: number[]): number | null {
  const most = Math.max(...votes);
  return most && votes.indexOf(most) === votes.lastIndexOf(most)
    ? votes.indexOf(most)
    : null;
}

export function results(
  project: Pick<LocalProject, "features" | "answers" | "reasons" | "key">,
  saved: LocalAnswer[],
): FeatureCollection {
  const { features, answers = YES_NO, reasons = [], key } = project;
  const zeros = (names: string[]) =>
    features.features.map(() => names.map(() => 0));
  const votes = zeros(answers);
  const reasonCounts = zeros(reasons);
  for (const given of givenAnswers(project, saved)) {
    if (!votes[given.tileId]) continue;
    votes[given.tileId][given.choice]++;
    reasons.forEach((reason, at) => {
      if (given.choice === 1 && given.reasons?.includes(reason))
        reasonCounts[given.tileId][at]++;
    });
  }
  const counts = (names: string[], amounts: number[]) =>
    Object.fromEntries(names.map((name, at) => [name, amounts[at]]));
  return {
    ...features,
    features: features.features.map((feature, index) => {
      const choice = winner(votes[index]);
      const chosen = project.answers
        ? { answer: choice === null ? null : answers[choice] }
        : { valid: choice === null ? null : choice === 0 };
      return {
        ...feature,
        properties: {
          ...feature.properties,
          ...chosen,
          ...(key && { votes: counts(answers, votes[index]) }),
          ...(project.reasons && {
            reasons: counts(reasons, reasonCounts[index]),
          }),
        },
      };
    }),
  };
}
