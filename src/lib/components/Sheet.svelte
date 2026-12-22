<script lang="ts">
	import type { Snippet } from 'svelte';
	import { still } from '$lib/motion';
	import { swipeDown } from '$lib/swipe';

	// A sheet that slides up from the bottom, on the native <dialog> so focus and Escape work.
	let {
		open = $bindable(false),
		title,
		onclose,
		aside,
		top,
		children
	}: {
		open?: boolean;
		title: string;
		onclose?: () => void;
		/** Beside the title */
		aside?: Snippet;
		/** Under the title; it and the title then stay in place while the rest scrolls */
		top?: Snippet;
		children: Snippet;
	} = $props();

	let dialog = $state<HTMLDialogElement>();
	let closing = $state(false);

	// Slides down first, as it slid up (a pull down has already moved it away: see swipeDown)
	function dismiss() {
		if (!dialog?.open || closing) return;
		if (still()) return dialog.close();
		closing = true;
		setTimeout(() => {
			closing = false;
			dialog?.close();
		}, 200);
	}

	$effect(() => {
		if (!dialog) return;
		if (open && !dialog.open) dialog.showModal();
		if (!open && dialog.open) dismiss();
	});
</script>

<dialog
	bind:this={dialog}
	class:closing
	use:swipeDown={() => dialog?.close()}
	aria-label={title}
	oncancel={(e) => {
		// Escape
		e.preventDefault();
		dismiss();
	}}
	onclose={() => {
		open = false;
		onclose?.();
	}}
	onclick={(e) => {
		// A tap on the backdrop closes it.
		if (e.target === dialog) dismiss();
	}}
>
	<div class="sheet">
		<div class="head" class:stuck={!!top}>
			<div class="grabber"><span></span></div>
			<div class="title">
				<!-- A sheet with a field at the top opens on its title, or the keyboard would come up at once -->
				<!-- svelte-ignore a11y_autofocus, a11y_no_noninteractive_tabindex -->
				<h2 tabindex={top ? -1 : undefined} autofocus={!!top}>{title}</h2>
				{@render aside?.()}
			</div>
			{@render top?.()}
		</div>
		{@render children()}
	</div>
</dialog>

<style>
	dialog {
		width: 100%;
		max-width: 480px;
		max-height: 88svh;
		margin: auto auto 0;
		padding: 0;
		border: none;
		border-radius: 22px 22px 0 0;
		background: var(--bg);
		color: var(--ink);
	}

	dialog::backdrop {
		background: color-mix(in srgb, var(--scrim), transparent 30%);
	}

	.sheet {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 0 16px calc(24px + env(safe-area-inset-bottom));
	}

	.head {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.head.stuck {
		position: sticky;
		top: 0;
		z-index: 1;
		margin: 0 -16px;
		padding: 0 16px 8px;
		background: var(--bg);
	}

	.title {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}

	.grabber {
		display: flex;
		justify-content: center;
		padding: 8px 0 0;
	}

	.grabber span {
		width: 40px;
		height: 5px;
		border-radius: 3px;
		background: var(--line-strong);
	}

	h2 {
		margin: 0;
		outline: none;
		font-family: var(--font-display);
		font-weight: 700;
		font-size: 18px;
	}

	@media (prefers-reduced-motion: no-preference) {
		dialog[open] {
			animation: up 0.24s cubic-bezier(0.2, 0.8, 0.2, 1);
		}

		dialog[open]::backdrop {
			animation: fade 0.24s ease-out;
		}

		dialog.closing {
			animation: down 0.2s cubic-bezier(0.4, 0, 1, 1) forwards;
		}

		dialog.closing::backdrop {
			animation: fade-out 0.2s ease-in forwards;
		}

		@keyframes fade-out {
			to {
				opacity: 0;
			}
		}

		@keyframes down {
			to {
				transform: translateY(100%);
			}
		}

		@keyframes fade {
			from {
				opacity: 0;
			}
		}

		@keyframes up {
			from {
				transform: translateY(100%);
			}
		}
	}
</style>
