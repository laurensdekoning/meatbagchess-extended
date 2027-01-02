import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

/**
 * Runs one isolated Stockfish process per search.
 *
 * Searches are serialized and bounded so a small self-hosted machine cannot
 * accumulate engine processes or unbounded CPU work. The executable is
 * configured with STOCKFISH_PATH; no shell is involved.
 */
export default class UciEngine {
    constructor({
        enginePath = process.env.STOCKFISH_PATH || '/usr/local/bin/stockfish',
        maxQueue = 4,
        startupTimeoutMs = 10_000,
        spawnProcess = spawn,
    } = {}) {
        this.enginePath = enginePath
        this.maxQueue = maxQueue
        this.startupTimeoutMs = startupTimeoutMs
        this.spawnProcess = spawnProcess
        this.pending = 0
        this.queue = Promise.resolve()
    }

    analyzePosition(fen, { movetimeMs = 120, depth = 10 } = {}) {
        if (typeof fen !== 'string' || fen.length > 256 || /[\r\n]/.test(fen)) {
            return Promise.reject(new TypeError('Invalid FEN supplied to chess engine'))
        }
        if (!Number.isInteger(movetimeMs) || movetimeMs < 50 || movetimeMs > 2000) {
            return Promise.reject(new RangeError('Analysis movetime must be between 50 and 2000 ms'))
        }
        if (!Number.isInteger(depth) || depth < 1 || depth > 20) {
            return Promise.reject(new RangeError('Analysis depth must be between 1 and 20'))
        }
        if (this.pending >= this.maxQueue) return Promise.reject(new Error('Chess engine queue is full'))

        this.pending++
        const search = this.queue.then(() => this.runAnalysis(fen, { movetimeMs, depth }))
        this.queue = search.catch(() => {})
        return search.finally(() => { this.pending-- })
    }

    findBestMove(fen, { movetimeMs = 1000, skillLevel = 10 } = {}) {
        if (typeof fen !== 'string' || fen.length > 256 || /[\r\n]/.test(fen)) {
            return Promise.reject(new TypeError('Invalid FEN supplied to chess engine'))
        }
        if (!Number.isInteger(movetimeMs) || movetimeMs < 50 || movetimeMs > 10_000) {
            return Promise.reject(new RangeError('Engine movetime must be between 50 and 10000 ms'))
        }
        if (!Number.isInteger(skillLevel) || skillLevel < 0 || skillLevel > 20) {
            return Promise.reject(new RangeError('Engine skill level must be between 0 and 20'))
        }
        if (this.pending >= this.maxQueue) {
            return Promise.reject(new Error('Chess engine queue is full'))
        }

        this.pending++
        const search = this.queue.then(() => this.runSearch(fen, { movetimeMs, skillLevel }))
        this.queue = search.catch(() => {})
        return search.finally(() => {
            this.pending--
        })
    }

    async runSearch(fen, { movetimeMs, skillLevel }) {
        const child = this.spawnProcess(this.enginePath, [], {
            stdio: ['pipe', 'pipe', 'ignore'],
            windowsHide: true,
            cwd: process.env.STOCKFISH_WORKDIR || process.cwd(),
        })
        const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })

        const waitForLine = (matches, timeoutMs) => new Promise((resolve, reject) => {
            const cleanup = () => {
                clearTimeout(timer)
                lines.off('line', onLine)
                child.off('error', onError)
                child.off('exit', onExit)
            }
            const onLine = line => {
                if (matches(line)) {
                    cleanup()
                    resolve(line)
                }
            }
            const onError = error => {
                cleanup()
                reject(error)
            }
            const onExit = (code, signal) => {
                cleanup()
                reject(new Error(`Stockfish exited before completing a search (code ${code}, signal ${signal})`))
            }
            const timer = setTimeout(() => {
                cleanup()
                reject(new Error('Stockfish response timed out'))
            }, timeoutMs)

            lines.on('line', onLine)
            child.once('error', onError)
            child.once('exit', onExit)
        })

        const send = command => {
            if (!child.stdin.writable) throw new Error('Stockfish input is not writable')
            child.stdin.write(command + '\n')
        }

        try {
            send('uci')
            await waitForLine(line => line === 'uciok', this.startupTimeoutMs)
            send('setoption name Threads value 1')
            send('setoption name Hash value 16')
            send(`setoption name Skill Level value ${skillLevel}`)
            send('isready')
            await waitForLine(line => line === 'readyok', this.startupTimeoutMs)
            send(`position fen ${fen}`)
            send(`go movetime ${movetimeMs}`)

            const result = await waitForLine(line => line.startsWith('bestmove '), movetimeMs + this.startupTimeoutMs)
            const match = /^bestmove ([a-h][1-8][a-h][1-8][qrbn]?)(?:\s|$)/.exec(result)
            if (!match) throw new Error(`Stockfish returned no legal move: ${result}`)
            return match[1]
        } finally {
            lines.close()
            child.kill()
        }
    }

    async runAnalysis(fen, { movetimeMs, depth }) {
        const child = this.spawnProcess(this.enginePath, [], {
            stdio: ['pipe', 'pipe', 'ignore'],
            windowsHide: true,
            cwd: process.env.STOCKFISH_WORKDIR || process.cwd(),
        })
        const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
        let latest = null
        const send = command => {
            if (!child.stdin.writable) throw new Error('Stockfish input is not writable')
            child.stdin.write(command + '\n')
        }
        const waitFor = (predicate, timeoutMs) => new Promise((resolve, reject) => {
            const cleanup = () => {
                clearTimeout(timer)
                lines.off('line', onLine)
                child.off('error', onError)
                child.off('exit', onExit)
            }
            const onLine = line => {
                if (line.startsWith('info ')) {
                    const score = /\bscore (cp|mate) (-?\d+)/.exec(line)
                    const pv = /\bpv ((?:[a-h][1-8]){2}[qrbn]?)/.exec(line)
                    if (score) latest = { type: score[1], value: Number(score[2]), bestMove: pv?.[1] }
                }
                if (predicate(line)) { cleanup(); resolve(line) }
            }
            const onError = error => { cleanup(); reject(error) }
            const onExit = (code, signal) => { cleanup(); reject(new Error(`Stockfish exited (code ${code}, signal ${signal})`)) }
            const timer = setTimeout(() => { cleanup(); reject(new Error('Stockfish analysis timed out')) }, timeoutMs)
            lines.on('line', onLine)
            child.once('error', onError)
            child.once('exit', onExit)
        })
        try {
            send('uci')
            await waitFor(line => line === 'uciok', this.startupTimeoutMs)
            send('setoption name Threads value 1')
            send('setoption name Hash value 16')
            send('setoption name MultiPV value 1')
            send('isready')
            await waitFor(line => line === 'readyok', this.startupTimeoutMs)
            send(`position fen ${fen}`)
            send(`go movetime ${movetimeMs} depth ${depth}`)
            await waitFor(line => line.startsWith('bestmove '), movetimeMs + this.startupTimeoutMs)
            if (!latest) throw new Error('Stockfish returned no evaluation')
            return latest
        } finally {
            lines.close()
            child.kill()
        }
    }

}
