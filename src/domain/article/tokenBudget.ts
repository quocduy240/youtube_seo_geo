export interface AiTask<T> {
  key: string;
  inputChars: number;
  maxOutputTokens: number;
  payload: T;
}

/** Rough token estimate (~3 characters per token); actual usage comes from API response metadata. */
export const estimateTokens = (chars: number): number => Math.ceil(chars / 3);

export function planWithinBudget<T>(
  tasks: AiTask<T>[],
  remaining: number,
): { run: AiTask<T>[]; deferred: AiTask<T>[]; estimated: number } {
  const run: AiTask<T>[] = [];
  const deferred: AiTask<T>[] = [];
  let estimated = 0;

  for (const task of tasks) {
    const cost = estimateTokens(task.inputChars) + task.maxOutputTokens;
    if (estimated + cost <= remaining) {
      run.push(task);
      estimated += cost;
    } else {
      deferred.push(task);
    }
  }

  return { run, deferred, estimated };
}
