import express from "express";
import db from "./db.js";

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static("public"));

const ELO_START = 1000;
const K_FACTOR = 32;
const DAILY_MATCH_LIMIT = 5;
const DUPLICATE_WINDOW_HOURS = 24;

const getPlayerByNickname = (nickname) =>
  db.prepare("SELECT * FROM players WHERE nickname = ?").get(nickname);

const getTeamById = (teamId) =>
  db.prepare("SELECT * FROM teams WHERE id = ?").get(teamId);

const getTeamMembers = (teamId) =>
  db
    .prepare(
      "SELECT players.* , team_members.role FROM team_members JOIN players ON team_members.player_id = players.id WHERE team_members.team_id = ? AND team_members.active = 1"
    )
    .all(teamId);

const getTeamAvgElo = (teamId) => {
  const row = db
    .prepare(
      "SELECT AVG(players.elo) as avgElo FROM team_members JOIN players ON team_members.player_id = players.id WHERE team_members.team_id = ? AND team_members.active = 1"
    )
    .get(teamId);
  return row?.avgElo ? Math.round(row.avgElo) : ELO_START;
};

const computeElo = (teamElo, oppElo, result) => {
  const expected = 1 / (1 + Math.pow(10, (oppElo - teamElo) / 400));
  return Math.round(teamElo + K_FACTOR * (result - expected));
};

const withinDuplicateWindow = (teamId, opponentId) => {
  const row = db
    .prepare(
      `SELECT COUNT(*) as count FROM matches
       WHERE ((reporter_team_id = ? AND opponent_team_id = ?) OR (reporter_team_id = ? AND opponent_team_id = ?))
       AND datetime(created_at) >= datetime('now', ?)`
    )
    .get(teamId, opponentId, opponentId, teamId, `-${DUPLICATE_WINDOW_HOURS} hours`);
  return row.count > 0;
};

const exceedsDailyLimit = (teamId) => {
  const row = db
    .prepare(
      `SELECT COUNT(*) as count FROM matches
       WHERE (reporter_team_id = ? OR opponent_team_id = ?)
       AND datetime(created_at) >= datetime('now', '-24 hours')`
    )
    .get(teamId, teamId);
  return row.count >= DAILY_MATCH_LIMIT;
};

app.post("/api/register", (req, res) => {
  const { nickname, avatarUrl } = req.body;
  if (!nickname || nickname.trim().length < 3) {
    return res.status(400).json({ error: "Никнейм должен быть минимум 3 символа" });
  }
  const exists = getPlayerByNickname(nickname.trim());
  if (exists) {
    return res.status(409).json({ error: "Никнейм уже занят" });
  }
  const stmt = db.prepare(
    "INSERT INTO players (nickname, avatar_url, elo) VALUES (?, ?, ?)"
  );
  const info = stmt.run(nickname.trim(), avatarUrl || null, ELO_START);
  const player = db
    .prepare("SELECT * FROM players WHERE id = ?")
    .get(info.lastInsertRowid);
  return res.json(player);
});

app.get("/api/player/:nickname", (req, res) => {
  const player = getPlayerByNickname(req.params.nickname);
  if (!player) {
    return res.status(404).json({ error: "Игрок не найден" });
  }
  const totalMatches = player.wins + player.losses;
  const winrate = totalMatches ? Math.round((player.wins / totalMatches) * 100) : 0;
  const teams = db
    .prepare(
      "SELECT teams.id, teams.name, teams.tag, team_members.role FROM team_members JOIN teams ON team_members.team_id = teams.id WHERE team_members.player_id = ? AND team_members.active = 1"
    )
    .all(player.id);
  const matches = db
    .prepare(
      `SELECT matches.id, matches.result, matches.status, matches.created_at, matches.confirmed_at,
        t1.name as reporter_team, t2.name as opponent_team
       FROM matches
       JOIN teams t1 ON matches.reporter_team_id = t1.id
       JOIN teams t2 ON matches.opponent_team_id = t2.id
       WHERE matches.reporter_id = ?
       ORDER BY datetime(matches.created_at) DESC
       LIMIT 20`
    )
    .all(player.id);
  return res.json({
    ...player,
    totalMatches,
    winrate,
    teams,
    matches,
  });
});

app.post("/api/teams", (req, res) => {
  const { name, tag, captainNickname } = req.body;
  if (!name || !tag || !captainNickname) {
    return res.status(400).json({ error: "Заполните название, тег и капитана" });
  }
  const captain = getPlayerByNickname(captainNickname);
  if (!captain) {
    return res.status(404).json({ error: "Капитан не найден" });
  }
  const existingMember = db
    .prepare(
      "SELECT * FROM team_members WHERE player_id = ? AND active = 1"
    )
    .get(captain.id);
  if (existingMember) {
    return res.status(400).json({ error: "Капитан уже в команде" });
  }
  try {
    const info = db
      .prepare("INSERT INTO teams (name, tag, captain_id) VALUES (?, ?, ?)")
      .run(name.trim(), tag.trim(), captain.id);
    db
      .prepare(
        "INSERT INTO team_members (team_id, player_id, role) VALUES (?, ?, 'captain')"
      )
      .run(info.lastInsertRowid, captain.id);
    const team = getTeamById(info.lastInsertRowid);
    return res.json(team);
  } catch (error) {
    return res.status(409).json({ error: "Команда с таким именем или тегом уже существует" });
  }
});

app.get("/api/teams/:id", (req, res) => {
  const team = getTeamById(req.params.id);
  if (!team) {
    return res.status(404).json({ error: "Команда не найдена" });
  }
  const members = getTeamMembers(team.id);
  const avgElo = getTeamAvgElo(team.id);
  const matches = db
    .prepare(
      `SELECT matches.id, matches.status, matches.result, matches.created_at, matches.confirmed_at,
        t1.name as reporter_team, t2.name as opponent_team
       FROM matches
       JOIN teams t1 ON matches.reporter_team_id = t1.id
       JOIN teams t2 ON matches.opponent_team_id = t2.id
       WHERE matches.reporter_team_id = ? OR matches.opponent_team_id = ?
       ORDER BY datetime(matches.created_at) DESC
       LIMIT 20`
    )
    .all(team.id, team.id);
  return res.json({
    ...team,
    avgElo,
    members,
    matches,
  });
});

app.post("/api/teams/:id/join-request", (req, res) => {
  const { nickname } = req.body;
  const team = getTeamById(req.params.id);
  if (!team) {
    return res.status(404).json({ error: "Команда не найдена" });
  }
  const player = getPlayerByNickname(nickname);
  if (!player) {
    return res.status(404).json({ error: "Игрок не найден" });
  }
  const existingMember = db
    .prepare(
      "SELECT * FROM team_members WHERE team_id = ? AND player_id = ? AND active = 1"
    )
    .get(team.id, player.id);
  if (existingMember) {
    return res.status(400).json({ error: "Игрок уже в команде" });
  }
  try {
    const info = db
      .prepare(
        "INSERT INTO team_join_requests (team_id, player_id) VALUES (?, ?)"
      )
      .run(team.id, player.id);
    return res.json({ id: info.lastInsertRowid, status: "pending" });
  } catch (error) {
    return res
      .status(409)
      .json({ error: "Заявка уже отправлена" });
  }
});

app.get("/api/teams/:id/requests", (req, res) => {
  const team = getTeamById(req.params.id);
  if (!team) {
    return res.status(404).json({ error: "Команда не найдена" });
  }
  const requests = db
    .prepare(
      `SELECT team_join_requests.id, team_join_requests.status, players.nickname
       FROM team_join_requests
       JOIN players ON team_join_requests.player_id = players.id
       WHERE team_join_requests.team_id = ? AND team_join_requests.status = 'pending'`
    )
    .all(team.id);
  return res.json(requests);
});

app.post("/api/teams/:id/approve", (req, res) => {
  const { captainNickname, requestId } = req.body;
  const team = getTeamById(req.params.id);
  if (!team) {
    return res.status(404).json({ error: "Команда не найдена" });
  }
  const captain = getPlayerByNickname(captainNickname);
  if (!captain || captain.id !== team.captain_id) {
    return res.status(403).json({ error: "Только капитан подтверждает заявки" });
  }
  const request = db
    .prepare("SELECT * FROM team_join_requests WHERE id = ? AND team_id = ?")
    .get(requestId, team.id);
  if (!request || request.status !== "pending") {
    return res.status(400).json({ error: "Заявка недоступна" });
  }
  db
    .prepare(
      "INSERT OR IGNORE INTO team_members (team_id, player_id, role) VALUES (?, ?, 'player')"
    )
    .run(team.id, request.player_id);
  db
    .prepare(
      "UPDATE team_join_requests SET status = 'approved' WHERE id = ?"
    )
    .run(request.id);
  return res.json({ status: "approved" });
});

app.post("/api/matches/report", (req, res) => {
  const { reporterNickname, teamId, opponentTeamId, result } = req.body;
  if (!reporterNickname || !teamId || !opponentTeamId || !result) {
    return res.status(400).json({ error: "Недостаточно данных" });
  }
  if (teamId === opponentTeamId) {
    return res.status(400).json({ error: "Нельзя играть против себя" });
  }
  const reporter = getPlayerByNickname(reporterNickname);
  const team = getTeamById(teamId);
  const opponent = getTeamById(opponentTeamId);
  if (!reporter || !team || !opponent) {
    return res.status(404).json({ error: "Команда или репортёр не найдены" });
  }
  if (team.captain_id !== reporter.id) {
    return res.status(403).json({ error: "Только капитан отправляет отчёт" });
  }
  if (withinDuplicateWindow(teamId, opponentTeamId)) {
    return res.status(429).json({ error: "Матч между командами уже был недавно" });
  }
  if (exceedsDailyLimit(teamId) || exceedsDailyLimit(opponentTeamId)) {
    return res.status(429).json({ error: "Достигнут лимит матчей за сутки" });
  }
  const info = db
    .prepare(
      "INSERT INTO matches (reporter_team_id, opponent_team_id, reporter_id, result) VALUES (?, ?, ?, ?)"
    )
    .run(teamId, opponentTeamId, reporter.id, result);
  return res.json({ id: info.lastInsertRowid, status: "pending" });
});

app.post("/api/matches/:id/confirm", (req, res) => {
  const { captainNickname, accept } = req.body;
  const match = db
    .prepare("SELECT * FROM matches WHERE id = ?")
    .get(req.params.id);
  if (!match) {
    return res.status(404).json({ error: "Матч не найден" });
  }
  if (match.status !== "pending") {
    return res.status(400).json({ error: "Матч уже обработан" });
  }
  const opponentTeam = getTeamById(match.opponent_team_id);
  const captain = getPlayerByNickname(captainNickname);
  if (!captain || opponentTeam.captain_id !== captain.id) {
    return res.status(403).json({ error: "Только капитан соперника подтверждает" });
  }
  if (!accept) {
    db
      .prepare("UPDATE matches SET status = 'rejected' WHERE id = ?")
      .run(match.id);
    return res.json({ status: "rejected" });
  }

  const reporterTeam = getTeamById(match.reporter_team_id);
  const reporterAvg = getTeamAvgElo(reporterTeam.id);
  const opponentAvg = getTeamAvgElo(opponentTeam.id);
  const reporterWon = match.result === "win";
  const reporterNew = computeElo(reporterAvg, opponentAvg, reporterWon ? 1 : 0);
  const opponentNew = computeElo(opponentAvg, reporterAvg, reporterWon ? 0 : 1);
  const reporterDelta = reporterNew - reporterAvg;
  const opponentDelta = opponentNew - opponentAvg;

  const reporterMembers = getTeamMembers(reporterTeam.id);
  const opponentMembers = getTeamMembers(opponentTeam.id);

  const updatePlayer = db.prepare(
    "UPDATE players SET elo = elo + ?, wins = wins + ?, losses = losses + ? WHERE id = ?"
  );

  reporterMembers.forEach((member) => {
    updatePlayer.run(
      reporterDelta,
      reporterWon ? 1 : 0,
      reporterWon ? 0 : 1,
      member.id
    );
  });
  opponentMembers.forEach((member) => {
    updatePlayer.run(
      opponentDelta,
      reporterWon ? 0 : 1,
      reporterWon ? 1 : 0,
      member.id
    );
  });

  db
    .prepare(
      "UPDATE matches SET status = 'confirmed', confirmed_at = datetime('now'), winner_team_id = ? WHERE id = ?"
    )
    .run(reporterWon ? reporterTeam.id : opponentTeam.id, match.id);

  return res.json({ status: "confirmed" });
});

app.get("/api/rankings/players", (req, res) => {
  const players = db
    .prepare(
      "SELECT nickname, avatar_url, elo, wins, losses FROM players ORDER BY elo DESC LIMIT 10"
    )
    .all();
  return res.json(players);
});

app.get("/api/rankings/teams", (req, res) => {
  const teams = db
    .prepare(
      `SELECT teams.id, teams.name, teams.tag,
        (SELECT ROUND(AVG(players.elo))
         FROM team_members
         JOIN players ON team_members.player_id = players.id
         WHERE team_members.team_id = teams.id AND team_members.active = 1) as avgElo
       FROM teams
       ORDER BY avgElo DESC
       LIMIT 10`
    )
    .all();
  return res.json(teams);
});

app.listen(PORT, () => {
  console.log(`CyberBPMArena server running on http://localhost:${PORT}`);
});
