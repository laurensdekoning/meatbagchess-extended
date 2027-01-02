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

<details class="exports">
    <summary>Export game</summary>
    <div class="export-menu" aria-label="Export game">
        <button type="button" title="Copy game as PGN" onclick={() => copyExport('PGN', game.pgn)}>
            {copied === 'PGN' ? 'PGN copied!' : 'Copy PGN'}
        </button>
        <button type="button" title="Copy current position as FEN" onclick={() => copyExport('FEN', game.fen)}>
            {copied === 'FEN' ? 'FEN copied!' : 'Copy FEN'}
        </button>
    </div>
</details>

<style>
    .exports {
        position: relative;
        display: flex;
        justify-content: center;
        margin: 0.2rem 0 0.35rem;
        font-size: 0.8rem;
    }

    summary {
        cursor: pointer;
        list-style: none;
        border-radius: 6px;
        padding: 0.2rem 0.65rem;
        color: white;
        background: #7779;
        user-select: none;
    }

    summary::-webkit-details-marker {
        display: none;
    }

    summary::after {
        content: ' ▾';
    }

    details[open] summary::after {
        content: ' ▴';
    }

    .export-menu {
        position: absolute;
        z-index: 10;
        top: calc(100% + 0.25rem);
        left: 50%;
        transform: translateX(-50%);
        display: flex;
        gap: 0.35rem;
        padding: 0.35rem;
        border-radius: 8px;
        background: #333e;
        box-shadow: 0 2px 10px #0005;
        white-space: nowrap;
    }

    button {
        padding: 0.35rem 0.65rem;
        font-size: 0.75rem;
        text-transform: uppercase;
        color: white;
        background: linear-gradient(45deg, darkgray, rgb(144 144 144 / 93.6%));
    }
</style>
