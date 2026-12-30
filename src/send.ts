import { shareAnswers } from "./share";
import type { Answer } from "./store";

export const API: string = import.meta.env.VITE_API_URL ?? "/api/v1";

const LOCAL = "local/";

export const localSlug = (id: string) => LOCAL + id;

export async function postAnswers(
  projectSlug: string,
  answers: Answer[],
  keepalive = false,
): Promise<number> {
  if (projectSlug.startsWith(LOCAL))
    return shareAnswers(projectSlug.slice(LOCAL.length), answers[0].guest);
  const response = await fetch(
    `${API}/validation/projects/${projectSlug}/answers/`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        guest_id: answers[0].guest,
        answers: answers.map((answer) => ({
          tile_id: answer.tileId,
          valid: answer.valid,
        })),
      }),
      keepalive,
    },
  );
  return response.status;
}
