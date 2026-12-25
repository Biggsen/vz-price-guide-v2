<script setup>
import { computed, ref, watch, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import ItemTable from '../components/ItemTable.vue'
import ExportModal from '../components/ExportModal.vue'
import SettingsModal from '../components/SettingsModal.vue'
import BaseButton from '../components/BaseButton.vue'
import SearchBar from '../components/SearchBar.vue'
import CategoryFilters from '../components/CategoryFilters.vue'
import ViewControls from '../components/ViewControls.vue'
import LoadingState from '../components/LoadingState.vue'
import { enabledCategories, versions, baseEnabledVersions } from '../constants.js'
import { STORAGE_KEYS } from '../constants/homepage.js'
import { getActiveHomepageBanner } from '../constants/homepageBanners.js'
import { useAdmin } from '../utils/admin.js'
import { useEconomyConfig } from '../composables/useEconomyConfig.js'
import { useFilters } from '../composables/useFilters.js'
import { useItems } from '../composables/useItems.js'
import { getImageUrl } from '../utils/image.js'
import { trackHomepageInteraction, trackSearch } from '../utils/analytics.js'
import { countSearchTerms, processSearchTerms } from '../utils/search.js'
import { RocketLaunchIcon, DocumentArrowDownIcon } from '@heroicons/vue/24/solid'
import { Cog6ToothIcon, ArrowDownTrayIcon, ArrowUpIcon } from '@heroicons/vue/24/outline'

const route = useRoute()
const { user, canEditItems } = useAdmin()

// Computed property for enabled versions based on user type
const enabledVersions = computed(() => {
	try {
		// Admin users can access all versions (but only if admin status is fully loaded)
		if (user.value?.email && canEditItems.value === true) {
			return [...versions]
		}
		// Regular users only get base enabled versions
		return [...baseEnabledVersions] // Return a copy to avoid mutations
	} catch (error) {
		// Fallback to base enabled versions if anything goes wrong
		console.warn('Error in enabledVersions computed:', error)
		return [...baseEnabledVersions]
	}
})

// Initialize composables
const filters = useFilters(enabledVersions)
const items = useItems(filters.selectedVersion, filters.visibleCategories, filters.searchQuery)
const economyConfigComposable = useEconomyConfig(filters.selectedVersion)

// Shared hover panel state - only one recipe panel can be open at a time across all ItemTables
const openHoverPanel = ref(null) // Track which item has hover panel open (item.id)

// Feature flags
const showExportFeature = ref(true) // Set to true to enable export functionality
const disableAlert = ref(false) // Set to true to disable all alerts regardless of showAlert state

// Feature announcement (see homepageBanners.js — enable one banner at a time)
const activeFeatureBanner = getActiveHomepageBanner()
const featureAnnouncementStorageKey =
	activeFeatureBanner?.dismissStorageKey ?? STORAGE_KEYS.FEATURE_ANNOUNCEMENT_DISMISSED
const showFeatureAnnouncement = ref(Boolean(activeFeatureBanner))
const featureBannerIcons = {
	rocket: RocketLaunchIcon,
	'document-arrow-down': DocumentArrowDownIcon
}
const featureBannerIcon = featureBannerIcons[activeFeatureBanner?.icon] ?? RocketLaunchIcon

function dismissFeatureAnnouncement() {
	showFeatureAnnouncement.value = false
	localStorage.setItem(featureAnnouncementStorageKey, 'true')
}

// Functions to manage shared hover panel state
function toggleHoverPanel(itemId) {
	if (openHoverPanel.value === itemId) {
		openHoverPanel.value = null
	} else {
		openHoverPanel.value = itemId
	}
}

function closeHoverPanel() {
	openHoverPanel.value = null
}

// Modal states
const showExportModal = ref(false)
const showSettingsModal = ref(false)
const donationCancelled = ref(false)

function getHomepageAnalyticsContext() {
	return {
		page_path: route.path,
		selected_version: selectedVersion.value,
		view_mode: viewMode.value,
		layout: layout.value
	}
}

// Alias composable values for easier template access
const {
	searchQuery,
	visibleCategories,
	selectedVersion,
	toggleCategory,
	clearAllCategories,
	resetFilters
} = filters

const {
	isLoading,
	allItemsForCounts,
	allVisibleItems,
	categoryCounts: totalCategoryCounts,
	allCategoriesWithSearch,
	filteredGroupedItems,
	totalItemCount
} = items

const {
	priceMultiplier,
	sellMargin,
	roundToWhole,
	showStackSize,
	showFullNumbers,
	viewMode,
	layout,
	economyConfig,
	currencyType,
	diamondItemId,
	craftingCostEnabled,
	smeltingCostEnabled,
	craftingCost,
	smeltingCost,
	resetPricingToDefaults
} = economyConfigComposable

const modifiedPricingChips = computed(() => {
	const chips = []
	if (Number(priceMultiplier.value) !== 1) {
		chips.push(`Buy ×${priceMultiplier.value}`)
	}
	if (Number(sellMargin.value) !== 0.3) {
		chips.push(`Sell ${Math.round(Number(sellMargin.value) * 100)}%`)
	}
	if (craftingCostEnabled.value) {
		chips.push(`Crafting +${craftingCost.value}`)
	}
	if (smeltingCostEnabled.value) {
		chips.push(`Smelting +${smeltingCost.value}`)
	}
	if (roundToWhole.value) {
		chips.push('Round to whole')
	}
	if (currencyType.value === 'diamond') {
		chips.push('Diamond')
	}
	return chips
})

const hasModifiedPricing = computed(() => modifiedPricingChips.value.length > 0)

function handleResetModifiedPricing() {
	resetPricingToDefaults()
	trackHomepageInteraction('modified_pricing_reset', getHomepageAnalyticsContext())
}

// Find diamond item for currency indicator
const diamondItem = computed(() => {
	if (!diamondItemId.value || !allItemsForCounts.value || allItemsForCounts.value.length === 0) {
		// Fallback: try to find by material_id 'diamond'
		return allItemsForCounts.value?.find((item) => item.material_id === 'diamond') || null
	}
	return (
		allItemsForCounts.value?.find(
			(item) => item.id === diamondItemId.value || item.material_id === 'diamond'
		) || null
	)
})

// Check if we're in diamond currency mode
const isDiamondCurrency = computed(
	() => currencyType.value === 'diamond' && diamondItem.value !== null
)

const showCategoryFilters = ref(false) // Hidden by default on mobile

// Back to top button state
const showBackToTop = ref(false)

function scrollToTop() {
	window.scrollTo({ top: 0, behavior: 'smooth' })
}

function handleScroll() {
	showBackToTop.value = window.scrollY > 300
}

// Initialize from query on mount
onMounted(() => {
	filters.initializeFromQuery()

	// Check if feature announcement was previously dismissed
	const featureAnnouncementDismissed = localStorage.getItem(featureAnnouncementStorageKey)
	if (featureAnnouncementDismissed === 'true') {
		showFeatureAnnouncement.value = false
	}

	// Initialize economy config from localStorage
	economyConfigComposable.loadConfig()

	// Check for donation cancelled query param (returned from Stripe)
	if (route.query.donation_cancelled === 'true') {
		donationCancelled.value = true
		showExportModal.value = true
		// Clean up URL without triggering navigation
		window.history.replaceState({}, '', route.path)
	}

	// Check for openExport query param (from error page retry)
	if (route.query.openExport === 'true') {
		showExportModal.value = true
		window.history.replaceState({}, '', route.path)
	}

	// Add scroll listener for back to top button
	window.addEventListener('scroll', handleScroll)
	handleScroll() // Check initial scroll position
})

// Cleanup scroll listener
onUnmounted(() => {
	if (searchDebounceTimer) {
		clearTimeout(searchDebounceTimer)
		searchDebounceTimer = null
	}
	window.removeEventListener('scroll', handleScroll)
})

function toggleCategoryFilters() {
	showCategoryFilters.value = !showCategoryFilters.value

	trackHomepageInteraction('category_filters_visibility_toggle', {
		...getHomepageAnalyticsContext(),
		is_category_filters_visible: showCategoryFilters.value,
		categories_selected_count: visibleCategories.value.length
	})
}

function resetCategories() {
	resetFilters()
}

function openExportModal() {
	showExportModal.value = true

	trackHomepageInteraction('export_open', {
		...getHomepageAnalyticsContext(),
		categories_selected_count: visibleCategories.value.length
	})
}

function closeExportModal() {
	showExportModal.value = false
	donationCancelled.value = false
}

function openSettingsModal() {
	showSettingsModal.value = true

	trackHomepageInteraction('settings_open', {
		...getHomepageAnalyticsContext(),
		categories_selected_count: visibleCategories.value.length
	})
}

function closeSettingsModal() {
	showSettingsModal.value = false
}

function handleToggleCategory(cat) {
	toggleCategory(cat)
	trackHomepageInteraction('category_click', {
		...getHomepageAnalyticsContext(),
		category: cat,
		categories_selected_count: visibleCategories.value.length,
		search_active: Boolean(searchQuery.value && searchQuery.value.trim())
	})
}

function handleClearAllCategories() {
	clearAllCategories()
	trackHomepageInteraction('categories_clear_all', {
		...getHomepageAnalyticsContext(),
		categories_selected_count: 0,
		search_active: Boolean(searchQuery.value && searchQuery.value.trim())
	})
}

function handleViewModeChange(nextViewMode) {
	const previous = viewMode.value
	viewMode.value = nextViewMode

	trackHomepageInteraction('view_mode_change', {
		...getHomepageAnalyticsContext(),
		from: previous,
		to: nextViewMode
	})
}

function handleLayoutChange(nextLayout) {
	const previous = layout.value
	layout.value = nextLayout

	trackHomepageInteraction('layout_change', {
		...getHomepageAnalyticsContext(),
		from: previous,
		to: nextLayout
	})
}

let searchDebounceTimer = null
let lastSentSearchTerm = ''
watch(
	searchQuery,
	(newQuery) => {
		if (searchDebounceTimer) {
			clearTimeout(searchDebounceTimer)
		}

		const trimmed = (newQuery || '').trim()
		if (!trimmed) return

		searchDebounceTimer = setTimeout(() => {
			const settled = (searchQuery.value || '').trim()
			if (!settled) return
			if (settled === lastSentSearchTerm) return

			const termCount = countSearchTerms(processSearchTerms(settled))

			// Guardrails: avoid single-character noise unless multi-term search
			if (settled.length < 2 && termCount <= 1) return

			lastSentSearchTerm = settled
			trackSearch(settled, {
				...getHomepageAnalyticsContext(),
				results_count: allVisibleItems.value.length,
				categories_selected_count: visibleCategories.value.length,
				term_count: termCount
			})
		}, 700)
	},
	{ flush: 'post' }
)

function handleSaveSettings(settings) {
	// Apply the settings changes
	selectedVersion.value = settings.selectedVersion
	priceMultiplier.value = settings.priceMultiplier
	sellMargin.value = settings.sellMargin
	roundToWhole.value = settings.roundToWhole
	showStackSize.value = settings.showStackSize
	showFullNumbers.value = settings.showFullNumbers === true
	if (settings.hideSellPrices !== undefined) {
		economyConfigComposable.hideSellPrices.value = settings.hideSellPrices
	}
	if (settings.currencyType) {
		economyConfigComposable.currencyType.value = settings.currencyType
	}
	if (settings.diamondItemId !== undefined) {
		economyConfigComposable.diamondItemId.value = settings.diamondItemId
	}
	if (settings.diamondRoundingDirection) {
		economyConfigComposable.diamondRoundingDirection.value = settings.diamondRoundingDirection
	}
	if (settings.craftingCostEnabled !== undefined) {
		economyConfigComposable.craftingCostEnabled.value = settings.craftingCostEnabled
	}
	if (settings.smeltingCostEnabled !== undefined) {
		economyConfigComposable.smeltingCostEnabled.value = settings.smeltingCostEnabled
	}
	if (settings.craftingCost !== undefined) {
		economyConfigComposable.craftingCost.value = settings.craftingCost
	}
	if (settings.smeltingCost !== undefined) {
		economyConfigComposable.smeltingCost.value = settings.smeltingCost
	}

	// Close the modal
	showSettingsModal.value = false
}

// Watch for changes in enabledVersions and re-initialize version from query
watch(
	enabledVersions,
	(newEnabledVersions) => {
		// Only re-initialize if we have enabled versions and there's a version param
		if (newEnabledVersions.length > 0 && route.query.version) {
			const versionParam = route.query.version
			if (newEnabledVersions.includes(versionParam)) {
				filters.selectedVersion.value = versionParam
			}
		}
	},
	{ immediate: true }
)

// Watch for user changes and update selected version if needed
watch(
	[user, canEditItems],
	() => {
		// Ensure enabledVersions has a valid value
		const currentEnabledVersions = enabledVersions.value || baseEnabledVersions

		// If selected version is no longer available for current user, reset to latest enabled
		if (!currentEnabledVersions.includes(filters.selectedVersion.value)) {
			filters.selectedVersion.value =
				currentEnabledVersions[currentEnabledVersions.length - 1]
		}
	},
	{ immediate: false } // Don't run immediately to avoid issues during initialization
)
</script>

<template>
	<!-- Feature Announcement Banner (config: src/constants/homepageBanners.js) -->
	<div
		v-if="activeFeatureBanner && !disableAlert && showFeatureAnnouncement"
		class="bg-semantic-info-light border-l-4 border-l-semantic-info text-heavy-metal p-2 sm:p-4 relative mb-4">
		<div class="flex items-center justify-between">
			<div class="flex items-center">
				<component
					:is="featureBannerIcon"
					class="w-7 h-7 sm:w-8 sm:h-8 mr-2 min-w-[2rem]" />
				<span class="text-sm sm:text-base">
					<strong class="mr-2">{{ activeFeatureBanner.title }}</strong>
					{{ activeFeatureBanner.message }}
					<router-link
						:to="activeFeatureBanner.readMoreHref"
						class="underline hover:text-gray-asparagus">
						<span>Read more</span>
					</router-link>
				</span>
			</div>
			<button
				@click="dismissFeatureAnnouncement"
				class="text-gray-asparagus hover:text-heavy-metal ml-2 sm:ml-4 p-1"
				aria-label="Dismiss announcement"
				data-cy="dismiss-alert">
				<svg class="w-4 h-4 sm:w-5 sm:h-5" fill="currentColor" viewBox="0 0 20 20">
					<path
						fill-rule="evenodd"
						d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
						clip-rule="evenodd"></path>
				</svg>
			</button>
		</div>
	</div>

	<div class="px-2">
		<SearchBar
			:model-value="searchQuery"
			@update:model-value="searchQuery = $event"
			@reset="resetCategories">
			<template #trailing>
				<BaseButton @click="openSettingsModal" variant="secondary">
					<template #left-icon>
						<Cog6ToothIcon />
					</template>
					Settings
				</BaseButton>
				<BaseButton
					v-if="showExportFeature || canEditItems"
					@click="openExportModal"
					variant="secondary">
					<template #left-icon>
						<ArrowDownTrayIcon />
					</template>
					Export price list
				</BaseButton>
			</template>
		</SearchBar>

		<CategoryFilters
			:visible-categories="visibleCategories"
			:search-query="searchQuery"
			:total-item-count="totalItemCount"
			:total-category-counts="totalCategoryCounts"
			:all-categories-with-search="allCategoriesWithSearch"
			:show-category-filters="showCategoryFilters"
			@toggle-category="handleToggleCategory"
			@clear-all="handleClearAllCategories"
			@toggle-visibility="toggleCategoryFilters" />

		<div class="text-sm text-gray-asparagus font-medium min-h-9 flex flex-col justify-center gap-1 py-1">
			<span v-if="isLoading">Loading price guide...</span>
			<template v-else>
				<div class="flex items-center gap-2">
					<span class="text-xl text-heavy-metal font-bold">MC {{ selectedVersion }}</span>
					<img
						v-if="isDiamondCurrency && diamondItem"
						:src="
							getImageUrl(`/images/items/${diamondItem.material_id}.png`, {
								width: 24
							})
						"
						:alt="diamondItem.name || 'Diamond'"
						class="w-6 h-6"
						title="Diamond Currency Mode" />
				</div>
				<div
					v-if="hasModifiedPricing"
					class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-gray-asparagus">
					<span>Modified pricing</span>
					<span
						v-for="chip in modifiedPricingChips"
						:key="chip"
						class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-white text-heavy-metal border border-gray-asparagus">
						{{ chip }}
					</span>
					<button
						type="button"
						class="text-gray-asparagus hover:text-heavy-metal underline"
						@click="handleResetModifiedPricing">
						Reset
					</button>
				</div>
			</template>
		</div>

		<ViewControls
			:view-mode="viewMode"
			:layout="layout"
			@update:view-mode="handleViewModeChange"
			@update:layout="handleLayoutChange" />
	</div>

	<!-- Categories View -->
	<template v-if="viewMode === 'categories'">
		<template v-for="cat in enabledCategories" :key="cat">
			<ItemTable
				v-if="visibleCategories.length === 0 || visibleCategories.includes(cat)"
				:collection="filteredGroupedItems[cat] || []"
				:category="cat"
				:categories="enabledCategories"
				:economyConfig="economyConfig"
				:allItems="allItemsForCounts"
				:viewMode="viewMode"
				:layout="layout"
				:showStackSize="showStackSize"
				:openHoverPanel="openHoverPanel"
				:toggleHoverPanel="toggleHoverPanel"
				:closeHoverPanel="closeHoverPanel" />
		</template>

		<LoadingState :is-loading="isLoading" :has-items="allVisibleItems.length > 0" />
	</template>

	<!-- List View -->
	<template v-if="viewMode === 'list'">
		<ItemTable
			v-if="allVisibleItems.length > 0"
			:collection="allVisibleItems"
			category="All Items"
			:categories="enabledCategories"
			:economyConfig="economyConfig"
			:allItems="allItemsForCounts"
			:viewMode="viewMode"
			:layout="layout"
			:showStackSize="showStackSize"
			:openHoverPanel="openHoverPanel"
			:toggleHoverPanel="toggleHoverPanel"
			:closeHoverPanel="closeHoverPanel" />

		<LoadingState :is-loading="isLoading" :has-items="allVisibleItems.length > 0" />
	</template>

	<!-- Export Modal -->
	<ExportModal
		:isOpen="showExportModal"
		:items="allItemsForCounts"
		:economyConfig="economyConfig"
		:selectedVersion="selectedVersion"
		:viewMode="viewMode"
		:layout="layout"
		:pagePath="route.path"
		:donationCancelled="donationCancelled"
		@close="closeExportModal" />

	<!-- Settings Modal -->
	<SettingsModal
		:isOpen="showSettingsModal"
		:selectedVersion="selectedVersion"
		:viewMode="viewMode"
		:layout="layout"
		:pagePath="route.path"
		@close="closeSettingsModal"
		@save-settings="handleSaveSettings" />

	<!-- Back to Top Button -->
	<button
		v-if="showBackToTop"
		@click="scrollToTop"
		class="fixed bottom-6 right-6 z-50 bg-amulet text-white p-3 opacity-50 hover:opacity-100 transition-all duration-200 flex items-center justify-center"
		aria-label="Back to top"
		data-cy="back-to-top">
		<ArrowUpIcon class="w-6 h-6" />
	</button>
</template>

<style scoped>
.checkbox-input {
	@apply w-4 h-4 rounded;
	accent-color: theme('colors.gray-asparagus');
}
</style>
