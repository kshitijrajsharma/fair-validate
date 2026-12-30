import { YES_NO } from "./source";
import {
  getLocalProject,
  getShared,
  localAnswers,
  putShared,
  type LocalAnswer,
  type LocalProject,
  type SharedAnswer,
  type SharedCopy,
} from "./store";
import { saveIfRoom } from "./tiles";

const HUB = "https://huggingface.co";
const FILE = "results.json";
const TRIES = 5;
const RETRY_WITHIN_MS = 1_500;

// Hugging Face answers 401 or 404 for a dataset that the key cannot see.
export const refuses = (status?: number) =>
  !!status && [401, 403, 404].includes(status);

export type ReadFailure = number | "damaged";

const authorization = ({ key }: LocalProject) => ({
  Authorization: `Bearer ${key}`,
});

export const answerText = ({ answer, valid }: LocalAnswer) =>
  answer ?? YES_NO[valid ? 0 : 1];

export function combine(
  shared: SharedAnswer[],
  project: string,
  person: string,
  mine: LocalAnswer[],
): SharedAnswer[] {
  const again = new Set(mine.map(({ index }) => index));
  return [
    ...shared.filter(
      (row) =>
        row.project !== project ||
        row.person !== person ||
        !again.has(row.feature),
    ),
    ...mine.map((answer) => ({
      project,
      feature: answer.index,
      person,
      answer: answerText(answer),
      at: new Date(answer.at ?? 0).toISOString(),
      reasons: answer.reasons,
    })),
  ];
}

// Everyone with the link can change the file, so its content is not trusted.
const isAnswers = (rows: unknown): rows is SharedAnswer[] =>
  Array.isArray(rows) &&
  rows.every(
    (row) =>
      Number.isInteger(row?.feature) &&
      row.feature >= 0 &&
      (row.reasons === undefined || Array.isArray(row.reasons)) &&
      [row.project, row.person, row.answer, ...(row.reasons ?? [])].every(
        (text) => typeof text === "string",
      ),
  );

function parse(text: string): SharedAnswer[] | undefined {
  try {
    const rows: unknown = JSON.parse(text);
    return isAnswers(rows) ? rows : undefined;
  } catch (error) {
    // Text that is not JSON is as damaged as JSON of another shape.
    if (!(error instanceof SyntaxError)) throw error;
    return undefined;
  }
}

export async function readShared(
  project: LocalProject,
  signal?: AbortSignal,
): Promise<ReadFailure | { commit: string; answers: SharedAnswer[] }> {
  const read = (path: string) =>
    fetch(`${HUB}/${path}`, {
      headers: authorization(project),
      cache: "no-store",
      signal,
    });
  const dataset = `datasets/${project.answers_dataset}`;
  const branch = await read(`api/${dataset}/revision/main`);
  if (!branch.ok) return branch.status;
  const { sha: commit } = (await branch.json()) as { sha: string };
  const file = await read(`${dataset}/resolve/${commit}/${FILE}`);
  if (file.status === 404) return { commit, answers: [] };
  if (!file.ok) return file.status;
  const answers = parse(await file.text());
  return answers ? { commit, answers } : "damaged";
}

function commitFile(
  project: LocalProject,
  parentCommit: string,
  answers: SharedAnswer[],
): Promise<Response> {
  const text = `[\n${answers.map((row) => JSON.stringify(row)).join(",\n")}\n]\n`;
  const content = btoa(
    Array.from(new TextEncoder().encode(text), (byte) =>
      String.fromCharCode(byte),
    ).join(""),
  );
  return fetch(`${HUB}/api/datasets/${project.answers_dataset}/commit/main`, {
    method: "POST",
    headers: {
      ...authorization(project),
      "Content-Type": "application/x-ndjson",
    },
    body: [
      { key: "header", value: { summary: "Add answers", parentCommit } },
      { key: "file", value: { path: FILE, content, encoding: "base64" } },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n"),
  });
}

export const keepShared = (id: string, copy: SharedCopy) =>
  saveIfRoom(putShared(id, copy));

async function rememberRefusal({ id, key }: LocalProject): Promise<void> {
  const answers = (await getShared(id))?.answers ?? [];
  await keepShared(id, { answers, refused: key });
}

/** Resolves to a status that `flush` understands: 204 sent, 410 no such project, others try again later. */
export async function shareAnswers(
  id: string,
  person: string,
): Promise<number> {
  const project = await getLocalProject(id);
  if (!project?.key) return 410;
  for (let attempt = 1; attempt <= TRIES; attempt++) {
    const found = await readShared(project);
    if (typeof found !== "object") {
      if (found !== "damaged" && refuses(found)) await rememberRefusal(project);
      return 503;
    }
    const answers = combine(found.answers, id, person, await localAnswers(id));
    const known = new Set(found.answers.map((row) => JSON.stringify(row)));
    if (answers.every((row) => known.has(JSON.stringify(row)))) {
      await keepShared(id, { answers });
      return 204;
    }
    const response = await commitFile(project, found.commit, answers);
    if (response.ok) {
      await keepShared(id, { answers });
      return 204;
    }
    if (refuses(response.status)) await rememberRefusal(project);
    // 412: someone else saved since the read. 409: someone else is saving now.
    if (response.status !== 412 && response.status !== 409) return 503;
    await new Promise((resolve) =>
      setTimeout(resolve, Math.random() * RETRY_WITHIN_MS * attempt),
    );
  }
  return 503;
}
