/**
 * Returns a runner that executes async tasks one at a time, in call order. A failed task
 * rejects only its own caller; the queue keeps going.
 */
export function createSerialQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return function run<T>(task: () => Promise<T>): Promise<T> {
    const result = tail.then(task, task);
    tail = result.catch(() => undefined);
    return result;
  };
}
