"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Game from "./Game";
import {
  clearSavedState,
  loadSavedState,
  saveState,
  takeBanner,
} from "./storage";

async function postJson(url, body) {
  const resp = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data.error || "Failed to load");
  }
  return resp.json();
}

async function fetchGame(id) {
  const resp = await fetch(`/api/games/${id}`);
  if (!resp.ok) return null;
  return resp.json();
}

export function parseTime(s) {
  const m = (s || "").trim().match(/^(\d+):(\d{1,2})$/);
  if (!m) return null;
  const total = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  return total > 0 ? total : null;
}

export default function GameLoader() {
  const router = useRouter();

  const [game, setGame] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  // Solo card state.
  const [centerInput, setCenterInput] = useState("");
  const [outerInput, setOuterInput] = useState("");
  const [timerMode, setTimerMode] = useState("none");
  const [countdownInput, setCountdownInput] = useState("5:00");

  // Multi card state (independent timer/letters so each card is a
  // self-contained recipe).
  const [nameInput, setNameInput] = useState("");
  const [centerInputMulti, setCenterInputMulti] = useState("");
  const [outerInputMulti, setOuterInputMulti] = useState("");
  const [timerModeMulti, setTimerModeMulti] = useState("none");
  const [countdownInputMulti, setCountdownInputMulti] = useState("5:00");

  const [savedGame, setSavedGame] = useState(null);
  const [resumed, setResumed] = useState(false);
  const [banner, setBannerState] = useState(null);
  // Mutually exclusive tab between the two new-game flows.
  const [activeTab, setActiveTab] = useState("solo");

  // One-shot banner from a redirect (e.g., bad /g/<id> URL). Reading
  // sessionStorage in an effect is the only way to get a client-only
  // value after hydration; the lint rule's general advice doesn't apply.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBannerState(takeBanner());
  }, []);

  // On mount: if there's a savedGameId for a solo game, fetch its current
  // state. Multi saved-state lives behind /g/<id> and isn't surfaced as a
  // home-page resume card.
  useEffect(() => {
    const saved = loadSavedState();
    if (!saved) return;
    let cancelled = false;
    (async () => {
      const data = await fetchGame(saved.gameId);
      if (cancelled) return;
      if (!data) {
        clearSavedState();
        return;
      }
      if (data.mode === "multi") {
        // Don't treat multi games as solo "resume" candidates.
        return;
      }
      setSavedGame(data);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function ensureCountdown(mode, inputStr) {
    if (mode !== "down") return 0;
    const s = parseTime(inputStr);
    if (!s) {
      setError("Countdown must be M:SS or MM:SS (e.g. 5:00)");
      return null;
    }
    return s;
  }

  async function loadRandom() {
    const countdownSeconds = ensureCountdown(timerMode, countdownInput);
    if (countdownSeconds === null) return;
    setIsLoading(true);
    setError("");
    setResumed(false);
    try {
      setGame(
        await postJson("/api/games", { timerMode, countdownSeconds }),
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setIsLoading(false);
    }
  }

  async function loadCustom(evt) {
    evt.preventDefault();
    const countdownSeconds = ensureCountdown(timerMode, countdownInput);
    if (countdownSeconds === null) return;
    setIsLoading(true);
    setError("");
    setResumed(false);
    try {
      setGame(
        await postJson("/api/games", {
          letters: outerInput.toLowerCase(),
          center: centerInput.toLowerCase(),
          timerMode,
          countdownSeconds,
        }),
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setIsLoading(false);
    }
  }

  async function startMulti(extra = {}) {
    const cleanName = nameInput.trim();
    if (!cleanName) return;
    const countdownSeconds = ensureCountdown(
      timerModeMulti,
      countdownInputMulti,
    );
    if (countdownSeconds === null) return;
    setIsLoading(true);
    setError("");
    try {
      const data = await postJson("/api/games", {
        playerName: cleanName,
        timerMode: timerModeMulti,
        countdownSeconds,
        ...extra,
      });
      saveState({ gameId: data.gameId, playerId: data.playerId });
      router.push(`/g/${data.gameId}`);
    } catch (e) {
      setError(e.message);
      setIsLoading(false);
    }
  }

  async function loadMultiRandom() {
    return startMulti();
  }

  async function loadMultiCustom(evt) {
    evt.preventDefault();
    return startMulti({
      letters: outerInputMulti.toLowerCase(),
      center: centerInputMulti.toLowerCase(),
    });
  }

  function continueSaved() {
    if (!savedGame) return;
    setResumed(true);
    setGame(savedGame);
  }

  if (isLoading) {
    return <div className="App-loading">Loading game…</div>;
  }

  if (!game) {
    return (
      <div className="App-start">
        <header className="App-header App-header-home">
          <h1>
            <Link href="/">Freebee</Link>
          </h1>
        </header>
        {banner && (
          <div className="App-banner App-banner-error" role="alert">
            <span className="App-banner-msg">{banner}</span>
            <button
              type="button"
              className="App-banner-dismiss"
              onClick={() => setBannerState(null)}
              aria-label="Dismiss"
            >
              ×
            </button>
          </div>
        )}
        {savedGame && (
          <section
            className="App-card App-card-resume"
            aria-labelledby="resume-card-title"
          >
            <h2 className="App-card-title" id="resume-card-title">
              Resume
            </h2>
            <button
              type="button"
              className="App-continue"
              onClick={continueSaved}
              aria-label="Resume saved game"
            >
              <span className="App-continue-letters">
                {savedGame.center.toUpperCase()}{" "}
                <span className="App-continue-letters-outer">
                  {savedGame.letters.toUpperCase().split("").join(" ")}
                </span>
              </span>
              <span className="App-continue-stats">
                {savedGame.found.length} / {savedGame.words} words ·{" "}
                {savedGame.score} pts
                {savedGame.ended ? " · ended" : ""}
              </span>
            </button>
          </section>
        )}

        <section className="App-card App-card-tabbed">
          <div className="App-tabs" role="tablist" aria-label="New game">
            <button
              type="button"
              role="tab"
              id="tab-solo"
              aria-selected={activeTab === "solo"}
              aria-controls="new-game-panel"
              tabIndex={activeTab === "solo" ? 0 : -1}
              className={`App-tab${activeTab === "solo" ? " is-active" : ""}`}
              onClick={() => setActiveTab("solo")}
            >
              Play solo
            </button>
            <button
              type="button"
              role="tab"
              id="tab-multi"
              aria-selected={activeTab === "multi"}
              aria-controls="new-game-panel"
              tabIndex={activeTab === "multi" ? 0 : -1}
              className={`App-tab${activeTab === "multi" ? " is-active" : ""}`}
              onClick={() => setActiveTab("multi")}
            >
              Play with friends
            </button>
          </div>

          <div
            id="new-game-panel"
            role="tabpanel"
            aria-labelledby={activeTab === "solo" ? "tab-solo" : "tab-multi"}
            className="App-card-body"
          >
            {activeTab === "solo" ? (
              <>
                <TimerControls
                  radioGroup="timerMode-solo"
                  mode={timerMode}
                  onModeChange={setTimerMode}
                  countdown={countdownInput}
                  onCountdownChange={setCountdownInput}
                />

                <div className="App-start-row">
                  <span className="App-start-row-label">Random letters</span>
                  <button
                    type="button"
                    className="App-start-go"
                    onClick={loadRandom}
                    aria-label="Start with random letters"
                  >
                    Go
                  </button>
                </div>

                <form
                  className="App-start-row App-start-custom"
                  onSubmit={loadCustom}
                >
                  <label className="App-start-field">
                    <span>Center</span>
                    <input
                      value={centerInput}
                      onChange={(e) =>
                        setCenterInput(
                          e.target.value.toUpperCase().slice(0, 1),
                        )
                      }
                      maxLength={1}
                      spellCheck={false}
                      autoComplete="off"
                      placeholder="A"
                    />
                  </label>
                  <label className="App-start-field App-start-field-wide">
                    <span>Outer</span>
                    <input
                      value={outerInput}
                      onChange={(e) =>
                        setOuterInput(
                          e.target.value.toUpperCase().slice(0, 6),
                        )
                      }
                      maxLength={6}
                      spellCheck={false}
                      autoComplete="off"
                      placeholder="BCDEFG"
                    />
                  </label>
                  <button
                    type="submit"
                    className="App-start-go"
                    disabled={
                      centerInput.length !== 1 || outerInput.length !== 6
                    }
                    aria-label="Start with chosen letters"
                  >
                    Go
                  </button>
                </form>
              </>
            ) : (
              <>
                <label
                  className={`App-start-field App-start-field-wide${
                    nameInput.trim() ? "" : " is-required-empty"
                  }`}
                >
                  <span>Your name *</span>
                  <input
                    value={nameInput}
                    onChange={(e) =>
                      setNameInput(e.target.value.slice(0, 32))
                    }
                    spellCheck={false}
                    autoComplete="off"
                    placeholder="Name"
                    required
                  />
                </label>

                <TimerControls
                  radioGroup="timerMode-multi"
                  mode={timerModeMulti}
                  onModeChange={setTimerModeMulti}
                  countdown={countdownInputMulti}
                  onCountdownChange={setCountdownInputMulti}
                />

                <div className="App-start-row">
                  <span className="App-start-row-label">Random letters</span>
                  <button
                    type="button"
                    className="App-start-go"
                    onClick={loadMultiRandom}
                    disabled={!nameInput.trim()}
                    aria-label="Start multiplayer with random letters"
                  >
                    Go
                  </button>
                </div>

                <form
                  className="App-start-row App-start-custom"
                  onSubmit={loadMultiCustom}
                >
                  <label className="App-start-field">
                    <span>Center</span>
                    <input
                      value={centerInputMulti}
                      onChange={(e) =>
                        setCenterInputMulti(
                          e.target.value.toUpperCase().slice(0, 1),
                        )
                      }
                      maxLength={1}
                      spellCheck={false}
                      autoComplete="off"
                      placeholder="A"
                    />
                  </label>
                  <label className="App-start-field App-start-field-wide">
                    <span>Outer</span>
                    <input
                      value={outerInputMulti}
                      onChange={(e) =>
                        setOuterInputMulti(
                          e.target.value.toUpperCase().slice(0, 6),
                        )
                      }
                      maxLength={6}
                      spellCheck={false}
                      autoComplete="off"
                      placeholder="BCDEFG"
                    />
                  </label>
                  <button
                    type="submit"
                    className="App-start-go"
                    disabled={
                      !nameInput.trim() ||
                      centerInputMulti.length !== 1 ||
                      outerInputMulti.length !== 6
                    }
                    aria-label="Start multiplayer with chosen letters"
                  >
                    Go
                  </button>
                </form>
              </>
            )}
          </div>
        </section>

        {error && <p className="App-start-error">{error}</p>}
      </div>
    );
  }

  function resetSetup() {
    setGame(null);
    setError("");
    setResumed(false);
    const saved = loadSavedState();
    if (saved) {
      fetchGame(saved.gameId).then((data) => {
        if (data && data.mode !== "multi") {
          setSavedGame(data);
        } else {
          if (!data) clearSavedState();
          setSavedGame(null);
        }
      });
    } else {
      setSavedGame(null);
    }
  }

  function newBoard() {
    clearSavedState();
    setSavedGame(null);
    loadRandom();
  }

  return (
    <Game
      key={game.gameId + (resumed ? "-resumed" : "")}
      game={game}
      onNewGame={newBoard}
      onResetSetup={resetSetup}
    />
  );
}

function TimerControls({
  radioGroup,
  mode,
  onModeChange,
  countdown,
  onCountdownChange,
}) {
  return (
    <fieldset className="App-start-timer">
      <legend>Timer</legend>
      <label>
        <input
          type="radio"
          name={radioGroup}
          checked={mode === "none"}
          onChange={() => onModeChange("none")}
        />
        No timer
      </label>
      <label>
        <input
          type="radio"
          name={radioGroup}
          checked={mode === "up"}
          onChange={() => onModeChange("up")}
        />
        Count up
      </label>
      <label>
        <input
          type="radio"
          name={radioGroup}
          checked={mode === "down"}
          onChange={() => onModeChange("down")}
        />
        Countdown
        <input
          type="text"
          className="App-start-countdown"
          value={countdown}
          onChange={(e) => onCountdownChange(e.target.value)}
          onFocus={() => onModeChange("down")}
          placeholder="M:SS"
          size={5}
          aria-label="Countdown duration"
        />
      </label>
    </fieldset>
  );
}
