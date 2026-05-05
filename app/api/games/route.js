import {
  createRandomSession,
  createCustomSession,
  clientView,
} from "@/lib/sessions";

export async function POST(request) {
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const { letters, center, timerMode, countdownSeconds, playerName } =
    body || {};

  // Presence of playerName (non-empty after trim) creates a multi session
  // with this player as host. Solo path is unchanged.
  const cleanName =
    typeof playerName === "string" ? playerName.trim() : "";
  const opts = {
    timerMode: timerMode === "down" || timerMode === "none" ? timerMode : "up",
    countdownSeconds: Number.isFinite(countdownSeconds)
      ? Math.max(0, Math.floor(countdownSeconds))
      : 0,
    ...(cleanName ? { playerName: cleanName } : {}),
  };

  let session;
  if (letters !== undefined || center !== undefined) {
    session = await createCustomSession({ letters, center, ...opts });
    if (session.error) {
      return Response.json({ error: session.error }, { status: 400 });
    }
  } else {
    session = await createRandomSession(opts);
  }

  // For multi creation, also surface the host's playerId so the client
  // can authenticate subsequent calls. Solo creation returns just the view.
  const view = clientView(session);
  if (session.mode === "multi") {
    view.playerId = session.hostId;
  }
  return Response.json(view);
}
