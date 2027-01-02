import { BLACK, Chess, Move, WHITE, type Color, type PieceSymbol, type Square } from 'chess.js'
import { io, Socket } from 'socket.io-client'
import { playSound, stopSound } from './lib/sounds/index.svelte'
import { texts } from './i18n.svelte'

const COLOR_NAMES = { [BLACK]: 'black', [WHITE]: 'white' }

const moveCallbacks: ((animate?: boolean) => void)[] = []

let socket = $state<Socket>()
let game = $state<Game>()
let importError = $state('')
let ourLastMove = $state<Move>()
let theirLastMove = $state<Move>()
let analysis = $state<{ moves: AnalysisMove[]; total: number } | null>(null)
let analysisProgress = $state<{ completed: number; total: number } | null>(null)
let analysisError = $state('')
let analysisPosition = $state<Chess | null>(null)

let weOfferDraw = $derived(game?.drawOfferBy === 'us')
let theyOfferDraw = $derived(game?.drawOfferBy === 'them')
let weRequestUndo = $derived(game?.undoRequestBy === 'us')
let theyRequestUndo = $derived(game?.undoRequestBy === 'them')

let ourColor = $derived<Color>(game?.ourColor || WHITE)
let theirColor = $derived<Color>(ourColor === WHITE ? BLACK : WHITE)
let ourCaptures = $derived(game ? game.captures[ourColor] : [])
let theirCaptures = $derived(game ? game.captures[theirColor] : [])

let isRunning = $derived(game && game.status !== 'preparing')
let isPlaying = $derived(game && game.status === 'playing')
let isWon = $derived(game && (game.status === COLOR_NAMES[ourColor] + ' wins' || game.status === COLOR_NAMES[theirColor] + ' resigns'))
let isLost = $derived(game && (game.status === COLOR_NAMES[theirColor] + ' wins' || game.status === COLOR_NAMES[ourColor] + ' resigns'))
let isDraw = $derived(game && game.status.startsWith('draw'))
let translatedGameResult = $derived(game && game.status !== 'playing' && game.status !== 'preparing' ? texts.gameResult[game.status] : '')

type AnalysisMove = {
    ply: number
    moveNumber: number
    color: Color
    san: string
    fen: string
    beforeFen: string
    bestMove: string | null
    evaluation: number
    loss: number
    category: string
}

export interface Game {
    status:
        | 'preparing'
        | 'playing'
        | 'white resigns'
        | 'black resigns'
        | 'draw by agreement'
        | 'draw by stalemate'
        | 'draw by threefold repetition'
        | 'draw by insufficient material'
        | 'draw by 50 moves'
        | 'white wins'
        | 'black wins'
    ourColor: Color
    chess: Chess
    captures: { [key in Color]: PieceSymbol[] }
    undos: { [key in Color]: number }
    elapsedTime: { [key in Color]: number | null }
    drawOfferBy: null | 'them' | 'us'
    undoRequestBy: null | 'them' | 'us'
    opponentIsBot: boolean
}

type ContinueGamePayload = {
    fen: string
    pgn: string
    yourColor: Color
    status?: Game['status']
    opponentIsBot?: boolean
}

function updateMoves(animate = true) {
    const movesLastFirst = game?.chess.history({ verbose: true }).reverse()
    ourLastMove = movesLastFirst?.find(move => move.color === ourColor)
    theirLastMove = movesLastFirst?.find(move => move.color === theirColor)

    moveCallbacks.forEach(cb => cb(animate))
}

function setAnalysisPosition(fen: string | null) {
    analysisPosition = fen ? new Chess(fen) : null
    updateMoves(false)
}

function init(gameId: string, startGameCb: () => void) {
    function initGame(ourColor: Color, opponentIsBot = false) {
        game = {
            status: 'preparing',
            ourColor,
            chess: new Chess(),
            captures: { [BLACK]: [], [WHITE]: [] },
            undos: { [BLACK]: 0, [WHITE]: 0 },
            elapsedTime: { [BLACK]: null, [WHITE]: null },
            drawOfferBy: null,
            undoRequestBy: null,
            opponentIsBot,
        }
    }

    initGame(WHITE)
    analysis = null
    analysisProgress = null
    analysisError = ''
    analysisPosition = null

    if (!socket) {
        socket = io({ query: { gameId } })

        socket.on('analysis-start', (progress: { total: number }) => {
            analysis = null
            analysisError = ''
            analysisProgress = { completed: 0, total: progress.total }
        })
        socket.on('analysis-progress', (progress: { completed: number; total: number }) => {
            analysisProgress = progress
        })
        socket.on('analysis-result', (result: { moves: AnalysisMove[]; total: number }) => {
            analysis = result
            analysisProgress = null
            if (result.moves.length) setAnalysisPosition(result.moves[result.moves.length - 1].fen)
        })
        socket.on('analysis-error', (message: string) => {
            analysisError = message
            analysisProgress = null
        })

        socket.on('import-error', (message: string) => {
            importError = message
        })

        socket.on('start-game', ({ yourColor, opponentIsBot }: { yourColor: Color; opponentIsBot?: boolean }) => {
            initGame(yourColor, Boolean(opponentIsBot))
            updateMoves(false)
            game!.status = 'playing'
            startGameCb()
        })

        socket.on('continue-game', ({ fen, pgn, yourColor, status, opponentIsBot }: ContinueGamePayload) => {
            initGame(yourColor, Boolean(opponentIsBot))
            try {
                game!.chess.loadPgn(pgn)
            } catch (_e) {
                game!.chess.load(fen)
            }
            game!.chess.history({ verbose: true }).forEach(move => {
                if (move.captured) game!.captures[move.color].push(move.captured)
            })
            updateMoves(false)
            game!.status = status ?? 'playing'
            startGameCb()
        })

        socket.on('move', ({ from, to, promotion }) => {
            game!.drawOfferBy = null
            game!.undoRequestBy = null
            const currentTurn = game!.chess.turn()
            const result = game!.chess.move({ from, to, promotion })
            if (result.captured) {
                game!.captures[currentTurn].push(result.captured)
            }
            updateMoves()

            if (game!.chess.inCheck()) playSound('check')
            else if (result.captured) playSound('capture')
            else playSound(game!.chess.turn() === ourColor ? 'theirMove' : 'ourMove')
        })

        socket.on('status-update', status => {
            game!.status = status
            game!.drawOfferBy = null
            game!.undoRequestBy = null
            if (isWon) playSound('win')
            else if (isLost) playSound('lose')
            else if (isDraw) playSound('draw')
        })

        socket.on('clock-sync', elapsedTime => {
            game!.elapsedTime = elapsedTime
            // A reconnect has no new move event to start the local clock.
            // Refresh observers without replaying the previous move animation.
            updateMoves(false)
        })

        socket.on('draw-offer', () => {
            playSound('offer')
            game!.drawOfferBy = 'them'
        })

        socket.on('draw-rejection', () => {
            game!.drawOfferBy = null
        })

        socket.on('undo-request', () => {
            playSound('offer')
            game!.undoRequestBy = 'them'
        })

        socket.on('undo-rejection', () => {
            game!.undoRequestBy = null
        })

        socket.on('undo', ({ turns }: { turns: number }) => {
            playSound('undo')
            game!.undoRequestBy = null
            for (let i = 0; i < turns; i++) {
                const move = game!.chess.undo()
                if (!move) {
                    console.error('error on undo move', i)
                } else if (move.captured) {
                    game!.captures[move.color].splice(game!.captures[move.color].indexOf(move.captured), 1)
                }
            }
            updateMoves(false)
        })

        socket.on('undo-count', undos => {
            game!.undos = undos
        })
    }
}

export default {
    init,
    analyze() {
        analysisError = ''
        analysisProgress = { completed: 0, total: 0 }
        socket!.emit('analyze-game')
    },
    selectAnalysisMove(ply: number) {
        const move = analysis?.moves.find(item => item.ply === ply)
        if (move) setAnalysisPosition(move.fen)
    },
    closeAnalysis() {
        analysis = null
        analysisProgress = null
        analysisError = ''
        setAnalysisPosition(null)
    },
    get analysis() {
        return analysis
    },
    get analysisProgress() {
        return analysisProgress
    },
    get analysisError() {
        return analysisError
    },
    get isAnalyzingPosition() {
        return analysisPosition !== null
    },
    importGame(data: string, format: 'PGN' | 'FEN', myColor: Color, againstBot = false, skillLevel = 8) {
        importError = ''
        socket!.emit('import-game', { data, format, myColor, againstBot, skillLevel })
    },
    get importError() {
        return importError
    },
    selectColor(myColor: Color, againstBot = false, skillLevel = 8) {
        socket!.emit(againstBot ? 'prepare-bot-game' : 'prepare-game', { myColor, skillLevel })
    },
    resign() {
        socket!.emit('resign')
    },
    offerDraw() {
        playSound('offer')
        game!.drawOfferBy = 'us'
        socket!.emit('offer-draw')
    },

    rejectDraw() {
        stopSound('offer')
        socket!.emit('reject-draw')
        game!.drawOfferBy = null
    },

    acceptDraw() {
        stopSound('offer')
        socket!.emit('accept-draw')
        game!.drawOfferBy = null
    },

    requestUndo() {
        playSound('offer')
        game!.undoRequestBy = 'us'
        socket!.emit('request-undo')
    },

    acceptUndo() {
        stopSound('offer')
        socket!.emit('accept-undo')
        game!.undoRequestBy = null
    },

    rejectUndo() {
        stopSound('offer')
        socket!.emit('reject-undo')
        game!.undoRequestBy = null
    },
    move({ from, to, promotion }: { from: Square; to: Square; promotion?: PieceSymbol }) {
        socket!.emit('move', { from, to, promotion })
    },
    onMove(cb: () => void) {
        moveCallbacks.push(cb)
    },
    offMove(cb: () => void) {
        moveCallbacks.splice(moveCallbacks.indexOf(cb), 1)
    },

    getPossibleMoves(square: Square) {
        const chess = analysisPosition ?? game!.chess
        if (chess.turn() === this.ourColor) {
            return chess.moves({ square, verbose: true }).map(move => move.to)
        } else {
            const tokens = chess.fen().split(' ')
            tokens[1] = this.theirColor
            tokens[1] = tokens[1] === WHITE ? BLACK : WHITE
            const fakeGame = new Chess(tokens.join(' '))
            return fakeGame.moves({ square, verbose: true }).map(move => move.to)
        }
    },

    getSquarePiece(square: Square) {
        return (analysisPosition ?? game?.chess)?.get(square)
    },
    getSquareColor(square: Square) {
        return (analysisPosition ?? game?.chess)?.squareColor(square) || undefined
    },
    isCheck() {
        return (analysisPosition ?? game?.chess)?.isCheck()
    },

    isMovePromotion({ from, to }: { from: Square; to: Square }) {
        return (
            (analysisPosition ?? game?.chess)
                ?.moves({ square: from, verbose: true })
                .filter(move => move.to === to)
                .some(move => move.promotion) ?? false
        )
    },

    get isRunning() {
        return isRunning
    },
    get isPlaying() {
        return isPlaying
    },
    get translatedGameResult() {
        return translatedGameResult
    },
    get pgn() {
        return game?.chess.pgn() ?? ''
    },
    get fen() {
        return game?.chess.fen() ?? ''
    },
    get currentTurn() {
        return (analysisPosition ?? game?.chess)?.turn()
    },
    get isWon() {
        return isWon
    },
    get isLost() {
        return isLost
    },
    get isDraw() {
        return isDraw
    },
    get weOfferDraw() {
        return weOfferDraw
    },
    get theyOfferDraw() {
        return theyOfferDraw
    },
    get weRequestUndo() {
        return weRequestUndo
    },
    get theyRequestUndo() {
        return theyRequestUndo
    },
    get ourColor() {
        return ourColor
    },
    get opponentIsBot() {
        return game?.opponentIsBot ?? false
    },
    get theirColor() {
        return theirColor
    },
    get ourCaptures() {
        return ourCaptures
    },
    get theirCaptures() {
        return theirCaptures
    },
    get elapsedTime() {
        return game?.elapsedTime
    },
    get undos() {
        return game?.undos
    },
    get ourLastMove() {
        return ourLastMove
    },
    get theirLastMove() {
        return theirLastMove
    },
}
