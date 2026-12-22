<script lang="ts">
	import { slide } from 'svelte/transition';
	import { enhance } from '$app/forms';
	import PageHeader from '$lib/components/PageHeader.svelte';
	import { ask } from '$lib/confirm.svelte';
	import { motion } from '$lib/motion';
	import { monthDay, tokyoTime } from '$lib/time';

	let { data, form } = $props();

	const day = (ms: number | null) => (ms ? monthDay(tokyoTime(ms).date) : null);
</script>

<svelte:head>
	<title>ウィジェットとの連携 · コマあわせ</title>
</svelte:head>

<div class="ui-page">
	<PageHeader title="ウィジェットとの連携" back="/more" />
	<div class="body">
		<p class="ui-note">ホーム画面のウィジェットに、今日の授業と教室を表示します。ウィジェットに出ている8桁の数字を入れてください。</p>
		<form class="link" method="POST" action="?/link" use:enhance>
			<label class="field">
				連携コード
				<input name="code" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="1234 5678" required />
			</label>
			<button class="btn btn-primary" type="submit">連携する</button>
			{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}
			{#if form?.linked}<p class="ui-note" role="status">連携しました。ウィジェットを更新すると、授業が表示されます。</p>{/if}
		</form>
		<p class="ui-note">自分のウィジェットに出た数字だけを入れてください。ほかの人から送られた数字を入れると、その人に授業と教室が見えます。</p>

		{#if data.widgets.length}
			<h2 class="ui-section-title">連携中のウィジェット</h2>
			<div class="ui-list">
				{#each data.widgets as w (w.id)}
					<div class="widget" transition:slide={motion()}>
						<span class="text">
							<span>{day(w.linkedAt)}に連携</span>
							<span class="sub">{w.lastUsedAt ? `最後に使った日：${day(w.lastUsedAt)}` : 'まだ使われていません'}</span>
						</span>
						<form
							method="POST"
							action="?/unlink"
							use:enhance={async ({ cancel }) => {
								if (!(await ask({ message: 'このウィジェットの連携を解除しますか？', ok: '解除' }))) return cancel();
							}}
						>
							<input type="hidden" name="id" value={w.id} />
							<button class="out" type="submit">解除</button>
						</form>
					</div>
				{/each}
			</div>
		{/if}
	</div>
</div>

<style>
	.body {
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 6px 16px 0;
	}

	.link {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.link input {
		font-size: 20px;
		letter-spacing: 0.1em;
	}

	.widget {
		min-height: 60px;
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 6px 8px 6px 14px;
	}

	.text {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 2px;
		font-size: 15px;
	}

	.sub {
		font-size: 12px;
		color: var(--ink-sub);
	}

	.out {
		min-width: 60px;
		height: 44px;
		border: 1px solid var(--line-bold);
		border-radius: 12px;
		background: var(--surface);
		color: var(--ink);
		font-family: inherit;
		font-size: 14px;
		cursor: pointer;
	}
</style>
