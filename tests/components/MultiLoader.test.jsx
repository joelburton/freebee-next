import { StrictMode } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { STORAGE_KEY } from "@/components/storage";

const pushMock = vi.fn();
const replaceMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
}));

// Import after the mock so MultiLoader picks it up.
const { default: MultiLoader } = await import("@/components/MultiLoader");

class FakeEventSource {
  constructor(url) {
    this.url = url;
    this.listeners = {};
    this.closed = false;
    FakeEventSource.instances.push(this);
  }
  addEventListener(type, fn) {
    (this.listeners[type] ??= []).push(fn);
  }
  close() {
    this.closed = true;
  }
  emit(type, data) {
    for (const fn of this.listeners[type] || []) {
      fn({ data: JSON.stringify(data) });
    }
  }
}
FakeEventSource.instances = [];

const baseLobby = {
  gameId: "g1",
  mode: "multi",
  state: "lobby",
  hostId: "host-1",
  players: [{ playerId: "host-1", name: "Joel", color: "#1976d2" }],
  letters: "bdeint",
  center: "r",
  words: 4,
  total: 50,
  found: [],
  bonusFound: [],
  foundBy: {},
  score: 0,
  ended: false,
  paused: true,
  elapsed: 0,
  timerMode: "up",
  countdownSeconds: 0,
};

function mockFetch(handlers) {
  global.fetch = vi.fn(async (url, opts) => {
    for (const [matcher, handler] of handlers) {
      if (matcher(url, opts)) return handler(url, opts);
    }
    return { ok: false, status: 404, json: async () => ({}) };
  });
}

beforeEach(() => {
  pushMock.mockClear();
  replaceMock.mockClear();
  FakeEventSource.instances = [];
  globalThis.EventSource = FakeEventSource;
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("MultiLoader", () => {
  it("redirects home with a banner when the game is unknown", async () => {
    mockFetch([
      [
        (url) => url === "/api/games/nope",
        async () => ({ ok: false, status: 404, json: async () => ({}) }),
      ],
    ]);
    render(<MultiLoader gameId="nope" />);
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/"));
    expect(window.sessionStorage.getItem("freebee:banner")).toMatch(
      /doesn't exist/i,
    );
  });

  it("redirects home with a banner when the gameId is a solo game", async () => {
    mockFetch([
      [
        (url) => url === "/api/games/solo-1",
        async () => ({
          ok: true,
          json: async () => ({ ...baseLobby, mode: "solo", state: "active" }),
        }),
      ],
    ]);
    render(<MultiLoader gameId="solo-1" />);
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/"));
    expect(window.sessionStorage.getItem("freebee:banner")).toMatch(
      /multiplayer/i,
    );
  });

  it("shows the join card when in lobby and not yet a member", async () => {
    mockFetch([
      [
        (url) => url === "/api/games/g1",
        async () => ({ ok: true, json: async () => baseLobby }),
      ],
    ]);
    render(<MultiLoader gameId="g1" />);
    await screen.findByRole("heading", { name: "Join game" });
    expect(screen.getByText(/Joel is waiting/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Join" }),
    ).toBeDisabled();
  });

  it("joins and stores playerId in localStorage", async () => {
    const joined = {
      ...baseLobby,
      players: [
        ...baseLobby.players,
        { playerId: "alice-1", name: "Alice", color: "#e64a19" },
      ],
      playerId: "alice-1",
    };
    mockFetch([
      [
        (url, opts) =>
          url === "/api/games/g1" && (!opts || opts.method !== "POST"),
        async () => ({ ok: true, json: async () => baseLobby }),
      ],
      [
        (url, opts) => url === "/api/games/g1/join" && opts?.method === "POST",
        async () => ({ ok: true, json: async () => joined }),
      ],
    ]);
    const user = userEvent.setup();
    render(<MultiLoader gameId="g1" />);
    await screen.findByRole("heading", { name: "Join game" });
    await user.type(screen.getByPlaceholderText("Name"), "Alice");
    await user.click(screen.getByRole("button", { name: "Join" }));
    // Now in the lobby UI.
    await screen.findByRole("heading", { name: "Lobby" });
    expect(screen.getByText("Alice")).toBeInTheDocument();
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY));
    expect(stored).toEqual({ gameId: "g1", playerId: "alice-1" });
  });

  it("reconnects via saved playerId without showing the join card", async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ gameId: "g1", playerId: "host-1" }),
    );
    mockFetch([
      [
        (url) => url === "/api/games/g1",
        async () => ({ ok: true, json: async () => baseLobby }),
      ],
    ]);
    render(<MultiLoader gameId="g1" />);
    await screen.findByRole("heading", { name: "Lobby" });
    expect(
      screen.queryByRole("heading", { name: "Join game" }),
    ).toBeNull();
  });

  it("shows the host's Start button only to the host", async () => {
    const lobbyWithBuddy = {
      ...baseLobby,
      players: [
        ...baseLobby.players,
        { playerId: "buddy-1", name: "Buddy", color: "#e64a19" },
      ],
    };
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ gameId: "g1", playerId: "buddy-1" }),
    );
    mockFetch([
      [
        (url) => url === "/api/games/g1",
        async () => ({ ok: true, json: async () => lobbyWithBuddy }),
      ],
    ]);
    render(<MultiLoader gameId="g1" />);
    await screen.findByRole("heading", { name: "Lobby" });
    expect(
      screen.queryByRole("button", { name: /Start game/i }),
    ).toBeNull();
    expect(screen.getByText(/Waiting for Joel to start/)).toBeInTheDocument();
  });

  it("host clicking Start posts /start and renders Game on transition", async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ gameId: "g1", playerId: "host-1" }),
    );
    const active = {
      ...baseLobby,
      state: "active",
      paused: false,
      elapsed: 0,
    };
    mockFetch([
      [
        (url, opts) =>
          url === "/api/games/g1" && (!opts || opts.method !== "POST"),
        async () => ({ ok: true, json: async () => baseLobby }),
      ],
      [
        (url, opts) => url === "/api/games/g1/start" && opts?.method === "POST",
        async () => ({ ok: true, json: async () => active }),
      ],
    ]);
    const user = userEvent.setup();
    render(<MultiLoader gameId="g1" />);
    await user.click(
      await screen.findByRole("button", { name: /Start game/i }),
    );
    // Game UI rendered: outer letters appear.
    await waitFor(() =>
      expect(screen.getByText("R")).toBeInTheDocument(),
    );
  });

  it("blocks strangers when the game has already started", async () => {
    mockFetch([
      [
        (url) => url === "/api/games/g1",
        async () => ({
          ok: true,
          json: async () => ({ ...baseLobby, state: "active" }),
        }),
      ],
    ]);
    render(<MultiLoader gameId="g1" />);
    expect(
      await screen.findByRole("heading", { name: "Game already started" }),
    ).toBeInTheDocument();
  });

  it("greys out offline players in the lobby roster", async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ gameId: "g1", playerId: "host-1" }),
    );
    mockFetch([
      [
        (url) => url === "/api/games/g1",
        async () => ({
          ok: true,
          json: async () => ({
            ...baseLobby,
            players: [
              { ...baseLobby.players[0], online: true },
              {
                playerId: "afk-1",
                name: "Afk",
                color: "#e64a19",
                online: false,
              },
            ],
          }),
        }),
      ],
    ]);
    render(<MultiLoader gameId="g1" />);
    await screen.findByRole("heading", { name: "Lobby" });
    const players = document.querySelectorAll(".App-lobby-player");
    expect(players[0].classList.contains("is-offline")).toBe(false);
    expect(players[1].classList.contains("is-offline")).toBe(true);
  });

  it("opens the SSE stream with playerId in the URL after joining", async () => {
    const joined = {
      ...baseLobby,
      players: [
        ...baseLobby.players,
        { playerId: "alice-1", name: "Alice", color: "#e64a19" },
      ],
      playerId: "alice-1",
    };
    mockFetch([
      [
        (url, opts) =>
          url === "/api/games/g1" && (!opts || opts.method !== "POST"),
        async () => ({ ok: true, json: async () => baseLobby }),
      ],
      [
        (url, opts) => url === "/api/games/g1/join" && opts?.method === "POST",
        async () => ({ ok: true, json: async () => joined }),
      ],
    ]);
    const user = userEvent.setup();
    render(<MultiLoader gameId="g1" />);
    await screen.findByRole("heading", { name: "Join game" });
    await user.type(screen.getByPlaceholderText("Name"), "Alice");
    await user.click(screen.getByRole("button", { name: "Join" }));
    // After join, the lobby SSE re-opens with the new playerId.
    await waitFor(() => {
      const last = FakeEventSource.instances.at(-1);
      expect(last.url).toBe("/api/games/g1/stream?playerId=alice-1");
    });
  });

  it("loads the lobby under StrictMode (regression: double-mount must not cancel-and-skip)", async () => {
    mockFetch([
      [
        (url) => url === "/api/games/g1",
        async () => ({ ok: true, json: async () => baseLobby }),
      ],
    ]);
    render(
      <StrictMode>
        <MultiLoader gameId="g1" />
      </StrictMode>,
    );
    // Without the fix, this hangs on "Loading game…" forever because the
    // first effect's fetch is cancelled and the second skipped.
    await screen.findByRole("heading", { name: "Join game" });
  });

  it("live SSE state events update the lobby roster", async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ gameId: "g1", playerId: "host-1" }),
    );
    mockFetch([
      [
        (url) => url === "/api/games/g1",
        async () => ({ ok: true, json: async () => baseLobby }),
      ],
    ]);
    render(<MultiLoader gameId="g1" />);
    await screen.findByRole("heading", { name: "Lobby" });
    expect(FakeEventSource.instances).toHaveLength(1);
    act(() => {
      FakeEventSource.instances[0].emit("state", {
        ...baseLobby,
        players: [
          ...baseLobby.players,
          { playerId: "buddy-1", name: "Buddy", color: "#e64a19" },
        ],
      });
    });
    expect(screen.getByText("Buddy")).toBeInTheDocument();
  });

  it("non-clicker is also brought forward when nextGameId arrives via SSE", async () => {
    const ended = {
      ...baseLobby,
      state: "ended",
      ended: true,
      revealList: [],
    };
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ gameId: "g1", playerId: "host-1" }),
    );
    mockFetch([
      [
        (url) => url === "/api/games/g1",
        async () => ({ ok: true, json: async () => ended }),
      ],
    ]);
    render(<MultiLoader gameId="g1" />);
    // Wait for Game to mount and open its SSE.
    await waitFor(() =>
      expect(
        FakeEventSource.instances.some((es) =>
          es.url.startsWith("/api/games/g1/stream"),
        ),
      ).toBe(true),
    );
    const gameEs = FakeEventSource.instances.find((es) =>
      es.url.startsWith("/api/games/g1/stream"),
    );
    // Server's broadcast carries nextGameId on the old session.
    act(() => {
      gameEs.emit("state", {
        ...ended,
        nextGameId: "g2",
      });
    });
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/g/g2"));
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY))).toEqual({
      gameId: "g2",
      playerId: "host-1",
    });
  });

  it("'New board' on an ended game POSTs /new-board and navigates", async () => {
    const ended = {
      ...baseLobby,
      state: "ended",
      ended: true,
      revealList: [],
    };
    const successor = {
      ...baseLobby,
      gameId: "g2",
      state: "active",
      paused: false,
    };
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ gameId: "g1", playerId: "host-1" }),
    );
    mockFetch([
      [
        (url, opts) =>
          url === "/api/games/g1" && (!opts || opts.method !== "POST"),
        async () => ({ ok: true, json: async () => ended }),
      ],
      [
        (url, opts) =>
          url === "/api/games/g1/new-board" && opts?.method === "POST",
        async () => ({ ok: true, json: async () => successor }),
      ],
    ]);
    const user = userEvent.setup();
    render(<MultiLoader gameId="g1" />);
    // Game UI rendered (state === "ended" path).
    await screen.findByRole("button", { name: /New board/i });
    await user.click(screen.getByRole("button", { name: /New board/i }));
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/g/g2"));
    // Same playerId carried into the new game's stored pointer.
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY))).toEqual({
      gameId: "g2",
      playerId: "host-1",
    });
  });
});
