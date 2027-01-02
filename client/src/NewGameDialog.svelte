<script lang="ts">
    import { BLACK, Chess, KING, WHITE, type Color } from 'chess.js'
    import PieceImg from './lib/chesspieces/PieceImg.svelte'
    import shareImg from './lib/share.png'
    import { scale, slide } from 'svelte/transition'
    import { texts } from './i18n.svelte'
    import game from './game.svelte'

    let {
        onselect,
        onimport,
    }: {
        onselect: (color: Color, againstBot?: boolean, skillLevel?: number) => void
        onimport: (data: string, format: 'PGN' | 'FEN', color: Color, againstBot?: boolean, skillLevel?: number) => void
    } = $props()

    let dialog = $state<HTMLDialogElement>()

    let selectedColor = $state<typeof BLACK | typeof WHITE | null>(null)
    let selectedMode = $state<'human' | 'bot' | null>(null)
    let selectedSkillLevel = $state(8)
    let linkCopied = $state(false)
    let importing = $state(false)
    let importText = $state('')
    let importFormat = $state<'PGN' | 'FEN'>('PGN')
    let importMode = $state<'human' | 'bot'>('human')
    let importError = $state('')

    async function shareGameLink() {
        const url = window.location.toString()

        if (navigator.share) {
            try {
                await navigator.share({
                    title: 'Meatbag Chess',
                    text: 'Let’s play chess!',
                    url,
                })
                return
            } catch (error) {
                // Closing the native share sheet is not an error.
                if (error instanceof DOMException && error.name === 'AbortError') {
                    return
                }
            }
        }

        try {
            await navigator.clipboard.writeText(url)
            linkCopied = true
            window.setTimeout(() => (linkCopied = false), 2500)
        } catch {
            // Clipboard access may be unavailable on plain HTTP LAN origins.
            window.prompt('Copy this game link and send it to your friend:', url)
        }
    }

    export function show() {
        selectedColor = null
        selectedMode = null
        selectedSkillLevel = 8
        importing = false
        importText = ''
        importError = ''
        dialog!.showModal()
    }

    function importAs(color: Color) {
        importError = ''
        try {
            const parsed = new Chess()
            if (importFormat === 'PGN') parsed.loadPgn(importText)
            else parsed.load(importText.trim())
            if (parsed.isGameOver()) {
                importError = 'This game has already ended. Import a position before the final move.'
                return
            }
            onimport(importText.trim(), importFormat, color, importMode === 'bot', selectedSkillLevel)
        } catch (_error) {
            importError = 'Could not read this PGN/FEN. Please check the notation.'
        }
    }

    export function close() {
        dialog!.close()
    }
</script>

<dialog bind:this={dialog} oncancel={e => e.preventDefault()} class="glass3d">
    <!-- prevent focus on open -->
    <!-- svelte-ignore a11y_consider_explicit_label -->
    <button type="button" style="opacity: 0; width: 0; height: 0; margin: 0; padding: 0; border: none"></button>
    <div
        style="
    display: flex;
    flex-wrap: wrap;
    gap: 1rem;
    justify-content: space-around;
    align-items: center;
    margin-bottom: 2rem
    "
    >
        <h2 style="font-size: xx-large;">{texts.newGame}</h2>
        <button
            type="button"
            title={linkCopied ? 'Link copied' : 'Share game link'}
            aria-label={linkCopied ? 'Link copied' : 'Share game link'}
            onclick={shareGameLink}
        >
            <img src={shareImg} alt="" class="share" />
            {#if linkCopied}
                <span>Copied!</span>
            {/if}
        </button>
    </div>
    {#if importing}
        <section class="import-panel" in:slide>
            <h3>Import an existing game</h3>
            <label>
                Format
                <select bind:value={importFormat}>
                    <option value="PGN">PGN (full game)</option>
                    <option value="FEN">FEN (current position)</option>
                </select>
            </label>
            <textarea
                bind:value={importText}
                rows="7"
                placeholder={importFormat === 'PGN' ? 'Paste PGN here…' : 'Paste FEN here…'}
            ></textarea>
            <label>
                Continue against
                <select bind:value={importMode}>
                    <option value="human">A friend</option>
                    <option value="bot">Stockfish</option>
                </select>
            </label>
            {#if importMode === 'bot'}
                <label>
                    {texts.computerStrength}
                    <select bind:value={selectedSkillLevel}>
                        <option value={3}>{texts.easy}</option>
                        <option value={8}>{texts.normal}</option>
                        <option value={15}>{texts.hard}</option>
                    </select>
                </label>
            {/if}
            {#if importError || game.importError}
                <p role="alert" class="import-error">{importError || game.importError}</p>
            {/if}
            <p>Choose which side you want to play:</p>
            <div class="import-actions">
                <button type="button" onclick={() => importAs(WHITE)}>White</button>
                <button type="button" onclick={() => importAs(BLACK)}>Black</button>
            </div>
            <button type="button" onclick={() => (importing = false)}>Back</button>
        </section>
    {:else if !selectedMode}
        <div style="display:flex;gap:1rem;justify-content:center;flex-wrap:wrap;" in:slide>
            <button type="button" onclick={() => (selectedMode = 'human')}>{texts.playFriend}</button>
            <button type="button" onclick={() => (selectedMode = 'bot')}>{texts.playComputer}</button>
            <button type="button" onclick={() => (importing = true)}>Import PGN / FEN</button>
        </div>
    {:else if !selectedColor}
        {#if selectedMode === 'bot'}
            <label style="display:flex;gap:0.75rem;align-items:center;justify-content:center;margin-bottom:1rem;">
                {texts.computerStrength}
                <select bind:value={selectedSkillLevel}>
                    <option value={3}>{texts.easy}</option>
                    <option value={8}>{texts.normal}</option>
                    <option value={15}>{texts.hard}</option>
                </select>
            </label>
        {/if}
        <div
            style="
        display: flex;
        flex-wrap: wrap;
        gap: 1rem;
        justify-content: center;
        align-items: center;"
            in:slide
        >
            <button
                type="button"
                onclick={() => {
                    selectedColor = WHITE
                    onselect(WHITE, selectedMode === 'bot', selectedSkillLevel)
                }}
            >
                <PieceImg color={WHITE} type={KING} />
            </button>
            <button
                type="button"
                onclick={() => {
                    selectedColor = Math.random() >= 0.5 ? BLACK : WHITE
                    onselect(selectedColor, selectedMode === 'bot', selectedSkillLevel)
                }}
            >
                <div style="position: relative;">
                    <div style="opacity:0">
                        <PieceImg color={WHITE} type={KING} />
                    </div>
                    <div style="position: absolute;left:0;top:0;width:50%;overflow: hidden;">
                        <PieceImg color={WHITE} type={KING} />
                    </div>
                    <div style="position: absolute;right:0;top:0;width:50%;transform: rotateY(180deg);overflow: hidden;">
                        <PieceImg color={BLACK} type={KING} />
                    </div>
                </div>
            </button>
            <button
                type="button"
                onclick={() => {
                    selectedColor = BLACK
                    onselect(BLACK, selectedMode === 'bot', selectedSkillLevel)
                }}
            >
                <PieceImg color={BLACK} type={KING} />
            </button>
        </div>
    {:else}
        <div in:scale={{ duration: 1250 }}>
            <PieceImg color={selectedColor} type={KING} />
        </div>
        <div style="margin-top: 1rem;">{selectedMode === 'bot' ? texts.startingComputerGame : texts.waitingForOpponent} . . .</div>
    {/if}
</dialog>

<style>
    dialog {
        background: linear-gradient(0deg, #262626ee, #000e);
        color: white;
    }

    @media (prefers-color-scheme: dark) {
        img.share {
            filter: invert(1);
        }
    }

    .import-panel {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        min-width: min(80vw, 28rem);
    }

    .import-panel label {
        display: flex;
        flex-direction: column;
        gap: 0.35rem;
    }

    .import-panel textarea {
        box-sizing: border-box;
        width: 100%;
        resize: vertical;
        font: inherit;
        padding: 0.6rem;
        color: #111;
        background: white;
        border-radius: .25rem;
    }

    .import-actions {
        display: flex;
        justify-content: center;
        gap: 1rem;
    }

    .import-error {
        color: #ff9b9b;
        margin: 0;
    }
</style>
