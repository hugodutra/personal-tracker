<script lang="ts">
	import { APP_MOTTO, APP_NAME } from '#lib/app.ts';
</script>

<svelte:head>
	<title>{APP_NAME}</title>
</svelte:head>

<main class="shell">
	<section class="card" aria-labelledby="shell-eyebrow">
		<p id="shell-eyebrow" class="eyebrow">Personal logbook</p>
		<h1 id="app-title" class="title">{APP_NAME}</h1>
		<p class="motto">{APP_MOTTO}</p>
		<p class="status">
			<span class="badge mono-num">Phase 2</span>
			<span>
				Repository bootstrap ready. Local-first storage and tracking arrive in upcoming phases.
			</span>
		</p>
	</section>
</main>

<style lang="scss">
	@use '../styles/variables' as *;

	.shell {
		min-height: 100dvh;
		display: grid;
		place-items: center;
		padding: var(--space-page-margin);
	}

	.card {
		width: 100%;
		max-width: 520px;
		padding: var(--space-gutter-xl);
		background-color: var(--color-surface-container-lowest);
		border: 1px solid var(--color-outline-variant);
		border-radius: var(--radius-xl);
		box-shadow: var(--shadow-card);
		display: grid;
		gap: var(--space-gutter-md);
	}

	.eyebrow {
		font-family: var(--font-label);
		font-size: var(--text-label-md-size);
		font-weight: var(--text-label-md-weight);
		line-height: var(--text-label-md-leading);
		letter-spacing: var(--text-label-md-tracking);
		color: var(--color-primary);
	}

	.title {
		font-family: var(--font-display);
		font-size: var(--text-display-lg-mobile-size);
		font-weight: var(--text-display-lg-mobile-weight);
		line-height: var(--text-display-lg-mobile-leading);
		letter-spacing: var(--text-display-lg-mobile-tracking);
		color: var(--color-on-surface);

		@media (min-width: $bp-tablet) {
			font-size: var(--text-display-lg-size);
			line-height: var(--text-display-lg-leading);
			letter-spacing: var(--text-display-lg-tracking);
		}
	}

	.motto {
		font-size: var(--text-body-lg-size);
		line-height: var(--text-body-lg-leading);
		color: var(--color-on-surface-variant);
	}

	.status {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-gutter-sm);
		padding-top: var(--space-gutter-sm);
		border-top: 1px solid var(--color-outline-variant);
		font-size: var(--text-body-md-size);
		line-height: var(--text-body-md-leading);
		color: var(--color-on-surface-variant);
	}

	.badge {
		display: inline-flex;
		align-items: center;
		padding: var(--space-gutter-xs) var(--space-gutter-sm);
		border-radius: var(--radius-full);
		background-color: var(--color-surface-variant);
		color: var(--color-primary);
		font-size: var(--text-mono-sm-size);
		line-height: var(--text-mono-sm-leading);
	}
</style>
