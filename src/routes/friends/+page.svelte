<script lang="ts">
	import { ask } from '$lib/confirm.svelte';
	import { slide } from 'svelte/transition';
	import { motion } from '$lib/motion';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import type { Snapshot } from './$types';
	import BottomNav from '$lib/components/BottomNav.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import Segmented from '$lib/components/Segmented.svelte';
	import UserIcon from '$lib/components/UserIcon.svelte';
	import VerifiedBadge from '$lib/components/VerifiedBadge.svelte';
	import { groupIcon } from '$lib/icons';

	let { data } = $props();

	// Friends or groups: ?tab=groups opens on the groups, and going back finds the one it was left on
	type Tab = 'friends' | 'groups';
	let tab = $state<Tab>(page.url.searchParams.get('tab') === 'groups' ? 'groups' : 'friends');
	export const snapshot: Snapshot<Tab> = { capture: () => tab, restore: (kept) => (tab = kept) };

	const TABS = [
		{ id: 'friends', label: '友だち' },
		{ id: 'groups', label: 'グループ' }
	] as const;
	const groupRequests = $derived(data.groups.reduce((n, g) => n + g.requests, 0));
</script>

<svelte:head>
	<title>友だち · コマあわせ</title>
</svelte:head>

{#snippet who(p: (typeof data.outgoing)[number] & { verified?: boolean })}
	<UserIcon user={p} size={36} />
	<span class="text">
		<span class="name">{p.nickname}{#if p.verified}&nbsp;<VerifiedBadge />{/if}</span>
		{#if p.university}<span class="sub">{p.university}</span>{/if}
	</span>
{/snippet}

<div class="screen">
	<header>
		<h1>友だち</h1>
		{#if tab === 'friends'}
			<a class="add" href="/friends/add"><Icon name="plus" size={18} />追加</a>
		{:else}
			<a class="add" href="/groups/new"><Icon name="plus" size={18} />作る</a>
		{/if}
	</header>

	<main>
		<a class="overlay" href="/overlay">
			<Icon name="overlap" size={20} />
			<span class="text">
				<span class="name">コマを重ねる</span>
				<span class="sub">時間割を重ねて、みんな空いてるコマを探す</span>
			</span>
			<Icon name="chevron" size={16} />
		</a>

		<div class="tabs">
			<Segmented options={TABS} bind:value={tab} label="表示の切り替え" badges={{ groups: groupRequests, friends: data.incoming.length }} />
		</div>

		{#if tab === 'friends'}
			{#if data.incoming.length}
				<section class="ui-section">
					<h2 class="ui-section-title">申請が届いています（{data.incoming.length}）</h2>
					<div class="ui-list">
						{#each data.incoming as p (p.id)}
							<div transition:slide={motion()} class="person">
								{@render who(p)}
								<form method="POST" action="?/accept" use:enhance>
									<input type="hidden" name="id" value={p.id} />
									<button class="small primary" type="submit">承認</button>
								</form>
								<form
									method="POST"
									action="?/remove"
									use:enhance={async ({ cancel }) => {
										if (!(await ask({ message: `${p.nickname}さんからの申請を断ります`, ok: '断る', danger: true }))) return cancel();
									}}
								>
									<input type="hidden" name="id" value={p.id} />
									<button class="icon-only" type="submit" aria-label="{p.nickname}さんからの申請を断る">
										<Icon name="close" size={18} />
									</button>
								</form>
							</div>
						{/each}
					</div>
					<p class="ui-note">承認すると、お互いの時間割が見られるようになります。</p>
				</section>
			{/if}

			<section class="ui-section">
				<h2 class="ui-section-title">友だち{data.friends.length ? `（${data.friends.length}）` : ''}</h2>
				{#if data.friends.length}
					<div class="ui-list">
						{#each data.friends as p (p.id)}
							<a transition:slide={motion()} class="person" href="/friends/{p.id}">
								{@render who(p)}
								<Icon name="chevron" size={16} />
							</a>
						{/each}
					</div>
				{:else}
					<div class="empty">
						<p>まだ友だちがいません。右上の「追加」から、友だちリンクを送れます。</p>
					</div>
				{/if}
			</section>

			{#if data.outgoing.length}
				<section class="ui-section">
					<h2 class="ui-section-title">申請中</h2>
					<div class="ui-list">
						{#each data.outgoing as p (p.id)}
							<div transition:slide={motion()} class="person">
								{@render who(p)}
								<form method="POST" action="?/remove" use:enhance>
									<input type="hidden" name="id" value={p.id} />
									<button class="small" type="submit">取り消す</button>
								</form>
							</div>
						{/each}
					</div>
				</section>
			{/if}
		{:else}
			<section class="ui-section">
				<h2 class="ui-section-title">グループ{data.groups.length ? `（${data.groups.length}）` : ''}</h2>
				{#if data.groups.length}
					<div class="ui-list">
						{#each data.groups as g (g.id)}
							<div transition:slide={motion()} class="group">
								<a class="person" href="/groups/{g.id}">
									<UserIcon user={groupIcon(g)} size={44} />
									<span class="text">
										<span class="name">{g.name}</span>
										<span class="sub">
											{g.members}人{g.share ? '' : ' · 時間割を見せていません'}{#if g.requests}{' · '}<span class="requests">参加の申請 {g.requests}件</span>{/if}
										</span>
									</span>
								</a>
								{#if g.members > 1}
									<a class="small lay" href="/overlay?group={g.id}" aria-label="「{g.name}」のメンバーと重ねる"><Icon name="overlap" size={16} />重ねる</a>
								{/if}
							</div>
						{/each}
					</div>
				{:else}
					<div class="empty">
						<p>まだグループがありません。右上の「作る」から作って、招待リンクを送れます。</p>
					</div>
				{/if}
				<p class="ui-note">サークルやゼミのメンバーと、まとめて時間割を重ねられます。参加は招待リンクから。</p>
			</section>
		{/if}

		<div class="links">
			<a href="/friends/sharing">時間割の見せ方</a>
			<a href="/friends/blocked">ブロックしている人</a>
		</div>
	</main>

	<BottomNav current="friends" />
</div>

<style>
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 14px 16px 0 16px;
	}

	h1 {
		margin: 0;
		font-family: var(--font-display);
		font-weight: 700;
		font-size: 22px;
	}

	.add {
		height: 40px;
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 0 14px 0 10px;
		border: 1px solid var(--line-bold);
		border-radius: 12px;
		background: var(--surface);
		color: var(--ink);
		font-size: 14px;
		font-weight: 700;
		text-decoration: none;
	}

	main {
		display: flex;
		flex-direction: column;
		padding-bottom: 28px;
	}

	.overlay {
		min-height: 60px;
		display: flex;
		align-items: center;
		gap: 12px;
		margin: 14px 16px 0;
		padding: 8px 14px;
		border: 1px solid var(--line);
		border-radius: 14px;
		background: var(--surface);
		color: var(--ink);
		text-decoration: none;
	}

	.person {
		min-height: 60px;
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 6px 8px 6px 12px;
		color: var(--ink);
		text-decoration: none;
	}

	a.person {
		padding-right: 14px;
	}

	.person > :global(.icon) {
		color: var(--ink-sub);
	}

	.text {
		min-width: 0;
		flex-grow: 1;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.name {
		font-size: 15px;
		font-weight: 700;
		overflow-wrap: anywhere;
	}

	.sub {
		font-size: 12px;
		color: var(--ink-sub);
	}

	.requests {
		color: var(--accent-text);
		font-weight: 700;
	}

	.tabs {
		padding: 16px 16px 0;
	}

	.group {
		display: flex;
		align-items: center;
		padding-right: 12px;
	}

	.group .person {
		flex-grow: 1;
		min-width: 0;
		min-height: 68px;
		box-sizing: border-box;
		gap: 12px;
		padding-right: 8px;
	}

	.lay {
		box-sizing: border-box;
		display: inline-flex;
		align-items: center;
		flex-shrink: 0;
		gap: 6px;
		text-decoration: none;
	}

	.small {
		flex: none;
		white-space: nowrap;
		height: 36px;
		padding: 0 14px;
		border: 1px solid var(--line-bold);
		border-radius: 10px;
		background: var(--surface);
		color: var(--ink);
		font-family: inherit;
		font-size: 13px;
		font-weight: 700;
		cursor: pointer;
	}

	.small.primary {
		border-color: var(--ink);
		background: var(--ink);
		color: var(--surface);
	}

	.icon-only {
		width: 40px;
		height: 40px;
		display: flex;
		align-items: center;
		justify-content: center;
		border: none;
		border-radius: 10px;
		background: none;
		color: var(--ink-sub);
		cursor: pointer;
	}

	.empty {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 16px;
		border: 1px dashed var(--line-strong);
		border-radius: 14px;
	}

	.empty p {
		margin: 0;
		font-size: 13px;
		line-height: 1.7;
		color: var(--ink-soft);
	}

	.links {
		align-self: center;
		display: flex;
		gap: 8px;
		margin-top: 22px;
	}

	.links a {
		padding: 10px;
		color: var(--ink-sub);
		font-size: 13px;
	}
</style>
