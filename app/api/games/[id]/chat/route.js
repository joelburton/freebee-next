import {
  getSession,
  getMember,
  addChatMessage,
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

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!getMember(session, body?.playerId)) {
    return Response.json({ error: "Not in this game" }, { status: 403 });
  }

  const result = addChatMessage(session, body.playerId, body.text);
  if (result.error) {
    return Response.json({ error: result.error }, { status: 400 });
  }
  return Response.json(clientView(session));
}
