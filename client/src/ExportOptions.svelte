<script lang="ts">
    import game from './game.svelte'

    let copied = $state<'PGN' | 'FEN' | null>(null)

    async function copyExport(format: 'PGN' | 'FEN', value: string) {
        try {
            await navigator.clipboard.writeText(value)
            copied = format
            window.setTimeout(() => {
                if (copied === format) copied = null
            }, 2000)
        } catch {
            window.prompt(`Copy the ${format} data:`, value)
        }
    }
</script>

<div class="exports" aria-label="Export game">
    <button type="button" title="Copy game as PGN" onclick={() => copyExport('PGN', game.pgn)}>
        {copied === 'PGN' ? 'PGN copied!' : 'Copy PGN'}
    </button>
    <button
        type="button"
        title="Copy current position as FEN"
        onclick={() => copyExport('FEN', game.fen)}
    >
        {copied === 'FEN' ? 'FEN copied!' : 'Copy FEN'}
    </button>
</div>

<style>
    .exports {
        display: flex;
        justify-content: center;
        gap: 0.75rem;
        flex-wrap: wrap;
        margin: 0.5rem 0 1rem;
    }

    button {
        text-transform: uppercase;
        color: white;
        background: linear-gradient(45deg, darkgray, rgb(144 144 144 / 93.6%));
    }
</style>
