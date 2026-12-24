<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import WatchlistTabs from '#lib/components/WatchlistTabs.svelte';
	import StockPresentation from '#lib/components/StockPresentation.svelte';
	import StockAddForm from '#lib/components/StockAddForm.svelte';
	import InvestmentAllocationControls from '#lib/components/InvestmentAllocationControls.svelte';
	import ResearchDetailDrawer from '#lib/components/ResearchDetailDrawer.svelte';
	import WorkspaceViewSwitch, {
		type WorkspaceView
	} from '#lib/components/WorkspaceViewSwitch.svelte';
	import ResearchDashboard from '#lib/components/ResearchDashboard.svelte';
	import ResearchOverviewControls from '#lib/components/ResearchOverviewControls.svelte';
	import ResearchOverviewPresentation from '#lib/components/ResearchOverviewPresentation.svelte';
	import { APP_VERSION_LABEL } from '#lib/client/appVersion.js';
	import { overviewCountText } from '#lib/client/researchOverview.js';
	import { MAX_COMPANY_NAME_FILTER_LENGTH } from '#lib/client/watchlistFilter.js';
	import { MAX_WATCHLIST_NAME_LENGTH } from '#lib/shared/watchlistName.js';
	import { WatchlistWorkspace } from '#lib/client/watchlistWorkspace.svelte.js';
	import { membershipKey, ResearchWorkspace } from '#lib/client/researchWorkspace.svelte.js';
	import { valuationContextFor } from '#lib/client/researchPresentation.js';
	import {
		createDeferredConfirmation,
		type PendingConfirmation
	} from '#lib/client/deferredConfirmation.js';

	// One WatchlistWorkspace instance per rendered page instance (TASK-044).
	// This MUST stay a component-scoped construction, never a module-level
	// singleton, so reactive state can never leak across SSR requests,
	// concurrent page instances, or tests.
	const workspace = new WatchlistWorkspace();

	// A second, independent per-page-instance workspace for Stock Research
	// (TASK-051). It never touches the WatchlistWorkspace: the page only hands it
	// the active Watchlist's authoritative membership, and Research failures or
	// saves never enter Valuation's `managementBusy`. The confirmation for
	// discarding an unsaved review is, like the Watchlist deletion one, UI-only:
	// an application-owned dialog (TASK-075, `ConfirmDialog`). The workspace asks
	// synchronously; `discard` declines until the user explicitly confirms in the
	// dialog, then re-runs the same guarded action once with approval.
	let pendingDiscard: PendingConfirmation | undefined = $state();
	const discard = createDeferredConfirmation((pending) => (pendingDiscard = pending));
	const research = new ResearchWorkspace({ confirmDiscard: discard.ask });
	const openResearch = discard.guard(research.openDrawer);
	const closeResearch = discard.guard(research.closeDrawer);
	const selectResearchPanel = discard.guard(research.selectPanel);
	const startResearchAppend = discard.guard(research.startAppend);
	const startResearchEdit = discard.guard(research.startEdit);
	const cancelResearchDraft = discard.guard(research.cancelDraft);

	onMount(() => {
		workspace.load();
	});

	// Summaries load when the active Watchlist's authoritative rows become
	// available or their membership changes, never on filter, sort, allocation
	// or Target Price changes: the key only changes with the Watchlist or its
	// stock list.
	const activeMembership = $derived(
		workspace.activeViewStatus === 'loaded' && workspace.activeView
			? {
					watchlistId: workspace.activeView.id,
					symbols: workspace.activeView.stocks.map((stock) => stock.symbol)
				}
			: undefined
	);
	const activeMembershipKey = $derived(membershipKey(activeMembership));

	$effect(() => {
		if (activeMembershipKey !== undefined) {
			untrack(() => research.syncMembership(activeMembership));
		}
	});

	// The Valuation / Research view is page-level UI state: both views show the same active
	// Watchlist, switching makes no request and mutates nothing, and the selected view survives a
	// Watchlist change. Each workspace keeps its own filter and sort across a switch.
	let view: WorkspaceView = $state('valuation');

	// What the Research Overview is derived from: the authoritative membership with the company
	// names it filters by. The overview itself is derived by the Research workspace from this and
	// the summaries it already holds.
	const overviewSource = $derived(
		workspace.activeViewStatus === 'loaded' && workspace.activeView
			? {
					watchlistId: workspace.activeView.id,
					stocks: workspace.activeView.stocks.map((stock) => ({
						symbol: stock.symbol,
						name: stock.name
					}))
				}
			: undefined
	);
	const overview = $derived(overviewSource ? research.overviewFor(overviewSource) : undefined);

	const drawerValuation = $derived(
		research.drawer
			? valuationContextFor(
					workspace.activeView?.stocks,
					research.drawer.symbol,
					workspace.allocationBySymbol
				)
			: undefined
	);

	function indicatorFor(symbol: string) {
		return research.indicatorFor(workspace.activeView?.id, symbol);
	}

	// UI-only adaptation (TASK-044 §58-59): the confirmation dialog itself is
	// presentation, so it stays here rather than in the Workspace, which
	// receives only the already-confirmed intent.
	let pendingDeletion: { watchlistId: string; name: string } | undefined = $state();

	function handleDeleteClick() {
		if (workspace.watchlists.length === 0 || workspace.managementBusy || pendingDeletion) {
			return;
		}

		// TASK-069 (SDI-01): capture the target's immutable ID and name when the
		// dialog opens; the ID, not the mutable active selection, is what is
		// deleted after confirmation.
		const watchlistId = workspace.activeWatchlistId;
		if (!watchlistId) {
			return;
		}
		pendingDeletion = { watchlistId, name: workspace.activeWatchlistName ?? 'this watchlist' };
	}

	// Runs only from the dialog's explicit destructive button; ConfirmDialog has
	// already returned focus to the delete control.
	async function handleDeleteConfirmed() {
		const target = pendingDeletion;
		pendingDeletion = undefined;
		if (!target) {
			return;
		}
		const deleteControl =
			document.activeElement instanceof HTMLElement ? document.activeElement : null;

		await workspace.deleteWatchlist(target.watchlistId);
		await tick();

		// Failed: back to the delete control next to the unchanged Watchlist.
		// Deleted: to the now active tab or, with none left, the name input.
		if (workspace.deleteError && deleteControl?.isConnected) {
			deleteControl.focus();
		} else if (!workspace.deleteError) {
			(
				document.querySelector<HTMLElement>(
					'[role="tablist"][aria-label="Watchlists"] [role="tab"][aria-selected="true"]'
				) ?? document.getElementById('new-watchlist-name')
			)?.focus();
		}
	}
</script>

<div class="page">
	<header class="header">
		<h1 id="page-heading" tabindex="-1">Watchlist</h1>
	</header>

	<!--
		The single main landmark (TASK-075): everything below the banner header, in every loading,
		empty, populated and error state. An unstyled block, so it adds no layout of its own. The
		modal Research dialog stays outside it.
	-->
	<main>
		{#if research.notices.length > 0}
			<div class="research-notices" role="region" aria-label="Research notifications">
				{#each research.notices as notice (notice.id)}
					<p
						class="status research-notice notice-{notice.kind}"
						role={notice.kind === 'error' ? 'alert' : 'status'}
					>
						<span>{notice.message}</span>
						<button
							type="button"
							class="btn btn-compact"
							aria-label="Dismiss notification"
							onclick={() => research.dismissNotice(notice.id)}>Dismiss</button
						>
					</p>
				{/each}
			</div>
		{/if}

		{#if workspace.metadataStatus === 'loading'}
			<p class="status">Loading watchlists…</p>
		{:else if workspace.metadataStatus === 'error'}
			<p class="status status-error" role="alert">
				{workspace.metadataError?.message ?? 'Failed to load watchlists.'}
			</p>
		{:else}
			<!--
			Consolidated watchlist bar (TASK-034 §16, §21): tabs and Watchlist
			creation share one compact row instead of separate full-width rows.
			Per-tab deletion is now owned by WatchlistTabs itself (adjacent to the
			active tab), so there is no separate standalone delete button here.
		-->
			<section class="watchlist-bar" aria-label="Watchlist management">
				<div class="tabs-wrapper">
					{#if workspace.watchlists.length > 0}
						<WatchlistTabs
							watchlists={workspace.watchlists}
							activeWatchlistId={workspace.activeWatchlistId}
							disabled={workspace.managementBusy}
							deleteBusy={workspace.deleteStatus === 'deleting'}
							onSelect={workspace.selectWatchlist}
							onDeleteActive={handleDeleteClick}
						/>
					{/if}
				</div>

				<form
					class="create-form"
					onsubmit={(event) => {
						event.preventDefault();
						workspace.createWatchlist();
					}}
				>
					<label class="sr-only" for="new-watchlist-name">Watchlist name</label>
					<input
						id="new-watchlist-name"
						class="field-input create-input"
						type="text"
						placeholder="New watchlist name"
						maxlength={MAX_WATCHLIST_NAME_LENGTH}
						bind:value={workspace.newWatchlistName}
						disabled={workspace.managementBusy}
						autocomplete="off"
					/>
					<button
						type="submit"
						class="btn btn-primary"
						aria-label="Add watchlist"
						aria-busy={workspace.createStatus === 'creating'}
						disabled={workspace.createDisabled}
					>
						+
					</button>
				</form>
			</section>

			{#if workspace.createError}
				<p class="status status-error" role="alert">
					Couldn't create watchlist: {workspace.createError.message}
				</p>
			{/if}

			{#if workspace.deleteError}
				<p class="status status-error" role="alert">
					Couldn't delete watchlist: {workspace.deleteError.message}
				</p>
			{/if}

			{#if workspace.tabSwitchError}
				<p class="status status-error" role="alert">
					Couldn't switch watchlist: {workspace.tabSwitchError.message}
				</p>
			{/if}

			{#if workspace.watchlists.length > 0 && workspace.activeWatchlistId}
				<WorkspaceViewSwitch value={view} onChange={(next) => (view = next)} />
			{/if}
		{/if}

		{#if workspace.watchlists.length === 0}
			<p class="status empty-state">No watchlist has been created yet.</p>
		{:else}
			<div class="content">
				{#if workspace.activeWatchlistId && view === 'valuation'}
					<!--
					Compact primary workspace toolbar (TASK-034 §21-38): stock
					mutation, table presentation, and allocation form three logical
					groups within one flex row that wraps as space runs out. The
					presentation/allocation groups only appear once stocks exist —
					filtering/allocating an empty watchlist is meaningless, and the
					lone stock-add control remains available to add the first stock.
				-->
					<div class="workspace-toolbar">
						<StockAddForm
							value={workspace.newStockSymbol}
							disabled={workspace.managementBusy}
							busy={workspace.stockMutationBusy}
							onInput={(value) => (workspace.newStockSymbol = value)}
							onAdd={workspace.addStock}
						/>

						{#if workspace.activeViewStatus === 'loaded' && workspace.activeView && workspace.activeView.stocks.length > 0}
							<div class="toolbar-group filter-group">
								<label class="sr-only" for="company-name-filter"> Filter by company name </label>
								<input
									id="company-name-filter"
									class="field-input filter-input"
									type="text"
									placeholder="Filter by company name"
									maxlength={MAX_COMPANY_NAME_FILTER_LENGTH}
									bind:value={workspace.companyNameFilter}
									autocomplete="off"
								/>
							</div>

							<InvestmentAllocationControls
								value={workspace.totalSavingsInput}
								disabled={workspace.managementBusy}
								busy={workspace.allocationBusy}
								inputInvalid={workspace.allocationInputError !== undefined}
								hasFeedback={workspace.allocationInputError !== undefined ||
									workspace.allocationError !== undefined}
								result={workspace.investmentAllocation}
								onInput={(value) => (workspace.totalSavingsInput = value)}
								onCalculate={workspace.calculateAllocation}
							/>
						{/if}
					</div>

					{#if workspace.stockSymbolValidationError}
						<p class="status status-error" role="alert">{workspace.stockSymbolValidationError}</p>
					{:else if workspace.stockMutationError}
						<p class="status status-error" role="alert">{workspace.stockMutationError.message}</p>
					{/if}

					{#if workspace.allocationInputError}
						<p id="allocation-feedback" class="status status-error" role="alert">
							{workspace.allocationInputError}
						</p>
					{:else if workspace.allocationError}
						<p id="allocation-feedback" class="status status-error" role="alert">
							{workspace.allocationError.message}
						</p>
					{/if}
				{/if}

				{#if workspace.activeViewStatus === 'loading'}
					<p class="status">Loading watchlist…</p>
				{:else if workspace.activeViewStatus === 'error'}
					<p class="status status-error" role="alert">
						{workspace.activeViewError?.message ?? 'Failed to load watchlist.'}
					</p>
				{:else if workspace.activeViewStatus === 'loaded' && workspace.activeView && view === 'research'}
					{#if overview}
						<ResearchDashboard
							counts={overview.counts}
							selected={overview.filters.statusFilter}
							summaryStatus={overview.summaryStatus}
							membershipTruncated={overview.membershipTruncated}
							onToggle={research.toggleOverviewStatus}
							onRetry={research.retrySummaries}
						/>

						{#if overview.counts.total === 0}
							<p class="status empty-state">This watchlist is empty.</p>
						{:else}
							<ResearchOverviewControls
								filters={overview.filters}
								counts={overview.counts}
								filtered={overview.filtered}
								onNameFilter={research.setOverviewNameFilter}
								onStatusFilter={research.setOverviewStatusFilter}
								onClear={research.clearOverviewFilters}
							/>

							{#if overview.rows.length === 0}
								<p class="status filtered-empty">No stocks match the current filters.</p>
							{:else}
								<ResearchOverviewPresentation
									rows={overview.rows}
									sort={overview.sort}
									onSort={research.changeOverviewSort}
									onOpenResearch={openResearch}
								/>
							{/if}

							<p class="count">
								{overviewCountText(overview.counts.total, overview.rows.length, overview.filtered)}
							</p>
						{/if}
					{/if}
				{:else if workspace.activeViewStatus === 'loaded' && workspace.activeView}
					{#each workspace.activeView.warnings as warning (warning.code)}
						<p class="status status-warning" role="status">{warning.message}</p>
					{/each}

					{#if research.summaryStatus === 'unavailable'}
						<p class="status status-warning research-status" role="status">
							<span>Research status could not be loaded. Valuation is not affected.</span>
							<button type="button" class="btn btn-compact" onclick={research.retrySummaries}
								>Retry</button
							>
						</p>
					{:else if research.summaryStatus === 'loaded' && research.membershipTruncated}
						<p class="status research-status" role="status">
							Research status is only loaded for the first 1,000 stocks of this watchlist; the
							others show “Research not loaded”.
						</p>
					{/if}

					{#if workspace.activeView.stocks.length === 0}
						<p class="status empty-state">This watchlist is empty.</p>
					{:else if workspace.filteredStocks.length === 0}
						<p class="status filtered-empty">No stocks match the current filter.</p>
					{:else}
						<StockPresentation
							stocks={workspace.visibleStocks}
							sort={workspace.sort}
							busy={workspace.managementBusy}
							allocationBySymbol={workspace.allocationBySymbol}
							onSort={workspace.changeSort}
							onRemove={workspace.removeStock}
							onSaveTargetPrice={workspace.saveTargetPrice}
							onClearTargetPrice={workspace.clearTargetPrice}
							researchIndicatorFor={indicatorFor}
							onOpenResearch={openResearch}
						/>
					{/if}

					{#if workspace.activeView.stocks.length > 0}
						<p class="count">{workspace.stockCountText}</p>
					{/if}
				{/if}
			</div>
		{/if}
	</main>

	<!--
		Application version (TASK-079): the build-time package version as plain, non-interactive
		text. Part of the page shell, so it is present in every loading, empty, error and populated
		state and in both views. It is outside `main` (the contentinfo landmark), and a normal
		in-flow block: no fixed or sticky region, no tab stop.
	-->
	<footer class="app-footer">
		<p class="app-version">
			<span class="sr-only">Application version</span>
			<span>{APP_VERSION_LABEL}</span>
		</p>
	</footer>
</div>

{#if research.drawer}
	<ResearchDetailDrawer
		drawer={research.drawer}
		indicator={indicatorFor(research.drawer.storedSymbol)}
		valuation={drawerValuation}
		form={research.formView}
		history={research.historyView}
		onClose={closeResearch}
		suspended={pendingDiscard !== undefined}
		onReload={research.reloadDetail}
		onAddReview={startResearchAppend}
		onEditReview={startResearchEdit}
		onFormChange={research.updateDraft}
		onSave={research.saveDraft}
		onCancelForm={cancelResearchDraft}
		onRetrySave={research.retrySave}
		onAbandonSave={research.abandonSave}
		onRebase={research.rebaseDraft}
		onSelectPanel={selectResearchPanel}
		onLoadMoreHistory={research.loadMoreHistory}
		onReloadHistory={research.reloadHistory}
	/>
{/if}

<!--
	Destructive confirmations (TASK-075): application-owned modal dialogs, mounted only while a
	confirmation is pending. The discard dialog opens above the Research dialog; the topmost
	modal owns focus and Escape.
-->
{#if pendingDeletion}
	<ConfirmDialog
		title="Delete watchlist?"
		description={`Watchlist "${pendingDeletion.name}" will be deleted. This cannot be undone.`}
		confirmLabel="Delete watchlist"
		cancelLabel="Cancel"
		onConfirm={handleDeleteConfirmed}
		onCancel={() => (pendingDeletion = undefined)}
	/>
{/if}

{#if pendingDiscard}
	<ConfirmDialog
		title={pendingDiscard.message}
		description="Your changes to this review have not been saved and will be lost."
		confirmLabel="Discard review"
		cancelLabel="Keep editing"
		onConfirm={pendingDiscard.confirm}
		onCancel={pendingDiscard.cancel}
	/>
{/if}

<style>
	.page {
		width: min(calc(100% - 2rem), 1600px);
		margin-inline: auto;
		padding-block: 1rem 2rem;
	}

	.header {
		margin-bottom: 0.75rem;
	}

	h1 {
		font-size: 1.5rem;
		font-weight: 700;
		margin: 0;
	}

	.content {
		margin-top: 0.75rem;
	}

	.watchlist-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
		padding-bottom: 0.75rem;
		margin-bottom: 0.75rem;
		border-bottom: 1px solid var(--color-border-subtle);
	}

	.tabs-wrapper {
		flex: 1 1 16rem;
		min-width: 0;
	}

	.create-form {
		display: flex;
		flex-wrap: nowrap;
		align-items: center;
		gap: 0.5rem;
		flex: 0 0 auto;
	}

	.create-input {
		width: 12rem;
		max-width: 14rem;
	}

	.status {
		color: var(--color-text-muted);
	}

	/* Compact primary workspace toolbar (TASK-034 §21-23): three logical
	   groups (stock mutation, table presentation, allocation) separated by
	   spacing rather than borders, wrapping as a whole per group so mobile
	   stacks each group on its own line. */
	.workspace-toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.6rem 1.5rem;
		padding: 0.5rem 0;
		margin-bottom: 0.4rem;
	}

	/* `.toolbar-group` itself is shared, global vocabulary (moved to
	   `app.css` by TASK-042) so StockAddForm/InvestmentAllocationControls can
	   use it across their own component boundary; only the inline
	   company-name filter group's own sizing stays page-level here. */
	.filter-group {
		flex: 1 1 17.5rem;
	}

	.filter-input {
		width: 100%;
		min-width: 17.5rem;
		max-width: 25rem;
	}

	.research-notices {
		display: grid;
		gap: 0.25rem;
		margin-bottom: 0.5rem;
	}

	.research-notice,
	.research-status {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 0.75rem;
	}

	.research-notice {
		padding: 0.4rem 0.6rem;
		border: 1px solid var(--color-border-subtle);
		border-left: 3px solid var(--color-thesis-intact);
		border-radius: var(--radius);
		background: #f4faf9;
	}

	.research-notice.notice-error {
		border-left-color: var(--color-danger);
		background: var(--color-danger-bg);
		color: var(--color-danger);
		font-weight: 600;
	}

	.research-notice.notice-info {
		border-left-color: var(--color-primary);
		background: #f3f7fc;
	}

	.app-footer {
		margin-top: 1.5rem;
		text-align: right;
	}

	.app-version {
		margin: 0;
		color: var(--color-text-muted);
		font-size: 0.8rem;
		overflow-wrap: anywhere;
	}

	.count {
		margin-top: 0.5rem;
		color: var(--color-text-muted);
		font-size: 0.9rem;
	}
</style>
