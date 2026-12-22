<script lang="ts" generics="T extends string">
	// A row of buttons where one is chosen, like the term tabs.
	let {
		options,
		value = $bindable(),
		label,
		name,
		badges,
		onchange
	}: {
		options: readonly { id: T; label: string }[];
		value: T | null;
		label: string;
		name?: string;
		/** Things waiting for an answer under an option, as a number beside its label */
		badges?: Partial<Record<T, number>>;
		onchange?: (value: T) => void;
	} = $props();
</script>

<div class="segmented" role="group" aria-label={label}>
	{#each options as option (option.id)}
		<button
			type="button"
			aria-pressed={value === option.id}
			onclick={() => {
				value = option.id;
				onchange?.(option.id);
			}}>{option.label}{#if badges?.[option.id]}<span class="badge" aria-label="申請{badges[option.id]}件">{badges[option.id]}</span>{/if}</button
		>
	{/each}
</div>
{#if name}<input type="hidden" {name} value={value ?? ''} />{/if}

<style>
	.segmented {
		display: flex;
		gap: 4px;
		padding: 3px;
		border-radius: 12px;
		background: var(--slot);
	}

	button {
		flex: 1 1 0;
		min-width: 0;
		height: 38px;
		padding: 0 4px;
		border: none;
		border-radius: 9px;
		background: transparent;
		color: var(--ink-sub);
		font-family: inherit;
		font-size: 13px;
		cursor: pointer;
	}

	.badge {
		display: inline-block;
		min-width: 18px;
		height: 18px;
		box-sizing: border-box;
		margin-left: 6px;
		padding: 0 5px;
		border-radius: 9px;
		background: var(--accent-text);
		color: var(--bg);
		font-size: 11px;
		font-weight: 700;
		line-height: 18px;
		text-align: center;
	}

	button[aria-pressed='true'] {
		background: var(--surface);
		color: var(--ink);
		font-weight: 700;
		box-shadow: 0 1px 0 var(--line-strong);
	}
</style>
