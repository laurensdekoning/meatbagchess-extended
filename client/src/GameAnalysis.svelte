<script lang="ts">
    import game from './game.svelte'

    const labels: Record<string, string> = {
        excellent: 'Excellent',
        good: 'Good',
        inaccuracy: 'Inaccuracy',
        mistake: 'Mistake',
        blunder: 'Blunder',
    }
</script>

{#if game.isRunning && !game.isPlaying}
    <section class="analysis">
        {#if !game.analysis && !game.analysisProgress}
            <button type="button" onclick={() => game.analyze()}>Analyse game with Stockfish</button>
        {/if}
        {#if game.analysisProgress}
            <p>
                Analysing with Stockfish…
                {game.analysisProgress.total
                    ? `${game.analysisProgress.completed} / ${game.analysisProgress.total} moves`
                    : 'Starting…'}
            </p>
            {#if game.analysisProgress.total}
                <progress value={game.analysisProgress.completed} max={game.analysisProgress.total}></progress>
            {/if}
        {/if}
        {#if game.analysisError}
            <p class="error">{game.analysisError}</p>
            <button type="button" onclick={() => game.analyze()}>Try again</button>
        {/if}
        {#if game.analysis}
            <header>
                <strong>Stockfish game analysis</strong>
                <button type="button" class="close" onclick={() => game.closeAnalysis()}>Close</button>
            </header>
            <p class="hint">Select a move to show the resulting position on the board.</p>
            <div class="moves">
                {#each game.analysis.moves as move (move.ply)}
                    <button type="button" class="move" onclick={() => game.selectAnalysisMove(move.ply)}>
                        <span class="number">{move.color === 'w' ? `${move.moveNumber}.` : ''}</span>
                        <strong>{move.san}</strong>
                        <span class="category {move.category}">{labels[move.category] ?? move.category}</span>
                        <span class="eval">{move.loss ? `−${(move.loss / 100).toFixed(2)}` : '—'}</span>
                        {#if move.bestMove && move.category !== 'excellent' && move.category !== 'good'}
                            <span class="best">Better: {move.bestMove}</span>
                        {/if}
                    </button>
                {/each}
            </div>
        {/if}
    </section>
{/if}

<style>
    .analysis {
        width: min(100%, 42rem);
        margin: 1rem auto;
        padding: .75rem;
        border: 1px solid #8886;
        border-radius: .5rem;
        box-sizing: border-box;
    }

    button {
        cursor: pointer;
    }

    header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: .5rem;
    }

    .close {
        padding: .25rem .5rem;
        font-size: .8rem;
    }

    .hint {
        opacity: .75;
        font-size: .85rem;
    }

    progress {
        width: 100%;
    }

    .moves {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
        gap: .35rem;
        max-height: 22rem;
        overflow: auto;
    }

    .move {
        display: grid;
        grid-template-columns: 2rem 2.5rem minmax(4rem, 1fr) 3rem;
        align-items: center;
        gap: .25rem;
        text-align: left;
        padding: .35rem;
        font-size: .82rem;
    }

    .number,
    .eval {
        opacity: .7;
        font-variant-numeric: tabular-nums;
    }

    .category {
        font-size: .72rem;
        opacity: .85;
    }

    .category.blunder,
    .category.mistake {
        color: #d65b50;
    }

    .category.inaccuracy {
        color: #c99a35;
    }

    .best {
        grid-column: 2 / -1;
        font-size: .72rem;
        opacity: .7;
    }

    .error {
        color: #d65b50;
    }
</style>
