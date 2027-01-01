import { readFile } from "node:fs/promises";

import type { Feature } from "geojson";
import { describe, expect, it } from "vitest";

import {
  mapTile,
  readConfig,
  readFeatures,
  results,
  suggestions,
} from "./local-format";

const fixture = async (name: string) =>
  new Uint8Array(await readFile(`src/fixtures/${name}.parquet`)).buffer;

describe("readConfig", () => {
  it("names the missing setting", () => {
    expect(() => readConfig("title: Potholes")).toThrow("question");
  });

  it("fills in the settings that the file leaves out", () => {
    const yaml = "title: a\nquestion: b\n";

    expect(readConfig(yaml)).toMatchObject({
      allow_swipe: true,
      allow_zoom: true,
      multiple_reasons: false,
    });
    expect(
      readConfig(
        `${yaml}allow_swipe: false\nallow_zoom: false\nmultiple_reasons: true`,
      ),
    ).toMatchObject({
      allow_swipe: false,
      allow_zoom: false,
      multiple_reasons: true,
    });
  });

  it("takes two or three different answers", () => {
    const read = (answers: string) =>
      readConfig(`title: a\nquestion: b\nanswers: ${answers}`).answers;

    expect(read("[Yes, No, Not sure]")).toEqual(["Yes", "No", "Not sure"]);
    for (const wrong of ["[Yes]", "[a, b, c, d]", "[a, a]"])
      expect(() => read(wrong)).toThrow("answers");
  });

  it("takes two to six different reasons", () => {
    const read = (reasons: string) =>
      readConfig(`title: a\nquestion: b\nreasons: ${reasons}`).reasons;

    expect(read("[Not aligned, Bad imagery]")).toEqual([
      "Not aligned",
      "Bad imagery",
    ]);
    for (const wrong of ["[a]", "[a, b, c, d, e, f, g]", "[a, a]"])
      expect(() => read(wrong)).toThrow("reasons");
  });

  it("explains a file that is not YAML", () => {
    expect(() => readConfig("title: [")).toThrow("not valid YAML");
  });
});

describe("readFeatures", () => {
  it("turns GeoParquet rows into features that can be written as JSON", async () => {
    const { features } = await readFeatures(await fixture("points"));

    expect(JSON.parse(JSON.stringify(features[1]))).toEqual({
      type: "Feature",
      geometry: { type: "Point", coordinates: [84.01, 28] },
      properties: { chip: "b", image_id: "9007199254740993" },
    });
  });

  it("refuses projected coordinates", async () => {
    await expect(readFeatures(await fixture("utm"))).rejects.toThrow(
      "Feature 1 has no geometry in longitude and latitude",
    );
  });

  it("refuses a feature without a geometry", async () => {
    await expect(
      readFeatures(await fixture("missing-geometry")),
    ).rejects.toThrow("Feature 2 has no geometry");
  });

  it("takes a tile with nothing to outline", async () => {
    const { features } = await readFeatures(await fixture("tiles"), "tile");

    expect(features.map(({ geometry }) => geometry?.type)).toEqual([
      "Polygon",
      undefined,
      "Polygon",
    ]);
    expect(mapTile(features[1])).toEqual({
      z: 22,
      x: 3076125,
      y: 1754632,
    });
  });

  it("takes photos, which have no geometry", async () => {
    const yaml = "title: a\nquestion: b\nphotos: e";
    const item = readConfig(yaml).review_by;
    const { features } = await readFeatures(await fixture("photos"), item);

    expect(item).toBe("photo");
    expect(features.map(({ properties }) => properties?.id)).toEqual([
      "a",
      "b",
    ]);
  });

  it("refuses a feature that names no tile", async () => {
    await expect(readFeatures(await fixture("points"), "tile")).rejects.toThrow(
      "Feature 1 names no map tile",
    );
  });

  it("refuses model areas that are not GeoJSON areas", async () => {
    const read = async (column: string) =>
      readFeatures(await fixture("suggestions"), "feature", column);

    expect((await read("boxes")).features).toHaveLength(2);
    for (const wrong of ["problems", "id"])
      await expect(read(wrong)).rejects.toThrow(
        `Feature 1 has no GeoJSON areas in ${wrong}`,
      );
  });

  it("explains a file that is not Parquet", async () => {
    const file = new TextEncoder().encode('{"type":"FeatureCollection"}');
    await expect(readFeatures(file.buffer)).rejects.toThrow(
      "could not be read",
    );
  });
});

describe("suggestions", () => {
  it("reads text with commas and a list alike", () => {
    const parts = ["Not aligned", "Bad imagery"];

    expect(suggestions("Not aligned, Bad imagery")).toEqual(parts);
    expect(suggestions(parts)).toEqual(parts);
    expect(suggestions(null)).toEqual([]);
  });
});

describe("mapTile", () => {
  it("takes only a tile that exists", () => {
    const at = (tile: unknown) => mapTile({ properties: { tile } });

    expect(at("2/3/3")).toEqual({ z: 2, x: 3, y: 3 });
    for (const wrong of ["2/4/0", "2/0/4", "25/0/0", "2/3", "2/3/3.5", null])
      expect(at(wrong)).toBeUndefined();
  });
});

describe("results", () => {
  const point = (chip: string): Feature => ({
    type: "Feature",
    properties: { chip },
    geometry: { type: "Point", coordinates: [84, 28] },
  });
  const features = {
    type: "FeatureCollection" as const,
    features: [point("a"), point("b"), point("c")],
  };

  it("name the chosen answer and drop one no longer offered", () => {
    const saved = [
      { index: 0, answer: "Not sure" },
      { index: 1, answer: "No" },
      { index: 2, answer: "Maybe" },
    ];

    expect(
      results(
        { features, answers: ["Yes", "No", "Not sure"] },
        saved,
      ).features.map((feature) => feature.properties?.answer),
    ).toEqual(["Not sure", "No", null]);
  });

  it("of a shared project give the most common answer, and none when level", () => {
    const answer = (index: number, text: string) => ({ index, answer: text });

    expect(
      results({ features, key: "hf_abc" }, [
        answer(0, "Yes"),
        answer(0, "No"),
        answer(0, "Yes"),
        answer(1, "Yes"),
        answer(1, "No"),
      ]).features.map((feature) => feature.properties),
    ).toEqual([
      { chip: "a", valid: true, votes: { Yes: 2, No: 1 } },
      { chip: "b", valid: null, votes: { Yes: 1, No: 1 } },
      { chip: "c", valid: null, votes: { Yes: 0, No: 0 } },
    ]);
  });

  it("count each reason and drop one no longer offered", () => {
    const saved = [
      { index: 0, answer: "No", reasons: ["Not aligned", "Bad imagery"] },
      { index: 0, answer: "No", reasons: ["Not aligned", "Old reason"] },
      { index: 1, answer: "Yes", reasons: ["Not aligned"] },
    ];

    expect(
      results(
        { features, reasons: ["Not aligned", "Bad imagery"] },
        saved,
      ).features.map((feature) => feature.properties?.reasons),
    ).toEqual([
      { "Not aligned": 2, "Bad imagery": 1 },
      { "Not aligned": 0, "Bad imagery": 0 },
      { "Not aligned": 0, "Bad imagery": 0 },
    ]);
  });

  it("keep the original data and mark unanswered features null", () => {
    const answers = [
      { index: 0, answer: "Yes" },
      { index: 2, answer: "No" },
    ];

    expect(
      results({ features }, answers).features.map(
        (feature) => feature.properties,
      ),
    ).toEqual([
      { chip: "a", valid: true },
      { chip: "b", valid: null },
      { chip: "c", valid: false },
    ]);
  });
});
