import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { STORAGE_KEY } from "@/components/storage";

const pushMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

const { default: GameLoader, parseTime } = await import(
  "@/components/GameLoader"
);

const fakeGame = {
  gameId: "g1",
  letters: "bdeint",
  center: "r",
  words: 4,
  total: 50,
  found: [],
  bonusFound: [],
  score: 0,
  ended: false,
  timerMode: "up",
  countdownSeconds: 0,
};

function mockFetch(handlers) {
  global.fetch = vi.fn(async (url, opts) => {
    for (const [matcher, handler] of handlers) {
      if (matcher(url, opts)) return handler(url, opts);
    }
    return { ok: false, json: async () => ({ error: "unhandled" }) };
  });
}

beforeEach(() => {
  pushMock.mockClear();
  window.localStorage.removeItem(STORAGE_KEY);
  vi.restoreAllMocks();
});

describe("parseTime", () => {
  it("parses M:SS", () => {
    expect(parseTime("5:00")).toBe(300);
    expect(parseTime("0:30")).toBe(30);
  });
  it("parses MM:SS", () => {
    expect(parseTime("12:34")).toBe(754);
  });
  it("trims whitespace", () => {
    expect(parseTime("  5:00 ")).toBe(300);
  });
  it("returns null for invalid input", () => {
    expect(parseTime("")).toBeNull();
    expect(parseTime("abc")).toBeNull();
    expect(parseTime("5")).toBeNull();
    expect(parseTime("5:")).toBeNull();
    expect(parseTime(":30")).toBeNull();
  });
  it("returns null for zero duration", () => {
    expect(parseTime("0:00")).toBeNull();
  });
});

describe("GameLoader", () => {
  it("Start POSTs to /api/games and renders the Game", async () => {
    mockFetch([
      [
        (url, opts) =>
          url === "/api/games" && opts && opts.method === "POST",
        async () => ({ ok: true, json: async () => fakeGame }),
      ],
    ]);
    const user = userEvent.setup();
    render(<GameLoader />);
    await user.click(screen.getByRole("button", { name: /Start with random letters/i }));
    await waitFor(() => expect(screen.getByText("R")).toBeInTheDocument());
    const [url, opts] = global.fetch.mock.calls[0];
    expect(url).toBe("/api/games");
    expect(opts.method).toBe("POST");
    const body = JSON.parse(opts.body);
    expect(body.timerMode).toBe("none");
    expect(body.letters).toBeUndefined();
  });

  it("shows the API error when create returns !ok", async () => {
    mockFetch([
      [
        () => true,
        async () => ({
          ok: false,
          json: async () => ({ error: "No valid words" }),
        }),
      ],
    ]);
    const user = userEvent.setup();
    render(<GameLoader />);
    await user.click(screen.getByRole("button", { name: /Start with random letters/i }));
    await waitFor(() =>
      expect(screen.getByText("No valid words")).toBeInTheDocument(),
    );
    expect(screen.queryByText("R")).toBeNull();
  });

  it("falls back to a generic error when the body has none", async () => {
    mockFetch([
      [() => true, async () => ({ ok: false, json: async () => ({}) })],
    ]);
    const user = userEvent.setup();
    render(<GameLoader />);
    await user.click(screen.getByRole("button", { name: /Start with random letters/i }));
    await waitFor(() =>
      expect(screen.getByText(/Failed to load/i)).toBeInTheDocument(),
    );
  });

  it("custom-letters submit posts lowercase letters/center in the body", async () => {
    mockFetch([
      [() => true, async () => ({ ok: true, json: async () => fakeGame })],
    ]);
    const user = userEvent.setup();
    render(<GameLoader />);
    const newGameCard = within(
      screen.getByRole("tabpanel", { name: "Play solo" }),
    );
    await user.type(newGameCard.getByPlaceholderText("A"), "R");
    await user.type(newGameCard.getByPlaceholderText("BCDEFG"), "BDEINT");
    await user.click(
      newGameCard.getByRole("button", {
        name: /Start with chosen letters/i,
      }),
    );
    await waitFor(() => expect(global.fetch).toHaveBeenCalled());
    const [url, opts] = global.fetch.mock.calls[0];
    expect(url).toBe("/api/games");
    const body = JSON.parse(opts.body);
    expect(body.letters).toBe("bdeint");
    expect(body.center).toBe("r");
  });

  it("Go button is disabled until both inputs are full", async () => {
    const user = userEvent.setup();
    render(<GameLoader />);
    const newGameCard = within(
      screen.getByRole("tabpanel", { name: "Play solo" }),
    );
    const go = newGameCard.getByRole("button", {
      name: /Start with chosen letters/i,
    });
    expect(go).toBeDisabled();
    await user.type(newGameCard.getByPlaceholderText("A"), "R");
    expect(go).toBeDisabled();
    await user.type(newGameCard.getByPlaceholderText("BCDEFG"), "BDEINT");
    expect(go).not.toBeDisabled();
  });

  it("rejects malformed countdown without firing a create", async () => {
    global.fetch = vi.fn();
    const user = userEvent.setup();
    render(<GameLoader />);
    const newGameCard = within(
      screen.getByRole("tabpanel", { name: "Play solo" }),
    );
    await user.click(newGameCard.getByRole("radio", { name: /Countdown/ }));
    const countdownInput = newGameCard.getByLabelText("Countdown duration");
    await user.clear(countdownInput);
    await user.type(countdownInput, "abc");
    await user.click(
      newGameCard.getByRole("button", {
        name: /Start with random letters/i,
      }),
    );
    expect(global.fetch).not.toHaveBeenCalled();
    expect(screen.getByText(/Countdown must be M:SS/)).toBeInTheDocument();
  });

  it("on mount, GETs the saved gameId and shows Continue with stats", async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ gameId: "g1" }),
    );
    mockFetch([
      [
        (url, opts) => url === "/api/games/g1" && (!opts || opts.method !== "POST"),
        async () => ({
          ok: true,
          json: async () => ({
            ...fakeGame,
            found: ["tribe"],
            score: 5,
            elapsed: 30,
            paused: true,
          }),
        }),
      ],
    ]);
    const user = userEvent.setup();
    render(<GameLoader />);
    const cont = await screen.findByRole("button", { name: /Resume saved game/i });
    expect(cont.textContent).toMatch(/1\s*\/\s*4/);
    expect(cont.textContent).toMatch(/5 pts/);
    await user.click(cont);
    await waitFor(() =>
      expect(screen.getByText("tribe")).toBeInTheDocument(),
    );
    expect(screen.getByText("0:30")).toBeInTheDocument();
  });

  it("resumes unpaused (no blur, clock can run)", async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ gameId: "g1", elapsed: 30 }),
    );
    mockFetch([
      [
        (url) => url === "/api/games/g1",
        async () => ({ ok: true, json: async () => fakeGame }),
      ],
    ]);
    const user = userEvent.setup();
    const { container } = render(<GameLoader />);
    await user.click(await screen.findByRole("button", { name: /Resume saved game/i }));
    await waitFor(() =>
      expect(screen.getByText("R")).toBeInTheDocument(),
    );
    // No paused state on resume: input enabled, no Resume button, no blur class.
    expect(screen.getByPlaceholderText("Type or click")).not.toBeDisabled();
    expect(screen.queryByRole("button", { name: "Resume" })).toBeNull();
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
    expect(container.querySelector(".is-blurred")).toBeNull();
  });

  it("resuming an ended game does not pause/blur (and shows New board action)", async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ gameId: "g1", elapsed: 30 }),
    );
    mockFetch([
      [
        (url) => url === "/api/games/g1",
        async () => ({
          ok: true,
          json: async () => ({
            ...fakeGame,
            ended: true,
            revealList: ["tribe"],
          }),
        }),
      ],
    ]);
    const user = userEvent.setup();
    const { container } = render(<GameLoader />);
    await user.click(await screen.findByRole("button", { name: /Resume saved game/i }));
    // Ended games show New board / New setup, not End game.
    await screen.findByRole("button", { name: /New board/i });
    expect(screen.queryByRole("button", { name: /End game/i })).toBeNull();
    expect(container.querySelector(".is-blurred")).toBeNull();
  });

  it("clears local pointer when the saved gameId 404s", async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ gameId: "missing", elapsed: 0 }),
    );
    mockFetch([
      [
        (url) => url === "/api/games/missing",
        async () => ({ ok: false, status: 404, json: async () => ({}) }),
      ],
    ]);
    render(<GameLoader />);
    await waitFor(() =>
      expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull(),
    );
    expect(
      screen.queryByRole("button", { name: /Resume saved game/i }),
    ).toBeNull();
  });

  it("does not show Continue when no saved state", () => {
    render(<GameLoader />);
    expect(
      screen.queryByRole("button", { name: /Resume saved game/i }),
    ).toBeNull();
  });

  it("shows a one-shot banner from sessionStorage and clears it on read", async () => {
    window.sessionStorage.setItem(
      "freebee:banner",
      "That game doesn't exist.",
    );
    render(<GameLoader />);
    expect(
      await screen.findByText(/doesn't exist/i),
    ).toBeInTheDocument();
    // Banner is one-shot: cleared from sessionStorage after first render.
    expect(window.sessionStorage.getItem("freebee:banner")).toBeNull();
  });

  it("dismiss button removes the banner", async () => {
    window.sessionStorage.setItem("freebee:banner", "Oops.");
    const user = userEvent.setup();
    render(<GameLoader />);
    await screen.findByText("Oops.");
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText("Oops.")).toBeNull();
  });

  it("does not surface multi saved state as a Resume card", async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ gameId: "g1", playerId: "host-1" }),
    );
    mockFetch([
      [
        (url) => url === "/api/games/g1",
        async () => ({
          ok: true,
          json: async () => ({ ...fakeGame, mode: "multi" }),
        }),
      ],
    ]);
    render(<GameLoader />);
    // Give the effect a tick to run.
    await waitFor(() => expect(global.fetch).toHaveBeenCalled());
    expect(
      screen.queryByRole("button", { name: /Resume saved game/i }),
    ).toBeNull();
  });
});

describe("GameLoader · Play with friends tab", () => {
  // The tabs default to "Play solo"; each test below opens the multi tab.
  async function openMultiTab(user) {
    await user.click(screen.getByRole("tab", { name: "Play with friends" }));
  }

  it("solo tab shows by default; multi controls aren't rendered", () => {
    render(<GameLoader />);
    expect(
      screen.getByRole("tabpanel", { name: "Play solo" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("tabpanel", { name: "Play with friends" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", {
        name: /Start multiplayer with random letters/i,
      }),
    ).toBeNull();
  });

  it("disables Start until a name is entered", async () => {
    const user = userEvent.setup();
    render(<GameLoader />);
    await openMultiTab(user);
    const start = screen.getByRole("button", {
      name: /Start multiplayer with random letters/i,
    });
    expect(start).toBeDisabled();
  });

  it("Start (random) posts /api/games with playerName and navigates to /g/:id", async () => {
    mockFetch([
      [
        (url, opts) =>
          url === "/api/games" && opts?.method === "POST",
        async () => ({
          ok: true,
          json: async () => ({
            ...fakeGame,
            mode: "multi",
            state: "lobby",
            playerId: "host-1",
          }),
        }),
      ],
    ]);
    const user = userEvent.setup();
    render(<GameLoader />);
    await openMultiTab(user);
    await user.type(screen.getByPlaceholderText("Name"), "Joel");
    await user.click(
      screen.getByRole("button", {
        name: /Start multiplayer with random letters/i,
      }),
    );
    await waitFor(() => expect(global.fetch).toHaveBeenCalled());
    const [url, opts] = global.fetch.mock.calls[0];
    expect(url).toBe("/api/games");
    const body = JSON.parse(opts.body);
    expect(body.playerName).toBe("Joel");
    expect(body.timerMode).toBe("none");
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/g/g1"));
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY));
    expect(stored).toEqual({ gameId: "g1", playerId: "host-1" });
  });

  it("name field label is marked required (red) when empty, normal once filled", async () => {
    const user = userEvent.setup();
    render(<GameLoader />);
    await openMultiTab(user);
    const nameInput = screen.getByPlaceholderText("Name");
    expect(nameInput.closest("label").classList.contains("is-required-empty"))
      .toBe(true);
    expect(nameInput).toBeRequired();
    await user.type(nameInput, "Joel");
    expect(nameInput.closest("label").classList.contains("is-required-empty"))
      .toBe(false);
  });

  it("Start (custom) requires both name and letters", async () => {
    const user = userEvent.setup();
    render(<GameLoader />);
    await openMultiTab(user);
    const start = screen.getByRole("button", {
      name: /Start multiplayer with chosen letters/i,
    });
    expect(start).toBeDisabled();
    await user.type(screen.getByPlaceholderText("Name"), "Joel");
    expect(start).toBeDisabled(); // letters still missing
    await user.type(screen.getByPlaceholderText("A"), "R");
    await user.type(screen.getByPlaceholderText("BCDEFG"), "BDEINT");
    expect(start).not.toBeDisabled();
  });
});
