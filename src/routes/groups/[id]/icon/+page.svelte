<script lang="ts">
	import { enhance } from '$app/forms';
	import PageHeader from '$lib/components/PageHeader.svelte';
	import IconFields from '$lib/components/IconFields.svelte';
	import UserIcon from '$lib/components/UserIcon.svelte';
	import { groupIcon, iconOf, isIconText } from '$lib/icons';

	let { data, form } = $props();

	// svelte-ignore state_referenced_locally
	const initial = iconOf(groupIcon(data.group));
	let text = $state(initial.text);
	// svelte-ignore state_referenced_locally
	let color = $state<string>(initial.color);

	const valid = $derived(isIconText(text.trim()));
	const preview = $derived(groupIcon({ ...data.group, icon: { ...data.group.icon, color, text: text.trim() || initial.text } }));

	let fields = $state<IconFields>();
</script>

<svelte:head>
	<title>グループのアイコン · コマあわせ</title>
</svelte:head>

<div class="ui-page">
	<PageHeader title="グループのアイコン" back="/groups/{data.group.id}" />

	<div class="preview">
		<UserIcon user={preview} size={96} />
	</div>
	{#if form?.message}<p class="error top" role="alert">{form.message}</p>{/if}

	<!-- The button sits inside the save form but belongs to this one, so forms aren't nested -->
	<form id="remove-photo" method="POST" action="?/removePhoto" use:enhance hidden></form>

	<form
		method="POST"
		action="?/save"
		use:enhance={({ formData, cancel }) => {
			if (!fields?.prepare(formData)) cancel();
		}}
	>
		<IconFields bind:this={fields} bind:text bind:color group hasPhoto={!!data.group.icon?.photo} removeFormId="remove-photo" />
		<div class="save">
			<button class="btn btn-primary" type="submit" disabled={!valid}>保存する</button>
		</div>
	</form>
</div>

<style>
	.top {
		margin: 0 16px 12px;
	}

	.preview {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 10px;
		padding: 12px 0 4px;
	}

	.save {
		padding: 18px 16px 0;
	}
</style>
