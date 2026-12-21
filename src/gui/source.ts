/** `ServerInfo.key` of the app's own server: Desktop's local server, or the server that hosts OpenCode Web. */
export const LOCAL = "local";

/**
 * Which server's usage a session on server `key` shows: its own server, which runs the session with its own provider
 * connections, unless that server has never answered the `ocUsage` RPC (`available === false`). That happens when it
 * does not load the plugin: the app's own server then serves this GUI part and may not reach the session's server,
 * so its own usage shows instead. Pending servers (`undefined`) keep their own, still loading view.
 */
export function usageServerKey(
  key: string | undefined,
  available: boolean | undefined,
): string {
  if (!key || key === LOCAL) return LOCAL;
  return available === false ? LOCAL : key;
}
