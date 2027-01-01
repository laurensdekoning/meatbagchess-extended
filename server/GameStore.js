import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Chess } from 'chess.js'

function parseJson(value, fallback) {
    if (!value) return fallback
    try {
        return JSON.parse(value)
    } catch {
        return fallback
    }
}

/**
 * Small synchronous SQLite store for active games.
 *
 * DatabaseSync is part of Node 24, so no native npm addon is needed.
 * Synchronous writes are intentional here: a move is not acknowledged as
 * durable until its snapshot has been committed to the local database.
 */
export default class GameStore {
    constructor(filename = process.env.DB_PATH || '/data/games.sqlite') {
        const databasePath = resolve(filename)
        mkdirSync(dirname(databasePath), { recursive: true })

        this.db = new DatabaseSync(databasePath)
        this.db.exec('PRAGMA journal_mode = WAL')
        this.db.exec('PRAGMA synchronous = FULL')
        this.db.exec(`
            CREATE TABLE IF NOT EXISTS games (
                game_id TEXT PRIMARY KEY,
                status TEXT NOT NULL,
                pgn TEXT,
                fen TEXT,
                draw_offer_by TEXT,
                undo_request_by TEXT,
                clock_json TEXT,
                undos_json TEXT,
                bot_color TEXT,
                bot_skill_level INTEGER,
                updated_at INTEGER NOT NULL
            )
        `)

        const columns = this.db.prepare('PRAGMA table_info(games)').all().map(column => column.name)
        if (!columns.includes('bot_color')) this.db.exec('ALTER TABLE games ADD COLUMN bot_color TEXT')
        if (!columns.includes('bot_skill_level')) this.db.exec('ALTER TABLE games ADD COLUMN bot_skill_level INTEGER')

        this.upsert = this.db.prepare(`
            INSERT INTO games (
                game_id, status, pgn, fen, draw_offer_by, undo_request_by,
                clock_json, undos_json, bot_color, bot_skill_level, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(game_id) DO UPDATE SET
                status = excluded.status,
                pgn = excluded.pgn,
                fen = excluded.fen,
                draw_offer_by = excluded.draw_offer_by,
                undo_request_by = excluded.undo_request_by,
                clock_json = excluded.clock_json,
                undos_json = excluded.undos_json,
                bot_color = excluded.bot_color,
                bot_skill_level = excluded.bot_skill_level,
                updated_at = excluded.updated_at
        `)
    }

    save(gameId, game) {
        if (!game) return

        this.upsert.run(
            gameId,
            game.status,
            game.chess?.pgn() ?? null,
            game.chess?.fen() ?? null,
            game.drawOfferBy ?? null,
            game.undoRequestBy ?? null,
            game.clock ? JSON.stringify(game.clock) : null,
            game.undos ? JSON.stringify(game.undos) : null,
            game.botColor ?? null,
            game.botSkillLevel ?? null,
            Math.floor(Date.now() / 1000),
        )
    }

    loadAll() {
        const rows = this.db.prepare('SELECT * FROM games ORDER BY updated_at').all()
        const restored = []

        for (const row of rows) {
            try {
                let chess
                if (row.pgn || row.fen) {
                    chess = new Chess()
                    if (row.pgn) chess.loadPgn(row.pgn)
                    else chess.load(row.fen)
                }

                const clock = parseJson(row.clock_json, undefined)
                if (clock?.stamps) {
                    // A restart pauses the clock; downtime is never charged.
                    clock.stamps = { w: null, b: null }
                }

                restored.push({
                    gameId: row.game_id,
                    game: {
                        status: row.status,
                        chess,
                        drawOfferBy: row.draw_offer_by ?? undefined,
                        undoRequestBy: row.undo_request_by ?? undefined,
                        clock,
                        undos: parseJson(row.undos_json, undefined),
                        botColor: row.bot_color ?? undefined,
                        botSkillLevel: row.bot_skill_level ?? undefined,
                    },
                })
            } catch (error) {
                // One damaged row must not prevent every other game from loading.
                // Keep the row in SQLite for diagnosis or manual recovery.
                console.error('could not restore saved game', row.game_id, error)
            }
        }

        return restored
    }

    close() {
        this.db.close()
    }
}
