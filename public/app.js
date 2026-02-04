const api = (path, options = {}) =>
  fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  }).then(async (res) => {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || "Ошибка запроса");
    }
    return data;
  });

const sessionCard = document.getElementById("session-card");
const registerForm = document.getElementById("register-form");
const registerFeedback = document.getElementById("register-feedback");
const profileSearch = document.getElementById("profile-search");
const profileContent = document.getElementById("profile-content");
const teamForm = document.getElementById("team-form");
const teamFeedback = document.getElementById("team-feedback");
const joinForm = document.getElementById("join-form");
const joinFeedback = document.getElementById("join-feedback");
const requestsForm = document.getElementById("requests-form");
const requestsList = document.getElementById("requests-list");
const matchForm = document.getElementById("match-form");
const matchFeedback = document.getElementById("match-feedback");
const confirmForm = document.getElementById("confirm-form");
const confirmFeedback = document.getElementById("confirm-feedback");
const teamSearch = document.getElementById("team-search");
const teamProfile = document.getElementById("team-profile");

const setSession = (player) => {
  localStorage.setItem("cyberbpm_nickname", player.nickname);
  renderSession(player);
};

const getSessionNickname = () =>
  localStorage.getItem("cyberbpm_nickname");

const renderSession = (player) => {
  if (!player) {
    sessionCard.innerHTML = `
      <div>
        <h3>Нет активного игрока</h3>
        <p>Зарегистрируйтесь или найдите профиль ниже.</p>
      </div>
    `;
    return;
  }
  sessionCard.innerHTML = `
    <img src="${player.avatar_url || "/icon.svg"}" alt="${player.nickname}" />
    <div>
      <h3>${player.nickname}</h3>
      <p class="muted">ELO ${player.elo} • Победы ${player.wins} • Поражения ${player.losses}</p>
    </div>
  `;
};

const renderProfile = (player) => {
  if (!player) {
    profileContent.innerHTML = "";
    return;
  }
  const teams = player.teams
    .map((team) => `${team.name} <span class="tag">${team.tag}</span>`)
    .join(", ");
  const matches = player.matches
    .map(
      (match) =>
        `<div class="list-item">
          <div>
            <strong>#${match.id}</strong> ${match.reporter_team} vs ${match.opponent_team}
            <div class="muted">${match.status} • ${match.result}</div>
          </div>
          <span class="tag">${new Date(match.created_at).toLocaleDateString()}</span>
        </div>`
    )
    .join("");
  profileContent.innerHTML = `
    <div class="profile-card">
      <img src="${player.avatar_url || "/icon.svg"}" alt="${player.nickname}" />
      <div>
        <h3>${player.nickname}</h3>
        <p class="muted">ID игрока • ${player.id}</p>
      </div>
    </div>
    <div class="profile-stats">
      <div><strong>ELO</strong><div>${player.elo}</div></div>
      <div><strong>Победы</strong><div>${player.wins}</div></div>
      <div><strong>Поражения</strong><div>${player.losses}</div></div>
      <div><strong>Winrate</strong><div>${player.winrate}%</div></div>
      <div><strong>Матчей</strong><div>${player.totalMatches}</div></div>
      <div><strong>Команды</strong><div>${teams || "-"}</div></div>
    </div>
    <div class="list">
      ${matches || "<p class=\"muted\">Матчей пока нет.</p>"}
    </div>
  `;
};

const renderTeamProfile = (team) => {
  if (!team) {
    teamProfile.innerHTML = "";
    return;
  }
  const members = team.members
    .map((member) => `${member.nickname} (${member.role})`)
    .join(", ");
  const matches = team.matches
    .map(
      (match) =>
        `<div class="list-item">
          <div>
            <strong>#${match.id}</strong> ${match.reporter_team} vs ${match.opponent_team}
            <div class="muted">${match.status} • ${match.result}</div>
          </div>
          <span class="tag">${new Date(match.created_at).toLocaleDateString()}</span>
        </div>`
    )
    .join("");
  teamProfile.innerHTML = `
    <div class="profile-card">
      <div>
        <h3>${team.name} <span class="tag">${team.tag}</span></h3>
        <p class="muted">Средний ELO ${team.avgElo}</p>
      </div>
      <div>
        <p class="muted">Капитан ID ${team.captain_id}</p>
      </div>
    </div>
    <div class="profile-stats">
      <div><strong>Участники</strong><div>${members || "-"}</div></div>
      <div><strong>Матчей</strong><div>${team.matches.length}</div></div>
    </div>
    <div class="list">
      ${matches || "<p class=\"muted\">Матчей пока нет.</p>"}
    </div>
  `;
};

const renderRequests = (requests) => {
  if (!requests.length) {
    requestsList.innerHTML = "<p class=\"muted\">Заявок нет.</p>";
    return;
  }
  requestsList.innerHTML = requests
    .map(
      (req) => `
        <div class="list-item">
          <div>
            <strong>${req.nickname}</strong>
            <div class="muted">Запрос #${req.id}</div>
          </div>
          <span class="tag">pending</span>
        </div>
      `
    )
    .join("");
};

const refreshRankings = async () => {
  const players = await api("/api/rankings/players");
  const teams = await api("/api/rankings/teams");
  document.getElementById("players-ranking").innerHTML = players
    .map(
      (player, index) => `
        <div class="ranking-item">
          <div>
            <strong>#${index + 1} ${player.nickname}</strong>
            <div class="muted">W ${player.wins} • L ${player.losses}</div>
          </div>
          <span class="tag">${player.elo} ELO</span>
        </div>
      `
    )
    .join("");
  document.getElementById("teams-ranking").innerHTML = teams
    .map(
      (team, index) => `
        <div class="ranking-item">
          <div>
            <strong>#${index + 1} ${team.name}</strong>
            <div class="muted">${team.tag}</div>
          </div>
          <span class="tag">${team.avgElo || 0} ELO</span>
        </div>
      `
    )
    .join("");
};

registerForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  registerFeedback.textContent = "";
  const formData = new FormData(registerForm);
  try {
    const player = await api("/api/register", {
      method: "POST",
      body: JSON.stringify({
        nickname: formData.get("nickname"),
        avatarUrl: formData.get("avatarUrl"),
      }),
    });
    setSession(player);
    registerFeedback.textContent = "Профиль создан."
    registerForm.reset();
    await refreshRankings();
  } catch (error) {
    registerFeedback.textContent = error.message;
  }
});

profileSearch.addEventListener("submit", async (event) => {
  event.preventDefault();
  const nickname = new FormData(profileSearch).get("nickname");
  if (!nickname) return;
  try {
    const player = await api(`/api/player/${encodeURIComponent(nickname)}`);
    renderProfile(player);
  } catch (error) {
    profileContent.innerHTML = `<p class="muted">${error.message}</p>`;
  }
});

teamForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  teamFeedback.textContent = "";
  const nickname = getSessionNickname();
  if (!nickname) {
    teamFeedback.textContent = "Сначала активируйте игрока.";
    return;
  }
  const formData = new FormData(teamForm);
  try {
    const team = await api("/api/teams", {
      method: "POST",
      body: JSON.stringify({
        name: formData.get("name"),
        tag: formData.get("tag"),
        captainNickname: nickname,
      }),
    });
    teamFeedback.textContent = `Команда создана. ID ${team.id}`;
    teamForm.reset();
    await refreshRankings();
  } catch (error) {
    teamFeedback.textContent = error.message;
  }
});

joinForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  joinFeedback.textContent = "";
  const nickname = getSessionNickname();
  if (!nickname) {
    joinFeedback.textContent = "Нужен активный игрок.";
    return;
  }
  const formData = new FormData(joinForm);
  try {
    await api(`/api/teams/${formData.get("teamId")}/join-request`, {
      method: "POST",
      body: JSON.stringify({ nickname }),
    });
    joinFeedback.textContent = "Заявка отправлена.";
  } catch (error) {
    joinFeedback.textContent = error.message;
  }
});

requestsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(requestsForm);
  try {
    const requests = await api(`/api/teams/${formData.get("teamId")}/requests`);
    renderRequests(requests);
  } catch (error) {
    requestsList.innerHTML = `<p class="muted">${error.message}</p>`;
  }
});

matchForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  matchFeedback.textContent = "";
  const nickname = getSessionNickname();
  if (!nickname) {
    matchFeedback.textContent = "Нужен активный игрок.";
    return;
  }
  const formData = new FormData(matchForm);
  try {
    const match = await api("/api/matches/report", {
      method: "POST",
      body: JSON.stringify({
        reporterNickname: nickname,
        teamId: Number(formData.get("teamId")),
        opponentTeamId: Number(formData.get("opponentTeamId")),
        result: formData.get("result"),
      }),
    });
    matchFeedback.textContent = `Отчёт отправлен. Матч #${match.id}`;
    matchForm.reset();
  } catch (error) {
    matchFeedback.textContent = error.message;
  }
});

confirmForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  confirmFeedback.textContent = "";
  const nickname = getSessionNickname();
  if (!nickname) {
    confirmFeedback.textContent = "Нужен активный игрок.";
    return;
  }
  const formData = new FormData(confirmForm);
  try {
    await api(`/api/matches/${formData.get("matchId")}/confirm`, {
      method: "POST",
      body: JSON.stringify({
        captainNickname: nickname,
        accept: formData.get("accept") === "true",
      }),
    });
    confirmFeedback.textContent = "Матч обработан.";
    confirmForm.reset();
    await refreshRankings();
  } catch (error) {
    confirmFeedback.textContent = error.message;
  }
});

teamSearch.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(teamSearch);
  try {
    const team = await api(`/api/teams/${formData.get("teamId")}`);
    renderTeamProfile(team);
  } catch (error) {
    teamProfile.innerHTML = `<p class="muted">${error.message}</p>`;
  }
});

const loadSession = async () => {
  const nickname = getSessionNickname();
  if (!nickname) {
    renderSession(null);
    return;
  }
  try {
    const player = await api(`/api/player/${encodeURIComponent(nickname)}`);
    renderSession(player);
  } catch {
    renderSession(null);
  }
};

loadSession();
refreshRankings();
