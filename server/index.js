import express from 'express'
import { createServer } from 'node:http'
import { Server } from 'socket.io'
import { BLACK, Chess, WHITE } from 'chess.js'
import GameStore from './GameStore.js'

const app = express()
app.use(express.static('www'))

const server = createServer(app)
const io = new Server(server)
const store = new GameStore()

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
 *  undos?: {[WHITE]: number, [BLACK]: number}
 * }>}
 */
const games = new Map()

// Restore saved games before accepting connections. Player sockets are always
// transient; game state and move history survive container restarts.
for (const { gameId, game } of store.loadAll()) {
    games.set(gameId, game)
    console.info('restored game', gameId, game.status)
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
        status: game.status === 'done' ? 'playing' : game.status,
    })
    socket.emit('clock-sync', game.clock?.elapsed ?? { [WHITE]: 0, [BLACK]: 0 })
    socket.emit('undo-count', game.undos ?? { [WHITE]: 0, [BLACK]: 0 })

    if (game.drawOfferBy && game.drawOfferBy !== color) socket.emit('draw-offer')
    if (game.undoRequestBy && game.undoRequestBy !== color) socket.emit('undo-request')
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
    if (roomSockets.length >= 2) {
        socket.disconnect()
        return
    }

    socket.join(room(gameId))

    const gameAtJoin = games.get(gameId)
    if (gameAtJoin.status === 'preparing') {
        tryStartGame(gameId)
    } else if (gameAtJoin.status !== 'preparing') {
        // If both players were offline during a restart, the first returning
        // player takes White and the next one takes Black. With one player
        // already connected, the returning player takes the opposite seat.
        const color = roomSockets.length === 0
            ? gameAtJoin.chess.turn()
            : roomSockets[0].data.color === WHITE ? BLACK : WHITE
        sendContinueGame(socket, gameAtJoin, color)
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
        if (current?.status !== 'playing' || !current.chess || !socket.data.color) return

        const chess = current.chess
        // Never trust the client to move for the other side.
        if (chess.turn() !== socket.data.color) return

        let move
        try {
            move = chess.move({ from, to, promotion })
        } catch (_e) {
            return
        }
        if (!move) return

        updateGame(gameId, { drawOfferBy: undefined, undoRequestBy: undefined })

        const now = epoch()
        const theirColor = socket.data.color === WHITE ? BLACK : WHITE
        const savedGame = games.get(gameId)
        savedGame.clock.elapsed[socket.data.color] += (now - (savedGame.clock.stamps[theirColor] || now))
        savedGame.clock.stamps[socket.data.color] = now

        io.to(room(gameId)).emit('clock-sync', savedGame.clock.elapsed)
        io.to(room(gameId)).emit('move', move)

        if (chess.isGameOver()) {
            let result
            if (chess.isInsufficientMaterial()) result = 'draw by insufficient material'
            else if (chess.isStalemate()) result = 'draw by stalemate'
            else if (chess.isThreefoldRepetition()) result = 'draw by threefold repetition'
            else if (chess.isCheckmate()) result = (chess.turn() === WHITE ? 'black' : 'white') + ' wins'
            else if (chess.isDrawByFiftyMoves()) result = 'draw by 50 moves'
            if (result) {
                updateGame(gameId, { status: result })
                emitStatus(result)
            }
        } else {
            persistGame(gameId)
        }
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
        if (current?.status === 'playing' && socket.data.color) {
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
        if (current?.status === 'playing' && socket.data.color) {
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
