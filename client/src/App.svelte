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

    function createGameId() {
        // randomUUID() is restricted to secure contexts (HTTPS/localhost).
        // getRandomValues() also works for a plain HTTP LAN staging URL.
        const bytes = window.crypto.getRandomValues(new Uint8Array(16))
        bytes[6] = (bytes[6] & 0x0f) | 0x40
        bytes[8] = (bytes[8] & 0x3f) | 0x80
        const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
    }

    onMount(() => {
        // Create the game URL without navigating/reloading the page. A hard
        // navigation here delayed the initial dialog and could leave the
        // first visit looking like an uninitialized board.
        const params = new SvelteURLSearchParams(window.location.search)
        const existingId = params.get('gameid')
        gameId = existingId?.length === 36 ? existingId : createGameId()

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

<NewGameDialog
    bind:this={newGameDialog}
    onselect={(myColor, againstBot, skillLevel) => game.selectColor(myColor, againstBot, skillLevel)}
    onimport={(data, format, myColor, againstBot, skillLevel) => game.importGame(data, format, myColor, againstBot, skillLevel)}
/>

{#if !reload}
    <Gamefield onnewgame={() => startNewGame()} />
{/if}

<FabSetStyle />
