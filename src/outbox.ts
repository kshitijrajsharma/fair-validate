import { postAnswers } from "./send";
import { pendingAnswers, removeSent, type Answer } from "./store";

export const BATCH_SIZE = 50;

type FlushDeps = {
  pending: () => Promise<Answer[]>;
  removeSent: (answer: Answer) => Promise<unknown>;
  post: (projectSlug: string, answers: Answer[]) => Promise<number>;
};

function byProject(answers: Answer[]): Map<string, Answer[]> {
  const groups = new Map<string, Answer[]>();
  for (const answer of answers) {
    const group = groups.get(answer.projectSlug) ?? [];
    group.push(answer);
    groups.set(answer.projectSlug, group);
  }
  return groups;
}

/** Resolves to whether some answers are left to send again later. */
export async function flush(deps: FlushDeps): Promise<boolean> {
  let retry = false;
  for (const [projectSlug, answers] of byProject(await deps.pending())) {
    for (let start = 0; start < answers.length; start += BATCH_SIZE) {
      const batch = answers.slice(start, start + BATCH_SIZE);
      let status: number;
      try {
        status = await deps.post(projectSlug, batch);
      } catch (error) {
        if (!(error instanceof TypeError)) throw error;
        retry = true;
        break;
      }
      if (status === 404 || status === 410) {
        await Promise.all(answers.slice(start).map(deps.removeSent));
        break;
      }
      if (status !== 204 && status !== 400) {
        retry = true;
        break;
      }
      await Promise.all(batch.map(deps.removeSent));
    }
  }
  return retry;
}

export const sendPending = (keepalive = false) =>
  flush({
    pending: pendingAnswers,
    removeSent,
    post: (projectSlug, answers) =>
      postAnswers(projectSlug, answers, keepalive),
  });

export function backoff(failures: number): number {
  return Math.min(5_000 * 2 ** failures, 300_000);
}
