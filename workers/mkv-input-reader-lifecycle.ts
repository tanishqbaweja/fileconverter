/** Retire an owned reader even if browser source cancellation rejects. */
export async function releaseMkvInputReader(
  reader: Pick<ReadableStreamBYOBReader, "cancel" | "releaseLock">,
  reason: string | null,
): Promise<void> {
  if (reason !== null) {
    try { await reader.cancel(reason); }
    catch (error) {
      try { reader.releaseLock(); } catch { /* keep the original cancellation error */ }
      throw error;
    }
  }
  reader.releaseLock();
}
