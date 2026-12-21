<script lang="ts">
	import { enhance } from '$app/forms';
	import IconFields from '$lib/components/IconFields.svelte';
	import PageHeader from '$lib/components/PageHeader.svelte';
	import UserIcon from '$lib/components/UserIcon.svelte';
	import { groupIcon, iconOf } from '$lib/icons';

	let { form } = $props();

	let name = $state('');
	// The icon is the name's first character until it is chosen
	let choosing = $state(false);
	let text = $state('');
	let color = $state('');
	let fields = $state<IconFields>();
	const icon = $derived(
		groupIcon({ id: 'new', name, icon: choosing ? { color, text: text.trim() } : null })
	);

	function choose() {
		({ text, color } = iconOf(icon));
		choosing = true;
	}
</script>

<svelte:head>
	<title>グループを作る · コマあわせ</title>
</svelte:head>

<div class="ui-page">
	<PageHeader title="グループを作る" back="/friends?tab=groups" />
	<form
		method="POST"
		use:enhance={({ formData, cancel }) => {
			if (fields && !fields.prepare(formData)) return cancel();
			// What was typed stays when it can't be made
			return async ({ update }) => update({ reset: false });
		}}
	>
		<div class="icon">
			<UserIcon user={icon} size={88} />
			{#if !choosing}<button class="small" type="button" onclick={choose}>アイコンを変える</button>{/if}
		</div>
		<label class="field">
			グループの名前
			<input name="name" bind:value={name} maxlength="30" placeholder="写真部、〇〇ゼミ など" autocomplete="off" required />
		</label>
		{#if choosing}
			<div class="fields"><IconFields bind:this={fields} bind:text bind:color group /></div>
		{/if}
		<p class="ui-note">
			作ったら招待リンクをメンバーに送ります。参加した人は、このグループへの時間割の見せ方を自分で選べます。
		</p>
		{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}
		<button class="btn btn-primary" type="submit">作る</button>
	</form>
</div>

<style>
	form {
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 6px 16px 0;
	}

	.icon {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 12px;
	}

	.small {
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

	/* The icon's fields have the page's side padding of their own */
	.fields {
		margin: 0 -16px;
	}
</style>
