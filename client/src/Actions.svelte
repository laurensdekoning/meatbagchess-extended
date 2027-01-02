<script lang="ts">
    import { slide } from 'svelte/transition'
    import game from './game.svelte'
    import Loading from './Loading.svelte'
    import { texts } from './i18n.svelte'
</script>

{#if !game.opponentIsBot && game.theyOfferDraw}
    <div transition:slide>
        <button type="button" class="accept" onclick={() => game.acceptDraw()}>
            {texts.acceptDraw}
        </button>
        <button type="button" class="reject" onclick={() => game.rejectDraw()}>
            {texts.rejectDraw}
        </button>
    </div>
{:else if !game.opponentIsBot && game.theyRequestUndo}
    <div transition:slide>
        <button type="button" class="accept" onclick={() => game.acceptUndo()}>
            {texts.acceptUndo}
        </button>
        <button type="button" class="reject" onclick={() => game.rejectUndo()}>
            {texts.rejectUndo}
        </button>
    </div>
{:else}
    <div transition:slide>
        <button type="button" onclick={() => game.resign()}>
            {texts.resign}
        </button>
        {#if !game.opponentIsBot}
            {#if game.weOfferDraw}
                <Loading />
            {:else}
                <button type="button" onclick={() => game.offerDraw()}>
                    {texts.draw}
                </button>
            {/if}
            {#if game.weRequestUndo}
                <Loading />
            {:else if game.ourLastMove}
                <button type="button" onclick={() => game.requestUndo()}>
                    {texts.undo}
                </button>
            {/if}
        {/if}
    </div>
{/if}

<style>
    div {
        display: flex;
        justify-content: center;
        align-items: center;
        gap: 0.5rem;
        flex-wrap: wrap;
    }

    button {
        padding: 0.3rem 0.7rem;
        border-width: 1px;
        border-radius: 6px;
        font-size: 0.78rem;
        line-height: 1.15;
        text-transform: uppercase;
        color: white;
        background: linear-gradient(45deg, darkgray, rgb(144 144 144 / 93.6%));
    }

    button.accept {
        background: linear-gradient(45deg, green, rgb(144 238 144 / 93.6%));
    }

    button.reject {
        background: linear-gradient(45deg, red, rgb(139 0 0 / 84.1%));
    }
</style>
