import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import UciEngine from '../UciEngine.js'

const fakeEngine = fileURLToPath(new URL('../fixtures/fake-stockfish.js', import.meta.url))
const engine = new UciEngine({
    enginePath: process.execPath,
    spawnProcess: (command, args, options) => spawn(command, [fakeEngine, ...args], options),
})

test('speaks UCI and returns the engine best move', async () => {
    const move = await engine.findBestMove(
        'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        { movetimeMs: 100, skillLevel: 7 },
    )
    assert.equal(move, 'e2e4')
})

test('returns evaluation and principal variation for analysis', async () => {
    const result = await engine.analyzePosition(
        'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        { movetimeMs: 100, depth: 10 },
    )
    assert.deepEqual(result, { type: 'cp', value: 23, bestMove: 'e2e4' })
})

test('rejects line breaks in analysis FEN', async () => {
    await assert.rejects(engine.analyzePosition('fen\\nquit'), /Invalid FEN/)
})

test('rejects line breaks in FEN instead of passing extra UCI commands', async () => {
    await assert.rejects(
        engine.findBestMove('8/8/8/8/8/8/8/8 w - - 0 1\nquit'),
        /Invalid FEN/,
    )
})

test('bounds search time and skill level', async () => {
    await assert.rejects(engine.findBestMove('fen', { movetimeMs: 20 }), /movetime/)
    await assert.rejects(engine.findBestMove('fen', { skillLevel: 21 }), /skill level/)
})
