/**
 * A server event that ends a session turn: success, failure, or an interruption other than the server shutting down.
 * The server part refreshes usage after these; the GUI part follows them for a server whose part it cannot hear.
 */
export function isTurnEnd(type: string, data?: unknown): boolean {
  if (type === "session.execution.succeeded") return true;
  if (type === "session.execution.failed") return true;
  if (type !== "session.execution.interrupted") return false;
  if (!data || typeof data !== "object") return true;
  return (data as { reason?: string }).reason !== "shutdown";
}
