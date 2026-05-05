"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Game from "./Game";
import {
  clearSavedState,
  loadSavedState,
  saveState,
  setBanner,
} from "./storage";

async function fetchGame(id) {
  const resp = await fetch(`/api/games/${id}`);
  if (!resp.ok) return null;
  return resp.json();
}

async function postJson(url, body) {
  const resp = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data.error || "Request failed");
  }
  return resp.json();
}

export default function MultiLoader({ gameId }) {
  const router = useRouter();
  const [game, setGame] = useState(null);
  const [playerId, setPlayerId] = useState(null);
  const [actionError, setActionError] = useState("");
  const [nameInput, setNameInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [copyMsg, setCopyMsg] = useState("");
  // Once we've decided to follow nextGameId, ignore further triggers so
  // the clicker (who navigates directly from POST) and the SSE state
  // event (carrying nextGameId on the same broadcast) don't double-push.
  const navigatedAway = useRef(false);

  // Bring the player forward to a successor multi session. Clicker path,
  // SSE-driven path, and the initial-load path (if the URL points at an
  // already-superseded game) all funnel through here.
  function navigateToNext(nextId, useReplace = false) {
    if (navigatedAway.current) return;
    navigatedAway.current = true;
    const saved = loadSavedState();
    if (saved?.gameId === gameId && saved.playerId) {
      saveState({ gameId: nextId, playerId: saved.playerId });
    }
    if (useReplace) router.replace(`/g/${nextId}`);
    else router.push(`/g/${nextId}`);
  }

  // Initial GET: fetch state and try to reconnect using a saved playerId.
  // Bad URLs (no such game, or a solo game on the multi route) redirect
  // home with a one-shot banner so the bad URL doesn't linger and the
  // user can keep playing.
  //
  // The `cancelled` flag makes this re-runnable safely under React strict
  // mode's intentional double-mount. Don't add an initialDone-style guard
  // — strict mode would cancel the first fetch then skip the second run,
  // leaving game === null forever (bug reproduced from a stale guard).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const data = await fetchGame(gameId);
      if (cancelled) return;
      if (!data) {
        setBanner("That game doesn't exist.");
        router.replace("/");
        return;
      }
      if (data.mode !== "multi") {
        setBanner("That isn't a multiplayer game.");
        router.replace("/");
        return;
      }
      // The URL points at an already-continued game — bring the player
      // straight to the successor and replace history so back doesn't trap.
      if (data.nextGameId) {
        navigateToNext(data.nextGameId, true);
        return;
      }
      setGame(data);
      const saved = loadSavedState();
      if (
        saved &&
        saved.gameId === gameId &&
        saved.playerId &&
        data.players.some((p) => p.playerId === saved.playerId)
      ) {
        setPlayerId(saved.playerId);
      }
    })();
    return () => {
      cancelled = true;
    };
    // router is stable in real Next.js but not necessarily across renders;
    // we only want to refetch when gameId changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId]);

  // Live updates while in lobby. After state transitions to active/ended,
  // close this stream — the <Game> component opens its own.
  useEffect(() => {
    if (!game || game.state !== "lobby") return;
    if (typeof window === "undefined" || typeof EventSource === "undefined") {
      return;
    }
    const streamUrl = playerId
      ? `/api/games/${gameId}/stream?playerId=${encodeURIComponent(playerId)}`
      : `/api/games/${gameId}/stream`;
    const es = new EventSource(streamUrl);
    const handler = (evt) => {
      try {
        setGame(JSON.parse(evt.data));
      } catch {
        // ignore malformed
      }
    };
    es.addEventListener("state", handler);
    es.addEventListener("heartbeat", handler);
    return () => es.close();
    // We deliberately re-run only on state transitions and the local
    // playerId becoming known, not on every game update — otherwise the
    // stream would tear down on each broadcast.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId, game?.state, playerId]);

  async function handleJoin(evt) {
    evt.preventDefault();
    const name = nameInput.trim();
    if (!name) return;
    setBusy(true);
    setActionError("");
    try {
      const data = await postJson(`/api/games/${gameId}/join`, {
        playerName: name,
      });
      setGame(data);
      setPlayerId(data.playerId);
      saveState({ gameId, playerId: data.playerId });
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleStart() {
    setBusy(true);
    setActionError("");
    try {
      const data = await postJson(`/api/games/${gameId}/start`, { playerId });
      setGame(data);
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy(false);
    }
  }

  function handleCopyLink() {
    const url = window.location.href;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).then(
        () => {
          setCopyMsg("Link copied!");
          setTimeout(() => setCopyMsg(""), 2000);
        },
        () => setCopyMsg("Copy failed"),
      );
    } else {
      setCopyMsg(url);
    }
  }

  function goHome() {
    clearSavedState();
    router.push("/");
  }

  // Multi "New board" carries the same roster forward into a fresh game
  // and skips the lobby. Idempotent on the server: any later clicker on
  // the same ended game lands on the same successor session.
  async function handleNewBoard() {
    setActionError("");
    try {
      const data = await postJson(`/api/games/${gameId}/new-board`, {
        playerId,
      });
      navigateToNext(data.gameId);
    } catch (e) {
      setActionError(e.message);
    }
  }

  if (!game) {
    return <div className="App-loading">Loading game…</div>;
  }

  // Reused at the top of every non-game view (join / lobby / blocked).
  const siteHeader = (
    <header className="App-header">
      <h1>
        <Link href="/">Freebee</Link>
      </h1>
    </header>
  );

  // Not yet joined.
  if (!playerId) {
    if (game.state !== "lobby") {
      return (
        <div className="App-start">
          {siteHeader}
          <section className="App-card">
            <h2 className="App-card-title">Game already started</h2>
            <p>
              You can&rsquo;t join this game — it&rsquo;s already in progress.
            </p>
            <button
              type="button"
              className="App-start-go"
              onClick={() => router.push("/")}
            >
              Home
            </button>
          </section>
        </div>
      );
    }
    return (
      <div className="App-start">
        {siteHeader}
        <section className="App-card">
          <h2 className="App-card-title">Join game</h2>
          <p className="App-multi-roster-summary">
            {game.players.length === 1
              ? `${game.players[0].name} is waiting.`
              : `${game.players.map((p) => p.name).join(", ")} are waiting.`}
          </p>
          <form className="App-start-row" onSubmit={handleJoin}>
            <label className="App-start-field App-start-field-wide">
              <span>Your name</span>
              <input
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value.slice(0, 32))}
                placeholder="Name"
                spellCheck={false}
                autoComplete="off"
                autoFocus
                disabled={busy}
              />
            </label>
            <button
              type="submit"
              className="App-start-go"
              disabled={busy || !nameInput.trim()}
            >
              Join
            </button>
          </form>
          {actionError && <p className="App-start-error">{actionError}</p>}
        </section>
      </div>
    );
  }

  // Joined; in lobby.
  if (game.state === "lobby") {
    const isHost = game.hostId === playerId;
    return (
      <div className="App-start">
        {siteHeader}
        <section className="App-card App-card-lobby">
          <h2 className="App-card-title">Lobby</h2>
          <ul className="App-lobby-roster">
            {game.players.map((p) => (
              <li
                key={p.playerId}
                style={{ "--player-color": p.color }}
                className={`App-lobby-player${p.online === false ? " is-offline" : ""}`}
              >
                <span className="App-lobby-dot" aria-hidden="true" />
                <span className="App-lobby-name">{p.name}</span>
                {p.playerId === game.hostId && (
                  <span className="App-lobby-tag">host</span>
                )}
                {p.playerId === playerId && (
                  <span className="App-lobby-tag">you</span>
                )}
              </li>
            ))}
          </ul>
          <div className="App-lobby-share">
            <button
              type="button"
              className="App-start-go App-lobby-share-btn"
              onClick={handleCopyLink}
            >
              Copy share link
            </button>
            {copyMsg && <span className="App-lobby-copy-msg">{copyMsg}</span>}
          </div>
          {isHost ? (
            <button
              type="button"
              className="App-start-go"
              onClick={handleStart}
              disabled={busy}
            >
              Start game
            </button>
          ) : (
            <p className="App-multi-waiting">
              Waiting for {hostName(game)} to start…
            </p>
          )}
          {actionError && <p className="App-start-error">{actionError}</p>}
        </section>
      </div>
    );
  }

  // Active or ended → render Game with playerId. The Game component opens
  // its own SSE for live updates; this loader's SSE was closed when the
  // state transitioned out of "lobby".
  return (
    <Game
      key={gameId}
      game={game}
      playerId={playerId}
      onNewGame={handleNewBoard}
      onResetSetup={goHome}
      onNextGame={(id) => navigateToNext(id)}
    />
  );
}

function hostName(game) {
  const host = game.players.find((p) => p.playerId === game.hostId);
  return host ? host.name : "the host";
}
