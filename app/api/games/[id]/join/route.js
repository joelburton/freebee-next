import { getSession, addPlayer, clientView } from "@/lib/sessions";

export async function POST(request, { params }) {
  const { id } = await params;
  const session = getSession(id);
  if (!session) {
    return Response.json({ error: "Game not found" }, { status: 404 });
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const result = addPlayer(session, body?.playerName);
  if (result.error) {
    return Response.json({ error: result.error }, { status: 400 });
  }

  const view = clientView(session);
  view.playerId = result.player.playerId;
  return Response.json(view);
}
