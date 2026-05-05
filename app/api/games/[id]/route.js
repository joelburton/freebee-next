import { getSession, clientView } from "@/lib/sessions";

export async function GET(_request, { params }) {
  const { id } = await params;
  const session = getSession(id);
  if (!session) {
    return Response.json({ error: "Game not found" }, { status: 404 });
  }
  return Response.json(clientView(session));
}
