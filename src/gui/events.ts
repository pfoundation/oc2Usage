/** The part of the host's `Server` service used here. */
type EventSource<S> = {
  OnEvent(prefix: string, options?: { allServers?: boolean }): S;
};

/**
 * Server events whose type starts with `prefix`, from every server this copy of the GUI part may hear. Since OpenCode
 * 2.7.0 a copy that a remote server serves may hear only that server, and asking for all of them throws, which would
 * stop the whole part from loading. Without options the host gives such a copy its own server's events.
 */
export function onServerEvents<S>(server: EventSource<S>, prefix: string): S {
  try {
    return server.OnEvent(prefix, { allServers: true });
  } catch {
    return server.OnEvent(prefix);
  }
}
