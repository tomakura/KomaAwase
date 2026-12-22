<script lang="ts">
	import { enhance } from '$app/forms';
	import PageHeader from '$lib/components/PageHeader.svelte';
	import { verifyHref } from '$lib/verify-prompt';

	let { data, form } = $props();
	let sending = $state(false);
</script>

<svelte:head>
	<title>この大学の対応を申請 · コマあわせ</title>
</svelte:head>

<div class="ui-page">
	<PageHeader title="この大学の対応を申請" back={data.from} />

	{#if data.university.supported}
		<div class="body">
			<p>{data.university.name}は在籍確認に対応しています。</p>
			<a class="btn btn-primary" href={verifyHref(data.from)}>在籍確認する</a>
		</div>
	{:else if form?.sent}
		<div class="body">
			<p class="thanks" role="status">申請を送りました。</p>
			<p class="ui-note">運営が確認して対応すると、在籍確認ができるようになります。結果は「不具合・要望を送る」の「送ったもの」でお知らせします。</p>
			<a class="btn" href={data.from}>戻る</a>
		</div>
	{:else}
		<form
			class="body"
			method="POST"
			use:enhance={() => {
				sending = true;
				return async ({ update }) => {
					await update({ reset: false });
					sending = false;
				};
			}}
		>
			<p class="lead">
				{data.university.name}は、まだ在籍確認に対応していません。対応すると、在籍確認をした人どうしで授業のデータを共有でき、スクリーンショットからの読み込みも使えるようになります。
			</p>
			<input type="hidden" name="university" value={data.university.name} />
			<label class="field">
				大学のメールアドレスの@から後ろ
				<input
					name="domain"
					required
					maxlength="100"
					inputmode="email"
					autocapitalize="off"
					autocomplete="off"
					spellcheck="false"
					placeholder="mail.example.ac.jp"
				/>
			</label>
			<p class="ui-note">大学から配られたメールアドレスのものを入れてください。在籍確認では、このアドレスに確認のメールを送ります。</p>
			<label class="field">
				ひとこと（任意）
				<textarea name="note" rows="4" maxlength={data.noteMax}></textarea>
			</label>
			<p class="ui-note">申請は「不具合・要望」として、登録しているメールアドレスと一緒に運営に届きます。申請は1つの大学につき1回までです。</p>
			{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}
			<button class="btn btn-primary" type="submit" disabled={sending}>申請する</button>
		</form>
	{/if}
</div>

<style>
	.body {
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 6px 16px 0;
	}

	.body > p:not(.ui-note):not(.error) {
		margin: 0;
		font-size: 14px;
		line-height: 1.7;
	}

	textarea {
		box-sizing: border-box;
		padding: 10px 12px;
		border: 1px solid var(--line-strong);
		border-radius: 12px;
		background: var(--surface);
		color: var(--ink);
		font-family: inherit;
		font-size: 16px;
		line-height: 1.6;
		resize: vertical;
	}
</style>
