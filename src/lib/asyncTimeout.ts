export class AsyncTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AsyncTimeoutError';
  }
}

/**
 * Races an async operation against a bounded deadline and clears the timer in
 * both success and failure paths so weak mobile connections never hang UI state.
 */
export function withTimeout<T>(
  operation: PromiseLike<T>,
  timeoutMs: number,
  timeoutMessage = 'Operasi kehabisan waktu. Periksa koneksi internetmu ya.'
): Promise<T> {
  let timerId: ReturnType<typeof setTimeout> | null = null;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timerId = setTimeout(() => {
      reject(new AsyncTimeoutError(timeoutMessage));
    }, timeoutMs);
  });

  return Promise.race([Promise.resolve(operation), timeoutPromise]).finally(
    () => {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
    }
  );
}
