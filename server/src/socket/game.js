/**
 * Server-authoritative Truth & Dare game engine.
 *
 * Flow (the user's proven design):
 *   host starts -> game waits for the host to press Spin -> bottle spin
 *   (server picks the player) -> selected player
 *   chooses Truth or Dare -> the player the bottle's BACK points at (the
 *   seat opposite the answerer, picked geometrically at spin time — see
 *   dealerSeatIndex) deals the card: either a Custom
 *   card (typed in, first submission wins) or a Random card — random cards
 *   are drawn as a PRIVATE preview that only the requesting dealer can see;
 *   they may redraw until they like one, then SEND it (first send wins and
 *   everyone else's preview expires). When sending, the dealer also picks
 *   the answer medium (text / photo / video / voice / any) the answerer
 *   must respond with -> selected player sees a loading card meanwhile ->
 *   the answerer submits in that medium -> the submission goes to a
 *   VOTE: every other seated active player votes 👍/👎 on it (see
 *   beginVote). A majority YES (or a tie) hands the final call to the
 *   dealer (host as fallback), whose Accept closes the turn and whose
 *   Reject (বাতিল) sends the same card back to be answered again; a
 *   majority NO rejects it automatically, with no dealer step.
 *   POINTS (currently OFF — see POINTS_ENABLED above): with points on,
 *   Accept scores via services/scoring.js, Skip = -2 first / -5 later
 *   (configurable limit), first to winScore wins. With points off an
 *   Accept simply closes the turn, skips cost nothing, and the game
 *   runs until the host ends it, closes the room, or returns to lobby.
 *
 * Every transition is validated here on the server; clients only send
 * intents. Scores/turns are never trusted from the client.
 *
 * IMPLEMENTATION LAYOUT (split 2026-12-08): this file is a FACADE —
 * the engine lives in sibling modules and is re-exported here under
 * the exact names consumers (socket/index.js, routes) have always
 * used:
 *   gameCore.js    constants, medium rules, room helpers, reviewer rule
 *   gameDealer.js  bottle geometry + dealer selection/handover
 *   gameCards.js   card draws, private previews, dealing
 *   gameReports.js card/player safety reports
 *   gameFlow.js    lifecycle, turn state machine, voting, submissions
 */
const core = require("./gameCore");
const dealer = require("./gameDealer");
const cards = require("./gameCards");
const reports = require("./gameReports");
const flow = require("./gameFlow");

module.exports = {
  ALL_CATEGORIES: core.ALL_CATEGORIES,
  MODE_CATEGORIES: core.MODE_CATEGORIES,
  emitRoom: core.emitRoom,
  activePlayers: core.activePlayers,
  rotationPlayers: core.rotationPlayers,
  startGame: flow.startGame,
  doSpin: flow.doSpin,
  requestSpin: flow.requestSpin,
  chooseType: flow.chooseType,
  previewRandom: cards.previewRandom,
  sendCard: cards.sendCard,
  dealCustom: cards.dealCustom,
  submitAnswer: flow.submitAnswer,
  submitProof: flow.submitProof,
  reviewSubmission: flow.reviewSubmission,
  reviewerId: core.reviewerId,
  castVote: flow.castVote,
  checkVoteComplete: flow.checkVoteComplete,
  skipTurn: flow.skipTurn,
  endGame: flow.endGame,
  endGameByHost: flow.endGameByHost,
  reportCard: reports.reportCard,
  reportPlayer: reports.reportPlayer,
  REPORT_REASONS: reports.REPORT_REASONS,
  backToLobby: flow.backToLobby,
  setPaused: flow.setPaused,
  onCurrentPlayerGone: flow.onCurrentPlayerGone,
  onDealerGone: dealer.onDealerGone,
  seatAngleDeg: dealer.seatAngleDeg,
  dealerSeatIndex: dealer.dealerSeatIndex,
  dealerCandidates: dealer.dealerCandidates,
  selectDealerId: dealer.selectDealerId,
  fail: core.fail,
};
