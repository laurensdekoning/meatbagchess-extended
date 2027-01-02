<script lang="ts">
    import { onMount, tick } from 'svelte'
    import { SvelteURLSearchParams } from 'svelte/reactivity'
    import NewGameDialog from './NewGameDialog.svelte'

    import game from './game.svelte'
    import Gamefield from './Gamefield.svelte'
    import FabSetStyle from './FabSetStyle.svelte'

    let newGameDialog = $state<NewGameDialog>()
    let reload = $state(false)
    let gameId = $state<string>()

    onMount(() => {
        // Create the game URL without navigating/reloading the page. A hard
        // navigation here delayed the initial dialog and could leave the
        // first visit looking like an uninitialized board.
        const params = new SvelteURLSearchParams(window.location.search)
        const existingId = params.get('gameid')
        gameId = existingId?.length === 36 ? existingId : window.crypto.randomUUID()

        if (gameId !== existingId) {
            params.set('gameid', gameId)
            const query = params.toString()
            const url = window.location.pathname + (query ? `?${query}` : '') + window.location.hash
            window.history.replaceState(null, '', url)
        }

        void startNewGame()
    })

    async function startNewGame() {
        if (!gameId) return
        newGameDialog!.show()
        reload = true
        game.init(gameId, () => newGameDialog!.close())
        await tick()
        reload = false
    }
</script>

<NewGameDialog bind:this={newGameDialog} onselect={(myColor, againstBot, skillLevel) => game.selectColor(myColor, againstBot, skillLevel)} />

{#if !reload}
    <Gamefield onnewgame={() => startNewGame()} />
{/if}

<FabSetStyle />
