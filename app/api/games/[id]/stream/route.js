import {
  getSession,
  getMember,
  clientView,
  subscribeToSession,
  presenceConnect,
  presenceDisconnect,
} from "@/lib/sessions";

const HEARTBEAT_MS = 5000;
// Tight no-op ping (ignored by EventSource) to defeat proxy buffering —
// Cloudflare's edge in particular holds chunked responses until enough
// bytes accumulate or another write follows. A 1s ping forces a flush
// frequently enough that real events propagate within ~1s through every
// proxy I've tested.
const PING_MS = 1000;
// 2KB of comment payload sent once at the start: some edges buffer the
// first ~2KB of any response before forwarding. This pads past that.
const INITIAL_PADDING = ":" + " ".repeat(2048) + "\n\n";

export async function GET(request, { params }) {
  const { id } = await params;
  const session = getSession(id);
  if (!session) {
    return Response.json({ error: "Game not found" }, { status: 404 });
  }

  // ?playerId=X identifies the streaming client. For multi sessions we
  // count connections per member so multi-tab presence stays accurate.
  // Anonymous/observer streams (no playerId, or non-member) are still
  // served events but don't affect the roster's online status.
  const url = new URL(request.url);
  const playerId = url.searchParams.get("playerId");
  const isMember = !!getMember(session, playerId);

  const encoder = new TextEncoder();
  let unsubscribe = () => {};
  let heartbeat = null;
  let ping = null;
  let closed = false;
  let presenceCounted = false;

  const stream = new ReadableStream({
    start(controller) {
      const sendEvent = (event, data) => {
        if (closed) return;
        try {
          // Event payload, immediately followed by a separate comment
          // chunk. The trailing comment is the nudge that pushes the
          // event past a proxy that's coalescing small writes — without
          // it, a state event arriving between two pings can sit in a
          // buffer until the next 1s ping forces a flush.
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
          );
          controller.enqueue(encoder.encode(": flush\n\n"));
        } catch {
          cleanup();
        }
      };

      const cleanup = () => {
        if (closed) return;
        closed = true;
        unsubscribe();
        if (heartbeat) clearInterval(heartbeat);
        if (ping) clearInterval(ping);
        if (presenceCounted) {
          presenceCounted = false;
          const s = getSession(id);
          if (s) presenceDisconnect(s, playerId);
        }
        try {
          controller.close();
        } catch {
          // already closed
        }
      };

      // Mark the player online before the initial state send so the
      // hydration event already reflects this connection.
      if (isMember) {
        presenceConnect(session, playerId);
        presenceCounted = true;
      }

      // Initial padding to flush past any 2KB-style proxy buffer.
      try {
        controller.enqueue(encoder.encode(INITIAL_PADDING));
      } catch {
        cleanup();
        return;
      }

      // Initial hydration: send current state immediately.
      sendEvent("state", clientView(session));

      // Live updates: every state change broadcasts a new clientView.
      unsubscribe = subscribeToSession(id, (view) => sendEvent("state", view));

      // Heartbeat: a full state broadcast every HEARTBEAT_MS for drift
      // correction and to fire the server's auto-end check. Also keeps
      // proxies and clients confident the stream is alive.
      heartbeat = setInterval(() => {
        const s = getSession(id);
        if (!s) {
          cleanup();
          return;
        }
        sendEvent("heartbeat", clientView(s));
      }, HEARTBEAT_MS);

      // Comment-only ping for buffering proxies. Each ping is 8 bytes and
      // EventSource ignores comments, but the write forces a flush —
      // without it, Cloudflare's edge has been observed to hold chunked
      // SSE responses until they accumulate ~2KB, which can mean state
      // events arrive minutes late.
      ping = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          cleanup();
        }
      }, PING_MS);

      // Client disconnect → release subscription + decrement presence.
      request.signal.addEventListener("abort", cleanup);
      if (request.signal.aborted) cleanup();
    },
    cancel() {
      // Stream was cancelled (e.g., reader gone). Defensive cleanup.
      if (closed) return;
      closed = true;
      unsubscribe();
      if (heartbeat) clearInterval(heartbeat);
      if (ping) clearInterval(ping);
      if (presenceCounted) {
        presenceCounted = false;
        const s = getSession(id);
        if (s) presenceDisconnect(s, playerId);
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      // Disable Next.js / Nginx buffering so events flush immediately.
      "X-Accel-Buffering": "no",
    },
  });
}
