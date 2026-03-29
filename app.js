import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js/+esm";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./supabase-config.js";

const ROUND_NAMES = [
  "Spades",
  "Diamonds",
  "Clubs",
  "Hearts",
  "No Trump",
  "Hearts",
  "Clubs",
  "Diamonds",
  "Spades",
  "No Trump",
];

const app = document.getElementById("app");
const connectionStatus = document.getElementById("connection-status");

const state = {
  supabase: null,
  sessionReady: false,
  authUserId: null,
  role: null,
  game: null,
  players: [],
  bets: [],
  results: [],
  currentPlayer: null,
  loading: true,
  error: "",
  info: "",
  joinCodeInput: "",
  nameInput: "",
  hostResultInputs: {},
  myBidInput: "",
  subscription: null,
};

boot().catch((error) => {
  console.error(error);
  state.error = error.message || "Failed to boot the app.";
  state.loading = false;
  render();
});

async function boot() {
  if (!SUPABASE_URL.startsWith("http") || SUPABASE_PUBLISHABLE_KEY.startsWith("YOUR_")) {
    connectionStatus.textContent = "Setup required";
    state.loading = false;
    state.error = "Add your Supabase URL and publishable key in supabase-config.js.";
    render();
    return;
  }

  state.supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
  await ensureSession();
  connectionStatus.textContent = "Live";
  connectionStatus.classList.add("pill", "blue");
  state.loading = false;

  const urlJoinCode = new URL(window.location.href).searchParams.get("join");
  if (urlJoinCode) {
    state.joinCodeInput = urlJoinCode.toUpperCase();
    await hydrateByJoinCode(urlJoinCode.toUpperCase());
  }

  render();
}

async function ensureSession() {
  const { data } = await state.supabase.auth.getSession();
  if (!data.session) {
    const { data: signInData, error } = await state.supabase.auth.signInAnonymously();
    if (error) {
      throw error;
    }
    state.authUserId = signInData.user.id;
  } else {
    state.authUserId = data.session.user.id;
  }
  state.sessionReady = true;
}

function render() {
  if (state.loading) {
    app.innerHTML = screenShell(`
      <div class="screen stack">
        <div class="surface card">
          <h2>Loading room state…</h2>
        </div>
      </div>
    `);
    return;
  }

  if (state.error) {
    app.innerHTML = screenShell(`
      <div class="screen stack">
        <div class="surface card">
          <h2>Setup blocked</h2>
          <p class="muted">${escapeHtml(state.error)}</p>
        </div>
      </div>
    `);
    return;
  }

  if (state.game && state.role === "host") {
    renderHost();
    return;
  }

  if (state.game && state.role === "player") {
    if (!state.currentPlayer) {
      state.info = "Enter your display name to join this room.";
      state.game = null;
      state.role = null;
      renderLanding();
      return;
    }
    renderPlayer();
    return;
  }

  renderLanding();
}

function renderLanding() {
  app.innerHTML = screenShell(`
    <section class="screen stack">
      <div class="surface card stack">
        <div>
          <p class="meta">Start a room</p>
          <h2>Create a host-controlled game</h2>
          <p class="muted">You’ll manage rounds and score entry. Players only need your join link or six-letter code.</p>
        </div>
        <div class="row mobile-stack">
          <button class="btn btn-primary" id="create-game-btn">Create game</button>
          <button class="btn btn-secondary" id="demo-join-btn">Join existing room</button>
        </div>
      </div>

      <div class="surface card stack">
        <div>
          <p class="meta">Join a room</p>
          <h2>Enter a code and your name</h2>
        </div>
        <div class="grid two">
          <label class="stack">
            <span class="mini muted">Room code</span>
            <input class="input" id="join-code-input" maxlength="6" placeholder="AB12CD" value="${escapeHtml(state.joinCodeInput)}">
          </label>
          <label class="stack">
            <span class="mini muted">Display name</span>
            <input class="input" id="join-name-input" maxlength="24" placeholder="Shree" value="${escapeHtml(state.nameInput)}">
          </label>
        </div>
        <div class="row mobile-stack">
          <button class="btn btn-primary" id="join-game-btn">Join room</button>
        </div>
        ${state.info ? `<p class="footer-note">${escapeHtml(state.info)}</p>` : ""}
      </div>
    </section>
  `);

  document.getElementById("create-game-btn").addEventListener("click", createGame);
  document.getElementById("demo-join-btn").addEventListener("click", () => {
    document.getElementById("join-code-input").focus();
  });
  document.getElementById("join-game-btn").addEventListener("click", joinGameFromLanding);
  document.getElementById("join-code-input").addEventListener("input", (event) => {
    state.joinCodeInput = event.target.value.toUpperCase();
    event.target.value = state.joinCodeInput;
  });
  document.getElementById("join-name-input").addEventListener("input", (event) => {
    state.nameInput = event.target.value;
  });
}

function renderHost() {
  const totals = getTotals();
  const currentRound = state.game.current_round_index;
  const players = sortedPlayers();
  const submittedCount = getCurrentRoundBets().length;
  const currentRoundResults = getResultsForRound(currentRound);
  const canReveal = state.game.status === "bidding" && players.length > 0 && submittedCount === players.length;
  const roundLabel = ROUND_NAMES[currentRound] || "Game complete";

  app.innerHTML = screenShell(`
    <section class="screen stack">
      ${state.info ? `<div class="surface card"><p class="footer-note">${escapeHtml(state.info)}</p></div>` : ""}
      <div class="surface card stack">
        <div class="round-hero">
          <div>
            <p class="meta">Host console</p>
            <div class="round-name">${escapeHtml(roundLabel)}</div>
            <p class="muted">Status: ${escapeHtml(formatStatus(state.game.status))}</p>
          </div>
          <div class="pill blue">Round ${currentRound + 1} / ${state.game.total_rounds}</div>
        </div>
        <div class="code-box">
          <div>
            <p class="meta">Join code</p>
            <p class="join-code">${escapeHtml(state.game.join_code)}</p>
            <p class="footer-note">Share: ${escapeHtml(getJoinUrl(state.game.join_code))}</p>
          </div>
          <div class="stack">
            <button class="btn btn-secondary" id="copy-link-btn">Copy link</button>
            <button class="btn btn-ghost" id="leave-host-btn">Leave room</button>
          </div>
        </div>
      </div>

      <div class="grid two">
        <div class="surface card stack">
          <div class="row between">
            <div>
              <p class="meta">Players</p>
              <h3>${players.length} joined</h3>
            </div>
            <div class="pill ${submittedCount === players.length && players.length ? "good" : "blue"}">${submittedCount}/${players.length} bets</div>
          </div>
          <div class="player-list">
            ${players.length ? players.map((player) => playerChip(player, totals[player.id] || 0, getCurrentRoundBetForPlayer(player.id))).join("") : `<div class="empty">No one has joined yet.</div>`}
          </div>
        </div>

        <div class="surface card stack">
          <div>
            <p class="meta">Round control</p>
            <h3>Advance the room</h3>
          </div>
          ${renderHostControls(canReveal, currentRoundResults)}
        </div>
      </div>

      <div class="grid two">
        <div class="surface card stack">
          <div class="row between">
            <div>
              <p class="meta">Standings</p>
              <h3>Live totals</h3>
            </div>
          </div>
          <div class="score-list">
            ${players.length ? players
              .slice()
              .sort((a, b) => (totals[b.id] || 0) - (totals[a.id] || 0))
              .map((player) => scoreRow(player.display_name, totals[player.id] || 0))
              .join("") : `<div class="empty">Standings appear once results are recorded.</div>`}
          </div>
        </div>

        <div class="surface card stack">
          <div>
            <p class="meta">History</p>
            <h3>Previous rounds</h3>
          </div>
          ${renderHistory(players)}
        </div>
      </div>
    </section>
  `);

  document.getElementById("copy-link-btn").addEventListener("click", copyJoinLink);
  document.getElementById("leave-host-btn").addEventListener("click", leaveRoom);

  if (state.game.status === "lobby") {
    document.getElementById("start-game-btn").addEventListener("click", startGame);
  }
  if (state.game.status === "bidding") {
    document.getElementById("reveal-bets-btn").addEventListener("click", revealBets);
  }
  if (state.game.status === "revealed") {
    document.getElementById("open-scoring-btn").addEventListener("click", openScoring);
  }
  if (state.game.status === "scoring") {
    const resultInputs = document.querySelectorAll("[data-result-input]");
    resultInputs.forEach((input) => {
      input.addEventListener("input", (event) => {
        state.hostResultInputs[event.target.dataset.playerId] = event.target.value;
      });
    });
    document.getElementById("lock-round-btn").addEventListener("click", lockRound);
  }
  if (state.game.status === "finished") {
    document.getElementById("new-room-btn").addEventListener("click", createGame);
  }
}

function renderHostControls(canReveal, currentRoundResults) {
  if (state.game.status === "lobby") {
    return `
      <div class="status-banner">
        Players can join now. Start the game when everyone is in.
      </div>
      <button class="btn btn-primary" id="start-game-btn" ${state.players.length < 2 ? "disabled" : ""}>Start game</button>
      <p class="footer-note">Minimum 2 players.</p>
    `;
  }

  if (state.game.status === "bidding") {
    return `
      <div class="status-banner">
        Bets stay private to players until you reveal the round.
      </div>
      <button class="btn btn-primary" id="reveal-bets-btn" ${canReveal ? "" : "disabled"}>Reveal all bets</button>
      <p class="footer-note">You can reveal once every joined player has submitted.</p>
    `;
  }

  if (state.game.status === "revealed") {
    const rows = sortedPlayers().map((player) => {
      const bet = getCurrentRoundBetForPlayer(player.id);
      return `
        <div class="history-row">
          <strong>${escapeHtml(player.display_name)}</strong>
          <span class="pill blue">Bid ${bet?.bid ?? "-"}</span>
        </div>
      `;
    }).join("");

    return `
      <div class="status-banner">
        Bets are revealed. Open scoring to record actual tricks won.
      </div>
      <div class="history-list">${rows}</div>
      <button class="btn btn-primary" id="open-scoring-btn">Enter round results</button>
    `;
  }

  if (state.game.status === "scoring") {
    const rows = sortedPlayers().map((player) => {
      const existing = currentRoundResults.find((result) => result.player_id === player.id);
      const value = state.hostResultInputs[player.id] ?? existing?.won ?? "";
      const bet = getCurrentRoundBetForPlayer(player.id);
      return `
        <div class="table-row body">
          <div>
            <strong>${escapeHtml(player.display_name)}</strong>
            <div class="mini muted">Bid ${bet?.bid ?? "-"}</div>
          </div>
          <div>${bet?.bid ?? "-"}</div>
          <div>
            <input
              class="input"
              data-result-input="true"
              data-player-id="${player.id}"
              inputmode="numeric"
              value="${escapeHtml(String(value))}"
              placeholder="Won">
          </div>
          <div>${existing ? calcScore(bet?.bid, existing.won) : "-"}</div>
        </div>
      `;
    }).join("");

    return `
      <div class="table">
        <div class="table-row header">
          <div>Player</div>
          <div>Bid</div>
          <div>Won</div>
          <div>Score</div>
        </div>
        ${rows}
      </div>
      <button class="btn btn-primary" id="lock-round-btn">Save results and advance</button>
      <p class="footer-note">On the last round, this finishes the game.</p>
    `;
  }

  return `
    <div class="status-banner">
      Game complete. Players can still view the final standings.
    </div>
    <button class="btn btn-primary" id="new-room-btn">Create another room</button>
  `;
}

function renderPlayer() {
  const currentRound = state.game.current_round_index;
  const roundLabel = ROUND_NAMES[currentRound] || "Finished";
  const myBet = getCurrentRoundBetForPlayer(state.currentPlayer?.id);
  const myResult = getResultsForRound(currentRound).find((result) => result.player_id === state.currentPlayer?.id);
  const totals = getTotals();
  const sorted = sortedPlayers().sort((a, b) => (totals[b.id] || 0) - (totals[a.id] || 0));
  const myBidValue = state.myBidInput || myBet?.bid || "";

  app.innerHTML = screenShell(`
    <section class="screen stack">
      ${state.info ? `<div class="surface card"><p class="footer-note">${escapeHtml(state.info)}</p></div>` : ""}
      <div class="surface card stack">
        <div class="row between wrap">
          <div>
            <p class="meta">Player view</p>
            <h2>${escapeHtml(state.currentPlayer.display_name)}</h2>
            <p class="muted">Room ${escapeHtml(state.game.join_code)}</p>
          </div>
          <div class="pill blue">${escapeHtml(formatStatus(state.game.status))}</div>
        </div>
      </div>

      <div class="surface submit-panel stack">
        <div class="row between wrap">
          <div>
            <p class="meta">Current round</p>
            <div class="round-name">${escapeHtml(roundLabel)}</div>
          </div>
          <div class="pill">${currentRound + 1} / ${state.game.total_rounds}</div>
        </div>
        ${renderPlayerAction(myBidValue, myBet, myResult)}
      </div>

      <div class="grid two">
        <div class="surface card stack">
          <div class="row between">
            <div>
              <p class="meta">Standings</p>
              <h3>Room totals</h3>
            </div>
          </div>
          <div class="score-list">
            ${sorted.map((player) => scoreRow(player.display_name, totals[player.id] || 0)).join("")}
          </div>
        </div>

        <div class="surface card stack">
          <div>
            <p class="meta">Round history</p>
            <h3>Your rounds</h3>
          </div>
          ${renderPlayerHistory()}
        </div>
      </div>

      <div class="surface card stack">
        <button class="btn btn-ghost" id="leave-player-btn">Leave room</button>
      </div>
    </section>
  `);

  if (state.game.status === "bidding") {
    document.getElementById("my-bid-input").addEventListener("input", (event) => {
      state.myBidInput = event.target.value;
    });
    document.getElementById("submit-bid-btn").addEventListener("click", submitBid);
  }

  document.getElementById("leave-player-btn").addEventListener("click", leaveRoom);
}

function renderPlayerAction(myBidValue, myBet, myResult) {
  if (state.game.status === "lobby") {
    return `<div class="status-banner">The host hasn’t started the game yet.</div>`;
  }

  if (state.game.status === "bidding") {
    return `
      <div class="status-banner">Your bet stays private until every player submits.</div>
      <label class="stack">
        <span class="mini muted">Your bid</span>
        <input class="number-input" id="my-bid-input" inputmode="numeric" min="0" max="13" placeholder="0" value="${escapeHtml(String(myBidValue))}">
      </label>
      <button class="btn btn-primary" id="submit-bid-btn">Lock my bid</button>
      <p class="footer-note">You’ll see all bets once the host reveals the round.</p>
      ${myBet ? `<div class="pill good">Locked at ${myBet.bid}</div>` : ""}
    `;
  }

  if (state.game.status === "revealed") {
    return `
      <div class="status-banner">All bets are in. Waiting for the host to enter actual tricks won.</div>
      ${renderCurrentRoundReveal()}
    `;
  }

  if (state.game.status === "scoring") {
    return `
      <div class="status-banner">Scoring is in progress.</div>
      ${renderCurrentRoundReveal()}
    `;
  }

  if (state.game.status === "finished") {
    return `
      <div class="status-banner">Game complete.</div>
      ${renderCurrentRoundReveal()}
    `;
  }

  const scoreText = myResult ? `${myResult.score} points` : "Waiting";
  return `
    <div class="status-banner">The room is moving to the next round.</div>
    <div class="pill good">${escapeHtml(scoreText)}</div>
    ${renderCurrentRoundReveal()}
  `;
}

function renderCurrentRoundReveal() {
  const bets = getCurrentRoundBets();
  if (!bets.length) {
    return `<div class="empty">Bets will appear here after reveal.</div>`;
  }

  return `
    <div class="history-list">
      ${sortedPlayers().map((player) => {
        const bet = bets.find((entry) => entry.player_id === player.id);
        const result = getResultsForRound(state.game.current_round_index).find((entry) => entry.player_id === player.id);
        return `
          <div class="history-row">
            <strong>${escapeHtml(player.display_name)}</strong>
            <span class="mini muted">Bid ${bet?.bid ?? "-"} · Won ${result?.won ?? "-"}</span>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

function renderHistory(players) {
  if (!state.results.length) {
    return `<div class="empty">No rounds scored yet.</div>`;
  }

  const rounds = [];
  for (let roundIndex = 0; roundIndex < state.game.total_rounds; roundIndex += 1) {
    const roundResults = getResultsForRound(roundIndex);
    if (!roundResults.length) {
      continue;
    }
    rounds.push(`
      <div class="card">
        <div class="row between">
          <strong>${escapeHtml(ROUND_NAMES[roundIndex])}</strong>
          <span class="mini muted">Round ${roundIndex + 1}</span>
        </div>
        <div class="history-list">
          ${players.map((player) => {
            const roundResult = roundResults.find((entry) => entry.player_id === player.id);
            const bet = state.bets.find((entry) => entry.player_id === player.id && entry.round_index === roundIndex);
            return `
              <div class="history-row">
                <strong>${escapeHtml(player.display_name)}</strong>
                <span class="mini muted">${bet?.bid ?? "-"} -> ${roundResult?.won ?? "-"} · ${roundResult?.score ?? 0} pts</span>
              </div>
            `;
          }).join("")}
        </div>
      </div>
    `);
  }

  return rounds.join("");
}

function renderPlayerHistory() {
  const myEntries = state.results
    .filter((result) => result.player_id === state.currentPlayer.id)
    .sort((a, b) => a.round_index - b.round_index);

  if (!myEntries.length) {
    return `<div class="empty">No scored rounds yet.</div>`;
  }

  return `
    <div class="history-list">
      ${myEntries.map((entry) => {
        const bet = state.bets.find((candidate) => candidate.player_id === state.currentPlayer.id && candidate.round_index === entry.round_index);
        return `
          <div class="history-row">
            <strong>${escapeHtml(ROUND_NAMES[entry.round_index])}</strong>
            <span class="mini muted">${bet?.bid ?? "-"} -> ${entry.won} · ${entry.score} pts</span>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

function screenShell(innerHtml) {
  return `<div class="surface">${innerHtml}</div>`;
}

function playerChip(player, total, bet) {
  return `
    <div class="player-chip">
      <div>
        <strong>${escapeHtml(player.display_name)}</strong>
        <div class="mini muted">${bet ? `Submitted bet ${bet.bid}` : "Waiting for bet"}</div>
      </div>
      <span class="pill">${total} pts</span>
    </div>
  `;
}

function scoreRow(name, points) {
  return `
    <div class="score-row">
      <strong>${escapeHtml(name)}</strong>
      <span class="score-points">${points}</span>
    </div>
  `;
}

async function createGame() {
  state.info = "";
  state.myBidInput = "";
  state.hostResultInputs = {};
  const joinCode = generateJoinCode();
  const { data, error } = await state.supabase
    .from("games")
    .insert({
      join_code: joinCode,
      created_by: state.authUserId,
      status: "lobby",
      current_round_index: 0,
      total_rounds: ROUND_NAMES.length,
    })
    .select()
    .single();

  if (error) {
    state.info = error.message;
    render();
    return;
  }

  await hydrateGame(data.id, "host");
}

async function joinGameFromLanding() {
  const joinCode = state.joinCodeInput.trim().toUpperCase();
  const name = state.nameInput.trim();
  if (!joinCode || !name) {
    state.info = "Enter a room code and display name.";
    render();
    return;
  }

  await joinGame(joinCode, name);
}

async function hydrateByJoinCode(joinCode) {
  const { data, error } = await state.supabase
    .from("games")
    .select("*")
    .eq("join_code", joinCode)
    .maybeSingle();

  if (error || !data) {
    state.info = "Room not found yet.";
    render();
    return;
  }

  const role = data.created_by === state.authUserId ? "host" : null;
  if (role === "host") {
    await hydrateGame(data.id, "host");
    return;
  }

  const { data: player } = await state.supabase
    .from("players")
    .select("*")
    .eq("game_id", data.id)
    .eq("auth_user_id", state.authUserId)
    .maybeSingle();

  if (player) {
    await hydrateGame(data.id, "player");
    return;
  }

  state.info = "Enter your display name to join this room.";
  render();
}

async function joinGame(joinCode, displayName) {
  const { data: game, error: gameError } = await state.supabase
    .from("games")
    .select("*")
    .eq("join_code", joinCode)
    .maybeSingle();

  if (gameError || !game) {
    state.info = "That room code does not exist.";
    render();
    return;
  }

  const { data: existingPlayer } = await state.supabase
    .from("players")
    .select("*")
    .eq("game_id", game.id)
    .eq("auth_user_id", state.authUserId)
    .maybeSingle();

  if (!existingPlayer) {
    const { error } = await state.supabase
      .from("players")
      .insert({
        game_id: game.id,
        display_name: displayName,
        auth_user_id: state.authUserId,
      });

    if (error) {
      state.info = error.message;
      render();
      return;
    }
  }

  await hydrateGame(game.id, "player");
}

async function hydrateGame(gameId, preferredRole) {
  await loadGameState(gameId);
  state.role = preferredRole || (state.game.created_by === state.authUserId ? "host" : "player");
  if (state.role === "player") {
    state.currentPlayer = state.players.find((player) => player.auth_user_id === state.authUserId) || null;
  } else {
    state.currentPlayer = null;
  }
  syncUrl();
  subscribeToGame(gameId);
  state.info = "";
  render();
}

async function loadGameState(gameId) {
  const [{ data: game, error: gameError }, { data: players, error: playersError }, { data: bets, error: betsError }, { data: results, error: resultsError }] = await Promise.all([
    state.supabase.from("games").select("*").eq("id", gameId).single(),
    state.supabase.from("players").select("*").eq("game_id", gameId).order("joined_at", { ascending: true }),
    state.supabase.from("bets").select("*").eq("game_id", gameId),
    state.supabase.from("round_results").select("*").eq("game_id", gameId),
  ]);

  if (gameError) {
    throw gameError;
  }
  if (playersError) {
    throw playersError;
  }
  if (betsError) {
    throw betsError;
  }
  if (resultsError) {
    throw resultsError;
  }

  state.game = game;
  state.players = players;
  state.bets = bets;
  state.results = results;
}

function subscribeToGame(gameId) {
  if (state.subscription) {
    state.supabase.removeChannel(state.subscription);
  }

  state.subscription = state.supabase
    .channel(`game:${gameId}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "games", filter: `id=eq.${gameId}` }, refreshCurrentGame)
    .on("postgres_changes", { event: "*", schema: "public", table: "players", filter: `game_id=eq.${gameId}` }, refreshCurrentGame)
    .on("postgres_changes", { event: "*", schema: "public", table: "bets", filter: `game_id=eq.${gameId}` }, refreshCurrentGame)
    .on("postgres_changes", { event: "*", schema: "public", table: "round_results", filter: `game_id=eq.${gameId}` }, refreshCurrentGame)
    .subscribe();
}

async function refreshCurrentGame() {
  if (!state.game) {
    return;
  }
  await loadGameState(state.game.id);
  if (state.role === "player") {
    state.currentPlayer = state.players.find((player) => player.auth_user_id === state.authUserId) || null;
  }
  render();
}

async function startGame() {
  await updateGame({ status: "bidding", current_round_index: 0 });
}

async function revealBets() {
  await updateGame({ status: "revealed" });
}

async function openScoring() {
  await updateGame({ status: "scoring" });
}

async function submitBid() {
  const value = Number(state.myBidInput);
  if (!Number.isInteger(value) || value < 0 || value > 13 || !state.currentPlayer) {
    return;
  }

  const { error } = await state.supabase
    .from("bets")
    .upsert(
      {
        game_id: state.game.id,
        round_index: state.game.current_round_index,
        player_id: state.currentPlayer.id,
        bid: value,
      },
      { onConflict: "game_id,round_index,player_id" },
    );

  if (error) {
    state.info = error.message;
    render();
    return;
  }

  state.myBidInput = String(value);
  await refreshCurrentGame();
}

async function lockRound() {
  const players = sortedPlayers();
  const currentRound = state.game.current_round_index;
  const payload = [];

  for (const player of players) {
    const wonValue = Number(state.hostResultInputs[player.id]);
    const bet = state.bets.find((entry) => entry.player_id === player.id && entry.round_index === currentRound);
    if (!Number.isInteger(wonValue) || wonValue < 0 || wonValue > 13 || !bet) {
      state.info = "Enter a valid result for every player before saving the round.";
      render();
      return;
    }
    payload.push({
      game_id: state.game.id,
      round_index: currentRound,
      player_id: player.id,
      won: wonValue,
      score: calcScore(bet.bid, wonValue),
    });
  }

  const { error } = await state.supabase
    .from("round_results")
    .upsert(payload, { onConflict: "game_id,round_index,player_id" });

  if (error) {
    state.info = error.message;
    render();
    return;
  }

  state.hostResultInputs = {};

  const isLastRound = currentRound + 1 >= state.game.total_rounds;
  await updateGame(
    isLastRound
      ? { status: "finished" }
      : { status: "bidding", current_round_index: currentRound + 1 },
  );
}

async function updateGame(patch) {
  const { error } = await state.supabase
    .from("games")
    .update(patch)
    .eq("id", state.game.id);

  if (error) {
    state.info = error.message;
    render();
    return;
  }

  await refreshCurrentGame();
}

async function copyJoinLink() {
  const url = getJoinUrl(state.game.join_code);
  try {
    await navigator.clipboard.writeText(url);
    state.info = "Join link copied.";
  } catch {
    state.info = url;
  }
  render();
}

function leaveRoom() {
  if (state.subscription) {
    state.supabase.removeChannel(state.subscription);
  }
  state.role = null;
  state.game = null;
  state.players = [];
  state.bets = [];
  state.results = [];
  state.currentPlayer = null;
  state.info = "";
  state.myBidInput = "";
  state.hostResultInputs = {};
  window.history.replaceState({}, "", window.location.pathname);
  render();
}

function sortedPlayers() {
  return state.players.slice().sort((a, b) => a.joined_at.localeCompare(b.joined_at));
}

function getCurrentRoundBets() {
  if (!state.game) {
    return [];
  }
  return state.bets.filter((entry) => entry.round_index === state.game.current_round_index);
}

function getCurrentRoundBetForPlayer(playerId) {
  if (!playerId || !state.game) {
    return null;
  }
  return state.bets.find((entry) => entry.player_id === playerId && entry.round_index === state.game.current_round_index) || null;
}

function getResultsForRound(roundIndex) {
  return state.results.filter((entry) => entry.round_index === roundIndex);
}

function getTotals() {
  return state.players.reduce((accumulator, player) => {
    accumulator[player.id] = state.results
      .filter((entry) => entry.player_id === player.id)
      .reduce((total, entry) => total + entry.score, 0);
    return accumulator;
  }, {});
}

function formatStatus(status) {
  return {
    lobby: "Lobby",
    bidding: "Collecting bets",
    revealed: "Bets revealed",
    scoring: "Entering results",
    finished: "Finished",
  }[status] || status;
}

function calcScore(bid, won) {
  return Number(bid) === Number(won) ? 10 + Number(bid) : 0;
}

function syncUrl() {
  if (!state.game) {
    return;
  }
  const url = new URL(window.location.href);
  url.searchParams.set("join", state.game.join_code);
  window.history.replaceState({}, "", url);
}

function getJoinUrl(joinCode) {
  const url = new URL(window.location.href);
  url.search = "";
  url.searchParams.set("join", joinCode);
  return url.toString();
}

function generateJoinCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 6 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
