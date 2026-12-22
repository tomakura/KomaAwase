<script lang="ts">
	import { slide } from 'svelte/transition';
	import Icon from './Icon.svelte';
	import Sheet from './Sheet.svelte';
	import UserIcon from './UserIcon.svelte';
	import { groupIcon, type IconSource } from '$lib/icons';
	import { motion } from '$lib/motion';
	import { OVERLAY_MAX, normalizeTitle } from '$lib/overlay';
	import { groupState, toggleGroup, togglePerson } from '$lib/overlay-pick';

	// Whom to lay over: groups and friends apart, chosen together and laid over at once.
	type Person = IconSource & { friend: boolean };
	type Group = { id: string; name: string; icon: IconSource['icon']; memberIds: string[] };
	let { people, groups, onapply }: { people: Person[]; groups: Group[]; onapply: (ids: string[]) => void } = $props();

	let open = $state(false);
	let chosen = $state<string[]>([]);
	let search = $state('');
	let message = $state('');
	// The groups whose members are listed
	let expanded = $state<Record<string, boolean>>({});

	const full = $derived(chosen.length >= OVERLAY_MAX);
	const byId = $derived(new Map(people.map((p) => [p.id, p])));
	const wanted = $derived(normalizeTitle(search));
	const matches = (name: string | null) => !wanted || normalizeTitle(name ?? '').includes(wanted);
	const shownGroups = $derived(groups.filter((g) => matches(g.name)));
	const friends = $derived(people.filter((p) => p.friend && matches(p.nickname)));
	// Members who aren't friends are under their group, and by name when searched for
	const others = $derived(wanted ? people.filter((p) => !p.friend && matches(p.nickname)) : []);

	/** Opens with these chosen; a group named here is one that can't be chosen whole */
	export function show(ids: string[], groupId?: string) {
		chosen = [...ids];
		search = '';
		message = '';
		expanded = {};
		const group = groups.find((g) => g.id === groupId);
		if (group) pickGroup(group);
		open = true;
	}

	const FULL = `重ねられるのは${OVERLAY_MAX}人までです。`;

	function pick(id: string) {
		const next = togglePerson(chosen, id);
		message = next ? '' : FULL;
		if (next) chosen = next;
	}

	function pickGroup(g: Group) {
		const next = toggleGroup(chosen, g.memberIds);
		if (next) {
			chosen = next;
			message = '';
			return;
		}
		expanded[g.id] = true;
		message = full ? FULL : `「${g.name}」の全員は選べません。あと${OVERLAY_MAX - chosen.length}人選べます。`;
	}

	function apply() {
		open = false;
		onapply([...chosen]);
	}
</script>

{#snippet mark(state: 'all' | 'some' | 'none')}
	<span class="mark" class:on={state !== 'none'}>
		{#if state !== 'none'}<Icon name={state === 'all' ? 'check' : 'minus'} size={16} />{/if}
	</span>
{/snippet}

{#snippet row(p: Person, size: number)}
	{@const on = chosen.includes(p.id)}
	<button class="row" type="button" aria-pressed={on} class:dim={full && !on} onclick={() => pick(p.id)}>
		<UserIcon user={p} {size} />
		<span class="name">{p.nickname}</span>
		{@render mark(on ? 'all' : 'none')}
	</button>
{/snippet}

{#snippet aside()}
	<span class="count" class:full aria-live="polite">{chosen.length}/{OVERLAY_MAX}人</span>
{/snippet}

{#snippet top()}
	<label class="search">
		<Icon name="search" size={18} />
		<input type="search" bind:value={search} oninput={() => (message = '')} placeholder="名前で検索" aria-label="名前で検索" autocomplete="off" />
	</label>
{/snippet}

<Sheet bind:open title="重ねる人" {aside} {top}>
	<div class="lists">
		{#if shownGroups.length}
			<section>
				<h3 class="ui-section-title">グループ</h3>
				<div class="ui-list">
					{#each shownGroups as g (g.id)}
						{@const state = groupState(chosen, g.memberIds)}
						{@const n = g.memberIds.filter((id) => chosen.includes(id)).length}
						<div>
							<div class="group">
								<button
									class="row"
									type="button"
									aria-pressed={state === 'some' ? 'mixed' : state === 'all'}
									disabled={!g.memberIds.length}
									onclick={() => pickGroup(g)}
								>
									<UserIcon user={groupIcon(g)} size={40} />
									<span class="text">
										<span class="name">{g.name}</span>
										<span class="sub">
											{!g.memberIds.length
												? '時間割を見せている人がいません'
												: state === 'some'
													? `${g.memberIds.length}人中${n}人を選択`
													: `${g.memberIds.length}人`}
										</span>
									</span>
									{#if g.memberIds.length}{@render mark(state)}{/if}
								</button>
								{#if g.memberIds.length}
									<button
										class="expand"
										type="button"
										aria-label="{g.name}のメンバー"
										aria-expanded={!!expanded[g.id]}
										onclick={() => (expanded[g.id] = !expanded[g.id])}><Icon name="chevron" size={18} /></button
									>
								{/if}
							</div>
							{#if expanded[g.id]}
								<div class="members" transition:slide={motion(200)}>
									{#each g.memberIds as id (id)}
										{@const p = byId.get(id)}
										{#if p}{@render row(p, 28)}{/if}
									{/each}
								</div>
							{/if}
						</div>
					{/each}
				</div>
			</section>
		{/if}
		{#if friends.length}
			<section>
				<h3 class="ui-section-title">友だち</h3>
				<div class="ui-list">
					{#each friends as p (p.id)}{@render row(p, 36)}{/each}
				</div>
			</section>
		{/if}
		{#if others.length}
			<section>
				<h3 class="ui-section-title">グループのメンバー</h3>
				<div class="ui-list">
					{#each others as p (p.id)}{@render row(p, 36)}{/each}
				</div>
			</section>
		{/if}
		{#if wanted && !shownGroups.length && !friends.length && !others.length}
			<p class="ui-note none">見つかりませんでした。</p>
		{:else if !people.length && !groups.length}
			<p class="ui-note none">友だちを追加すると、ここから選べます。<a href="/friends/add">友だちを追加する</a></p>
		{/if}
	</div>
	<div class="foot">
		{#if message}<p class="message" role="status">{message}</p>{/if}
		<div class="buttons">
			<button
				class="btn clear"
				type="button"
				disabled={!chosen.length}
				onclick={() => {
					chosen = [];
					message = '';
				}}>すべて外す</button
			>
			<button class="btn btn-primary" type="button" onclick={apply}>重ねる</button>
		</div>
	</div>
</Sheet>

<style>
	.count {
		font-size: 14px;
		font-weight: 700;
		color: var(--ink-sub);
	}

	.count.full {
		color: var(--accent-text);
	}

	.search {
		position: relative;
		display: block;
		color: var(--ink-sub);
	}

	.search > :global(.icon) {
		position: absolute;
		top: 13px;
		left: 12px;
	}

	.search input {
		width: 100%;
		height: 44px;
		box-sizing: border-box;
		padding: 0 12px 0 38px;
		border: 1px solid var(--line);
		border-radius: 12px;
		background: var(--surface);
		color: var(--ink);
		font-family: inherit;
		font-size: 16px;
	}

	/* As tall while a search leaves few, so the sheet stays put under the finger */
	.lists {
		min-height: 52svh;
		display: flex;
		flex-direction: column;
		gap: 18px;
	}

	section {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.group {
		display: flex;
		align-items: center;
	}

	.row {
		flex-grow: 1;
		min-width: 0;
		min-height: 56px;
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 6px 14px 6px 12px;
		border: none;
		background: none;
		color: var(--ink);
		font-family: inherit;
		text-align: left;
		cursor: pointer;
	}

	.row.dim {
		opacity: 0.45;
	}

	.row:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.group .row {
		min-height: 60px;
		padding-right: 4px;
	}

	.group .row:only-child {
		padding-right: 14px;
	}

	.text {
		flex-grow: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.name {
		flex-grow: 1;
		min-width: 0;
		font-size: 15px;
		font-weight: 700;
		overflow-wrap: anywhere;
	}

	.sub {
		font-size: 12px;
		color: var(--ink-sub);
	}

	.mark {
		width: 24px;
		height: 24px;
		flex-shrink: 0;
		box-sizing: border-box;
		display: flex;
		align-items: center;
		justify-content: center;
		border: 1.5px solid var(--line-bold);
		border-radius: 50%;
	}

	.mark.on {
		border-color: var(--ink);
		background: var(--ink);
		color: var(--bg);
	}

	.mark > :global(.icon) {
		stroke-width: 2.6;
	}

	.expand {
		width: 44px;
		height: 44px;
		flex-shrink: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		margin-right: 4px;
		border: none;
		background: none;
		color: var(--ink-sub);
		cursor: pointer;
	}

	.expand[aria-expanded='true'] > :global(.icon) {
		transform: rotate(90deg);
	}

	.members {
		display: flex;
		flex-direction: column;
		padding: 4px 0 4px 40px;
		background: color-mix(in srgb, var(--slot) 45%, var(--surface));
	}

	/* The marks stay in line with the group's */
	.members .row {
		min-height: 46px;
		padding-right: 52px;
	}

	.none {
		padding: 24px 4px;
		text-align: center;
	}

	/* Stays at the bottom of the sheet, over its padding */
	.foot {
		position: sticky;
		bottom: 0;
		z-index: 1;
		display: flex;
		flex-direction: column;
		gap: 10px;
		margin: 0 -16px calc(-24px - env(safe-area-inset-bottom));
		padding: 10px 16px calc(24px + env(safe-area-inset-bottom));
		border-top: 1px solid var(--line);
		background: var(--bg);
	}

	.message {
		margin: 0;
		font-size: 13px;
		font-weight: 700;
		line-height: 1.5;
		color: var(--accent-text);
	}

	.buttons {
		display: flex;
		gap: 8px;
	}

	.buttons .btn {
		flex: 1;
	}

	.buttons .clear {
		flex: 0 0 112px;
		padding: 0;
	}

	@media (prefers-reduced-motion: no-preference) {
		.expand > :global(.icon) {
			transition: transform 0.2s ease;
		}
	}
</style>
