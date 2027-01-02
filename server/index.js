import express from 'express'
import { createServer } from 'node:http'
import { Server } from 'socket.io'
import { BLACK, Chess, WHITE } from 'chess.js'
import GameStore from './GameStore.js'
import UciEngine from './UciEngine.js'

const app = express()
app.use(express.static('www'))

const server = createServer(app)
const io = new Server(server)
const store = new GameStore()
const engine = new UciEngine()
const botThinking = new Set()
const analyzingGames = new Set()

/**
 * @type {Map<string, {
 *  status: 'preparing' | 'playing' | 'white resigns' | 'black resigns'
 *      | 'draw by agreement' | 'draw by stalemate'
 *      | 'draw by threefold repetition' | 'draw by insufficient material'
 *      | 'draw by 50 moves' | 'white wins' | 'black wins',
 *  chess?: Chess,
 *  drawOfferBy?: import('chess.js').Color,
 *  undoRequestBy?: import('chess.js').Color,
 *  clock?: {elapsed: {[WHITE]: number, [BLACK]: number}, stamps: {[WHITE]: number | null, [BLACK]: number | null}},
 *  undos?: {[WHITE]: number, [BLACK]: number},
 *  botColor?: import('chess.js').Color,
 *  botSkillLevel?: number
 * }>}
 */
const games = new Map()

// Restore saved games before accepting connections. Player sockets are always
// transient; game state and move history survive container restarts.
for (const { gameId, game } of store.loadAll()) {
    games.set(gameId, game)
    console.info('restored game', gameId, game.status)
}


function engineScore(evaluation) {
    if (evaluation.type === 'mate') {\n        const sign = evaluation.value === 0 ? -1 : Math.sign(evaluation.value)\n        return sign * (10000 - Math.abs(evaluation.value))\n    }
    return evaluation.value
}

function uciToMove(uci) {
    const match = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(uci || '')
    return match ? { from: match[1], to: match[2], promotion: match[3] } : null
}

async function analyzeGame(gameId, socket) {
    const current = games.get(gameId)
    if (!current?.chess || current.status === 'playing' || analyzingGames.has(gameId)) return
    const pgn = current.chess.pgn()
    const replay = new Chess()
    try { replay.loadPgn(pgn) } catch { socket.emit('analysis-error', 'This game history could not be analyzed.'); return }
    const moves = replay.history({ verbose: true })
    if (!moves.length || moves.length > 160) {
        socket.emit('analysis-error', 'Analysis supports completed games with 1–160 half-moves.')
        return
    }

    analyzingGames.add(gameId)
    const board = new Chess()
    const results = []
    socket.emit('analysis-start', { total: moves.length })
    try {
        for (let index = 0; index < moves.length; index++) {
            const move = moves[index]
            const beforeFen = board.fen()
            const before = await engine.analyzePosition(beforeFen, { movetimeMs: 100, depth: 10 })
            const best = uciToMove(before.bestMove)
            const bestSan = best ? new Chess(beforeFen).move(best)?.san : null
            board.move({ from: move.from, to: move.to, promotion: move.promotion })
            const after = await engine.analyzePosition(board.fen(), { movetimeMs: 100, depth: 10 })
            const loss = Math.max(0, engineScore(before) + engineScore(after))
            const category = loss >= 250 ? 'blunder' : loss >= 100 ? 'mistake' : loss >= 45 ? 'inaccuracy' : loss >= 15 ? 'good' : 'excellent'
            results.push({
                ply: index + 1,
                moveNumber: Math.ceil((index + 1) / 2),
                color: move.color,
                san: move.san,
                fen: board.fen(),
                beforeFen,
                bestMove: bestSan,
                evaluation: Math.round(-engineScore(after)),
                loss: Math.round(loss),
                category,
            })
            if ((index + 1) % 4 === 0 || index === moves.length - 1) {
                socket.emit('analysis-progress', { completed: index + 1, total: moves.length })
            }
        }
        socket.emit('analysis-result', { moves: results, total: moves.length })
    } catch (error) {
        console.error('Game analysis failed', gameId, error)
        socket.emit('analysis-error', 'Stockfish could not complete the analysis. Please try again.')
    } finally {
        analyzingGames.delete(gameId)
    }
}

function room(gameId) {
    return 'room:' + gameId
}

function epoch() {
    return Math.floor(Date.now() / 1000)
}

function persistGame(gameId) {
    store.save(gameId, games.get(gameId))
}

function updateGame(gameId, updater) {
    games.set(gameId, { ...games.get(gameId), ...updater })
    persistGame(gameId)
}

function sendContinueGame(socket, game, color) {
    socket.data.color = color
    socket.emit('continue-game', {
        fen: game.chess.fen(),
        pgn: game.chess.pgn(),
        yourColor: color,
        status: game.status,
        opponentIsBot: Boolean(game.botColor),
    })
    socket.emit('clock-sync', game.clock?.elapsed ?? { [WHITE]: 0, [BLACK]: 0 })
    socket.emit('undo-count', game.undos ?? { [WHITE]: 0, [BLACK]: 0 })

    if (game.drawOfferBy && game.drawOfferBy !== color) socket.emit('draw-offer')
    if (game.undoRequestBy && game.undoRequestBy !== color) socket.emit('undo-request')
}

function oppositeColor(color) {
    return color === WHITE ? BLACK : WHITE
}

function recordMove(gameId, color, moveData) {
    const game = games.get(gameId)
    if (game?.status !== 'playing' || !game.chess || game.chess.turn() !== color) return false

    let move
    try {
        move = game.chess.move(moveData)
    } catch (_error) {
        return false
    }
    if (!move) return false

    game.drawOfferBy = undefined
    game.undoRequestBy = undefined
    const now = epoch()
    const otherColor = oppositeColor(color)
    if (game.clock) {
        game.clock.elapsed[color] += now - (game.clock.stamps[otherColor] || now)
        game.clock.stamps[color] = now
    }

    io.to(room(gameId)).emit('clock-sync', game.clock?.elapsed ?? {})
    io.to(room(gameId)).emit('move', move)

    if (game.chess.isGameOver()) {
        let result
        if (game.chess.isInsufficientMaterial()) result = 'draw by insufficient material'
        else if (game.chess.isStalemate()) result = 'draw by stalemate'
        else if (game.chess.isThreefoldRepetition()) result = 'draw by threefold repetition'
        else if (game.chess.isCheckmate()) result = (game.chess.turn() === WHITE ? 'black' : 'white') + ' wins'
        else if (game.chess.isDrawByFiftyMoves()) result = 'draw by 50 moves'
        if (result) {
            game.status = result
            io.to(room(gameId)).emit('status-update', result)
        }
    }

    persistGame(gameId)
    return true
}

async function maybeRunBotMove(gameId) {
    const game = games.get(gameId)
    if (game?.status !== 'playing' || !game.botColor || game.chess?.turn() !== game.botColor || botThinking.has(gameId)) return

    const sockets = await io.in(room(gameId)).fetchSockets()
    if (!sockets.some(socket => socket.data.color === oppositeColor(game.botColor))) return

    botThinking.add(gameId)
    const position = game.chess.fen()
    try {
        const uci = await engine.findBestMove(position, {
            movetimeMs: 900,
            skillLevel: game.botSkillLevel ?? 8,
        })
        const current = games.get(gameId)
        const connectedPlayers = await io.in(room(gameId)).fetchSockets()
        if (current === game && connectedPlayers.length > 0 && current.status === 'playing' && current.botColor && current.chess.fen() === position && current.chess.turn() === current.botColor) {
            const [, from, to, promotion] = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(uci) ?? []
            if (from && to) recordMove(gameId, current.botColor, { from, to, promotion })
        }
    } catch (error) {
        console.error('Stockfish search failed for game', gameId, error)
        io.to(room(gameId)).emit('bot-error')
    } finally {
        botThinking.delete(gameId)
        const latest = games.get(gameId)
        if (latest && latest !== game) maybeRunBotMove(gameId)
    }
}

async function tryStartGame(gameId) {
    const sockets = await io.in(room(gameId)).fetchSockets()
    if (sockets.length === 2) {
        const readySocket = sockets.find(socket => socket.data.color)
        if (readySocket) {
            console.info('start game', gameId)

            const otherSocket = sockets.find(socket => socket !== readySocket)
            otherSocket.data.color = readySocket.data.color === WHITE ? BLACK : WHITE

            updateGame(gameId, {
                status: 'playing',
                chess: new Chess(),
                drawOfferBy: undefined,
                undoRequestBy: undefined,
                clock: { elapsed: { [WHITE]: 0, [BLACK]: 0 }, stamps: { [WHITE]: null, [BLACK]: null } },
                undos: { [WHITE]: 0, [BLACK]: 0 },
            })

            sockets.forEach(socket => {
                socket.emit('start-game', { yourColor: socket.data.color })
            })
        }
    }
}

io.on('connection', async socket => {
    const gameId = socket.handshake.query.gameId
    if (typeof gameId !== 'string' || !/^[a-z0-9-]{36}$/.test(gameId)) {
        socket.disconnect()
        return
    }

    if (!games.has(gameId)) {
        games.set(gameId, { status: 'preparing' })
        persistGame(gameId)
    }

    const emitStatus = status => io.to(room(gameId)).emit('status-update', status)

    async function emitOpponent(...args) {
        const sockets = await io.in(room(gameId)).fetchSockets()
        const theirSocket = sockets.find(sock => sock !== socket)
        if (theirSocket) theirSocket.emit(...args)
    }

    const roomSockets = await io.in(room(gameId)).fetchSockets()
    const maxPlayers = games.get(gameId).botColor ? 1 : 2
    if (roomSockets.length >= maxPlayers) {
        socket.disconnect()
        return
    }

    socket.join(room(gameId))

    const gameAtJoin = games.get(gameId)
    if (gameAtJoin.status === 'preparing') {
        tryStartGame(gameId)
    } else {
        // If both players were offline during a restart, the first returning
        // player takes the side to move and the next one takes the opposite
        // side. With one player already connected, the returning player takes
        // the opposite seat.
        const color = gameAtJoin.botColor
            ? oppositeColor(gameAtJoin.botColor)
            : roomSockets.length === 0
                ? gameAtJoin.chess.turn()
                : roomSockets[0].data.color === WHITE ? BLACK : WHITE
        sendContinueGame(socket, gameAtJoin, color)
        maybeRunBotMove(gameId)
    }

    socket.on('prepare-game', async ({ myColor } = {}) => {
        const current = games.get(gameId)
        if (!current || current.status === 'playing') return

        if (current.status !== 'preparing') {
            for (const sock of await io.in(room(gameId)).fetchSockets()) {
                sock.data = {}
            }
            games.set(gameId, { status: 'preparing' })
            persistGame(gameId)
        }

        if ([BLACK, WHITE].includes(myColor)) {
            socket.data.color = myColor
            await tryStartGame(gameId)
        }
    })

    socket.on('move', ({ from, to, promotion } = {}) => {
        const current = games.get(gameId)
        // The server is authoritative: a client can only move its own side.
        if (current?.status !== 'playing' || !socket.data.color || current.botColor === socket.data.color) return
        if (recordMove(gameId, socket.data.color, { from, to, promotion })) maybeRunBotMove(gameId)
    })

    socket.on('prepare-bot-game', async ({ myColor, skillLevel = 8 } = {}) => {
        const current = games.get(gameId)
        if (!current || ![WHITE, BLACK].includes(myColor) || current.status === 'playing') return
        const connectedPlayers = await io.in(room(gameId)).fetchSockets()
        for (const sock of connectedPlayers) {
            if (sock.id === socket.id) sock.data = {}
            else sock.disconnect(true)
        }

        const botColor = oppositeColor(myColor)
        const level = Number.isInteger(skillLevel) ? Math.max(0, Math.min(20, skillLevel)) : 8
        const nextGame = {
            status: 'playing',
            chess: new Chess(),
            clock: { elapsed: { [WHITE]: 0, [BLACK]: 0 }, stamps: { [WHITE]: null, [BLACK]: null } },
            undos: { [WHITE]: 0, [BLACK]: 0 },
            botColor,
            botSkillLevel: level,
        }
        games.set(gameId, nextGame)
        socket.data.color = myColor
        persistGame(gameId)
        socket.emit('start-game', { yourColor: myColor, opponentIsBot: true })
        maybeRunBotMove(gameId)
    })

    socket.on('import-game', async ({ data, format, myColor, againstBot = false, skillLevel = 8 } = {}) => {
        const current = games.get(gameId)
        if (!current || current.status === 'playing' || ![WHITE, BLACK].includes(myColor)) return

        if (typeof data !== 'string' || !data.trim() || data.length > 200000 || !['PGN', 'FEN'].includes(format)) {
            socket.emit('import-error', 'Invalid or empty PGN/FEN data.')
            return
        }

        const chess = new Chess()
        try {
            if (format === 'PGN') chess.loadPgn(data)
            else chess.load(data)
        } catch (_error) {
            socket.emit('import-error', 'This PGN or FEN could not be read. Please check the notation.')
            return
        }

        if (chess.isGameOver()) {
            socket.emit('import-error', 'This game has already ended. Import a position before the final move to continue playing.')
            return
        }

        const botColor = againstBot ? oppositeColor(myColor) : undefined
        const level = Number.isInteger(skillLevel) ? Math.max(0, Math.min(20, skillLevel)) : 8
        const importedGame = {
            status: 'playing',
            chess,
            clock: { elapsed: { [WHITE]: 0, [BLACK]: 0 }, stamps: { [WHITE]: null, [BLACK]: null } },
            undos: { [WHITE]: 0, [BLACK]: 0 },
            botColor,
            botSkillLevel: againstBot ? level : undefined,
        }

        games.set(gameId, importedGame)
        socket.data.color = myColor
        persistGame(gameId)
        socket.emit('continue-game', {
            fen: chess.fen(),
            pgn: chess.pgn(),
            yourColor: myColor,
            status: 'playing',
            opponentIsBot: Boolean(botColor),
        })
        socket.emit('clock-sync', importedGame.clock.elapsed)
        socket.emit('undo-count', importedGame.undos)

        if (botColor) {
            maybeRunBotMove(gameId)
        } else {
            const connectedPlayers = await io.in(room(gameId)).fetchSockets()
            for (const otherSocket of connectedPlayers) {
                if (otherSocket.id !== socket.id) sendContinueGame(otherSocket, importedGame, oppositeColor(myColor))
            }
        }
    })

    socket.on('analyze-game', () => {
        analyzeGame(gameId, socket)
    })

    socket.on('resign', () => {
        const current = games.get(gameId)
        if (current?.status === 'playing' && socket.data.color) {
            const result = (socket.data.color === WHITE ? 'white' : 'black') + ' resigns'
            updateGame(gameId, { status: result })
            emitStatus(result)
        }
    })

    socket.on('offer-draw', async () => {
        const current = games.get(gameId)
        if (current?.status === 'playing' && socket.data.color && !current.botColor) {
            updateGame(gameId, { drawOfferBy: socket.data.color })
            emitOpponent('draw-offer')
        }
    })

    socket.on('accept-draw', () => {
        const current = games.get(gameId)
        if (current?.status !== 'playing' || !socket.data.color) return
        const drawOfferBy = current.drawOfferBy
        if (drawOfferBy && drawOfferBy !== socket.data.color) {
            updateGame(gameId, { status: 'draw by agreement', drawOfferBy: undefined })
            emitStatus('draw by agreement')
        }
    })

    socket.on('reject-draw', () => {
        if (games.get(gameId)?.status === 'playing') {
            updateGame(gameId, { drawOfferBy: undefined })
            emitOpponent('draw-rejection')
        }
    })

    socket.on('request-undo', async () => {
        const current = games.get(gameId)
        if (current?.status === 'playing' && socket.data.color && !current.botColor) {
            updateGame(gameId, { undoRequestBy: socket.data.color })
            emitOpponent('undo-request')
        }
    })

    socket.on('accept-undo', () => {
        const current = games.get(gameId)
        if (current?.status !== 'playing' || !socket.data.color) return
        const undoRequestBy = current.undoRequestBy
        if (undoRequestBy && undoRequestBy !== socket.data.color) {
            current.undos[undoRequestBy]++
            updateGame(gameId, { undoRequestBy: undefined })
            const undoTurns = current.chess.turn() === undoRequestBy ? 2 : 1
            const move = current.chess.undo()
            if (move) {
                if (undoTurns === 2) current.chess.undo()
                persistGame(gameId)
                io.to(room(gameId)).emit('undo-count', current.undos)
                io.to(room(gameId)).emit('undo', { turns: undoTurns })
            }
        }
    })

    socket.on('reject-undo', () => {
        if (games.get(gameId)?.status === 'playing') {
            updateGame(gameId, { undoRequestBy: undefined })
            emitOpponent('undo-rejection')
        }
    })

    socket.on('disconnect', async reason => {
        console.info('user disconnected:', reason)
        // Keep the game and its unique URL. A player can reconnect later,
        // including after both players have left or the container restarted.
        persistGame(gameId)
        if ((await io.in(room(gameId)).fetchSockets()).length === 0) {
            const game = games.get(gameId)
            if (game?.clock?.stamps) {
                // Both players are away: pause the clock at the last saved
                // elapsed values instead of charging time spent offline.
                game.clock.stamps = { [WHITE]: null, [BLACK]: null }
            }
            persistGame(gameId)
            console.info('game retained for later reconnect', gameId)
        }
    })
})

server.listen(8000, () => {
    console.info('server running on port 8000')
})
