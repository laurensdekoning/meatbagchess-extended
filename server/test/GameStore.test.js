import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chess, WHITE, BLACK } from 'chess.js'
import GameStore from '../GameStore.js'

test('saves and restores a game including its move history and metadata', () => {
    const directory = mkdtempSync(join(tmpdir(), 'meatbagchess-'))
    const filename = join(directory, 'games.sqlite')

    try {
        const store = new GameStore(filename)
        const chess = new Chess()
        chess.move('e4')
        chess.move('e5')
        chess.move('Nf3')

        store.save('12345678-1234-1234-1234-123456789abc', {
            status: 'playing',
            chess,
            drawOfferBy: BLACK,
            undoRequestBy: WHITE,
            clock: {
                elapsed: { [WHITE]: 12, [BLACK]: 8 },
                stamps: { [WHITE]: 100, [BLACK]: null },
            },
            undos: { [WHITE]: 1, [BLACK]: 0 },
        })
        store.close()

        const restoredStore = new GameStore(filename)
        try {
            const [restored] = restoredStore.loadAll()
            assert.equal(restored.gameId, '12345678-1234-1234-1234-123456789abc')
            assert.equal(restored.game.status, 'playing')
            assert.equal(restored.game.chess.fen(), chess.fen())
            assert.equal(restored.game.chess.pgn(), chess.pgn())
            assert.equal(restored.game.drawOfferBy, BLACK)
            assert.equal(restored.game.undoRequestBy, WHITE)
            assert.deepEqual(restored.game.clock.elapsed, { [WHITE]: 12, [BLACK]: 8 })
            assert.deepEqual(restored.game.clock.stamps, { [WHITE]: null, [BLACK]: null })
            assert.deepEqual(restored.game.undos, { [WHITE]: 1, [BLACK]: 0 })
        } finally {
            restoredStore.close()
        }
    } finally {
        rmSync(directory, { recursive: true, force: true })
    }
})

test('keeps multiple games and their terminal result independently', () => {
    const directory = mkdtempSync(join(tmpdir(), 'meatbagchess-multiple-'))
    const filename = join(directory, 'games.sqlite')

    try {
        const store = new GameStore(filename)
        try {
            const firstId = '12345678-1234-1234-1234-123456789abc'
            const secondId = '87654321-4321-4321-4321-cba987654321'
            store.save(firstId, { status: 'white wins', chess: new Chess() })
            store.save(secondId, { status: 'playing', chess: new Chess(), botColor: BLACK, botSkillLevel: 15 })

            const games = new Map(store.loadAll().map(entry => [entry.gameId, entry.game]))
            assert.equal(games.size, 2)
            assert.equal(games.get(firstId).status, 'white wins')
            assert.equal(games.get(secondId).status, 'playing')
            assert.equal(games.get(secondId).botColor, BLACK)
            assert.equal(games.get(secondId).botSkillLevel, 15)
        } finally {
            store.close()
        }
    } finally {
        rmSync(directory, { recursive: true, force: true })
    }
})

test('skips a damaged game row without blocking healthy games', () => {
    const directory = mkdtempSync(join(tmpdir(), 'meatbagchess-corrupt-'))
    const filename = join(directory, 'games.sqlite')
    const originalConsoleError = console.error
    const errors = []

    try {
        const store = new GameStore(filename)
        try {
            const healthyId = '12345678-1234-1234-1234-123456789abc'
            store.save(healthyId, { status: 'playing', chess: new Chess() })
            store.db.prepare(`
                INSERT INTO games (
                    game_id, status, pgn, fen, draw_offer_by, undo_request_by,
                    clock_json, undos_json, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
                '87654321-4321-4321-4321-cba987654321',
                'playing', null, 'not-a-valid-fen', null, null, null, null, 1,
            )

            console.error = (...args) => errors.push(args)
            const restored = store.loadAll()
            assert.equal(restored.length, 1)
            assert.equal(restored[0].gameId, healthyId)
            assert.equal(errors.length, 1)
        } finally {
            store.close()
        }
    } finally {
        console.error = originalConsoleError
        rmSync(directory, { recursive: true, force: true })
    }
})
