import { getSession, getMember, submitWord } from "@/lib/sessions";

export async function POST(request, { params }) {
  const { id } = await params;
  const session = getSession(id);
  if (!session) {
    return Response.json({ error: "Game not found" }, { status: 404 });
  }
  if (session.ended) {
    return Response.json({ error: "Game already ended" }, { status: 409 });
  }
  if (session.paused) {
    return Response.json({ error: "Game is paused" }, { status: 409 });
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const { word, playerId } = body || {};

  // Multi: must be active state and submitter must be in the roster.
  if (session.mode === "multi") {
    if (session.state !== "active") {
      return Response.json(
        { error: "Game is not active" },
        { status: 409 },
      );
    }
    if (!getMember(session, playerId)) {
      return Response.json({ error: "Not in this game" }, { status: 403 });
    }
  }

  return Response.json(submitWord(session, word, playerId || null));
}
