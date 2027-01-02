import { createInterface } from 'node:readline'

const input = createInterface({ input: process.stdin })
input.on('line', line => {
    if (line === 'uci') {
        process.stdout.write('id name Fake Stockfish\nuciok\n')
    } else if (line === 'isready') {
        process.stdout.write('readyok\n')
    } else if (line.startsWith('position fen ')) {
        process.env.SEEN_FEN = line.slice('position fen '.length)
    } else if (line.startsWith('go movetime ')) {
        process.stdout.write('info depth 10 score cp 23 pv e2e4 e7e5\nbestmove e2e4 ponder e7e5\n')
    } else if (line === 'quit') {
        process.exit(0)
    }
})
