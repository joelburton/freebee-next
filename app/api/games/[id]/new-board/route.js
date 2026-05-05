import {
  getSession,
  getMember,
  newBoardFromSession,
  clientView,
} from "@/lib/sessions";

// POST /api/games/:id/new-board
// Body: { playerId } — must be a member of the (multi) session.
// Creates (or returns) a successor multi session with the same roster
// and timer config, fresh random board, state="active". Idempotent.
export async function POST(request, { params }) {
  const { id } = await params;
  const session = getSession(id);
  if (!session) {
    return Response.json({ error: "Game not found" }, { status: 404 });
  }
  if (session.mode !== "multi") {
    return Response.json(
      { error: "Not a multiplayer game" },
      { status: 400 },
    );
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!getMember(session, body?.playerId)) {
    return Response.json({ error: "Not in this game" }, { status: 403 });
  }

  const next = await newBoardFromSession(session);
  if (next.error) {
    return Response.json({ error: next.error }, { status: 400 });
  }
  return Response.json(clientView(next));
}
