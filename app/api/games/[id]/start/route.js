import {
  getSession,
  startSession,
  isHost,
  clientView,
} from "@/lib/sessions";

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
  if (session.state !== "lobby") {
    return Response.json(
      { error: "Game already started" },
      { status: 409 },
    );
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!isHost(session, body?.playerId)) {
    return Response.json({ error: "Host only" }, { status: 403 });
  }

  startSession(session);
  return Response.json(clientView(session));
}
