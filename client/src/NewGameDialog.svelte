<script lang="ts">
    import { BLACK, KING, WHITE, type Color } from 'chess.js'
    import PieceImg from './lib/chesspieces/PieceImg.svelte'
    import shareImg from './lib/share.png'
    import { scale, slide } from 'svelte/transition'
    import { texts } from './i18n.svelte'

    let { onselect }: { onselect: (color: Color, againstBot?: boolean, skillLevel?: number) => void } =
        $props()

    let dialog = $state<HTMLDialogElement>()

    let selectedColor = $state<typeof BLACK | typeof WHITE | null>(null)
    let selectedMode = $state<'human' | 'bot' | null>(null)
    let selectedSkillLevel = $state(8)
    let linkCopied = $state(false)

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
        dialog!.showModal()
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
    {#if !selectedMode}
        <div style="display:flex;gap:1rem;justify-content:center;flex-wrap:wrap;" in:slide>
            <button type="button" onclick={() => (selectedMode = 'human')}>{texts.playFriend}</button>
            <button type="button" onclick={() => (selectedMode = 'bot')}>{texts.playComputer}</button>
        </div>
    {:else if !selectedColor}
        {#if selectedMode === 'bot'}
            <label style="display:flex;gap:.75rem;align-items:center;justify-content:center;margin-bottom:1rem;">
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
</style>
