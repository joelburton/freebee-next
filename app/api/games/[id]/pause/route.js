import {
  getSession,
  getMember,
  pauseSession,
  clientView,
} from "@/lib/sessions";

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

  if (session.mode === "multi") {
    if (!getMember(session, body?.playerId)) {
      return Response.json({ error: "Not in this game" }, { status: 403 });
    }
  }

  pauseSession(session);
  return Response.json(clientView(session));
}
