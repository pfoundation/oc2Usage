/** `ServerRef.id` of the desktop app's own server, which loads the GUI and is `ctx.client`. */
export const SIDECAR = "sidecar";

/**
 * Which server's usage a session shows: its own server, which runs the session with its own provider connections,
 * unless that server has never answered the `ocUsage` RPC (`available === false`), e.g. because it does not load the
 * plugin. Then the desktop app's own server answers. Pending servers (`undefined`) keep their own, still loading view.
 */
export function usageServerID(
  serverID: string | undefined,
  available: boolean | undefined,
): string {
  if (!serverID || serverID === SIDECAR) return SIDECAR;
  return available === false ? SIDECAR : serverID;
}
