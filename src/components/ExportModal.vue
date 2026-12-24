<script setup>
import { ref, computed, watch, nextTick } from 'vue'
import { ArrowDownTrayIcon, ArrowPathIcon, CheckCircleIcon } from '@heroicons/vue/24/outline'
import { UserIcon } from '@heroicons/vue/24/solid'
import { enabledCategories, versions, baseEnabledVersions } from '../constants.js'
import { isVersionLessOrEqual, versionToKey } from '../constants/minecraftVersions.js'
import { useAdmin } from '../utils/admin.js'
import { trackModalInteraction } from '../utils/analytics.js'
import {
	getEffectivePrice,
	getShopBuyPrice,
	getProcessingCostConfig,
	toItemsByMaterialId
} from '../utils/pricing.js'
import { generateExportData, serializeYAML } from '../utils/exportData.js'
import { isItemVariant } from '../utils/itemVariants.js'
import { isDonationsEnabled, createDonationCheckout, saveExportIntent } from '../utils/donations.js'
import { useRouter } from 'vue-router'
import BaseModal from './BaseModal.vue'
import BaseButton from './BaseButton.vue'
import BaseDetails from './BaseDetails.vue'
import DonationSelector from './DonationSelector.vue'
import VersionSelector from './VersionSelector.vue'

const props = defineProps({
	isOpen: {
		type: Boolean,
		default: false
	},
	items: {
		type: Array,
		default: () => []
	},
	economyConfig: {
		type: Object,
		default: () => ({})
	},
	selectedVersion: {
		type: String,
		required: true
	},
	viewMode: {
		type: String,
		default: 'categories'
	},
	layout: {
		type: String,
		default: 'comfortable'
	},
	pagePath: {
		type: String,
		default: '/'
	},
	donationCancelled: {
		type: Boolean,
		default: false
	}
})

const emit = defineEmits(['close'])

const router = useRouter()

// Admin access
const { user, canEditItems } = useAdmin()

const authState = computed(() => {
	if (!user.value?.email) return 'anonymous'
	if (user.value?.emailVerified) return 'signed_in_verified'
	return 'signed_in_unverified'
})

function getModalAnalyticsContext(extra = {}) {
	return {
		page_path: props.pagePath,
		selected_version: selectedVersion.value,
		view_mode: props.viewMode,
		layout: props.layout,
		auth_state: authState.value,
		...extra
	}
}

function trackExportChange(field, value) {
	trackModalInteraction('export', 'change', getModalAnalyticsContext({ field, value }))
}

function trackExportCta(value) {
	trackModalInteraction('export', 'cta_click', getModalAnalyticsContext({ field: 'cta', value }))
}

// Check if user is authenticated and verified
const isAuthenticated = computed(() => {
	return user.value?.email && user.value?.emailVerified
})

// Check if user is signed in but not verified
const isSignedInButNotVerified = computed(() => {
	return user.value?.email && !user.value?.emailVerified
})

// Computed property for enabled versions based on user type
const enabledVersions = computed(() => {
	try {
		// Admin users can access all versions (but only if admin status is fully loaded)
		if (user.value?.email && canEditItems.value === true) {
			return [...versions]
		}
		// Regular users only get base enabled versions
		return [...baseEnabledVersions]
	} catch (error) {
		// Fallback to base enabled versions if anything goes wrong
		console.warn('Error in enabledVersions computed:', error)
		return [...baseEnabledVersions]
	}
})

// Export configuration
const selectedVersion = ref(props.selectedVersion) // Internal version state for export modal
const selectedCategories = ref([])
const selectedPriceFields = ref(['unit_buy', 'unit_sell', 'stack_buy', 'stack_sell'])
const includeMetadata = ref(false)
const excludeItemVariants = ref(false)
const previewOpen = ref(false)
const previewEntries = ref([])
const previewTotal = ref(0)
const isPreparingPreview = ref(false)
const isExporting = ref(false)
const isExportBusy = computed(
	() => isPreparingPreview.value || isExporting.value || isProcessingPayment.value
)
let previewRequestId = 0

// Sorting - 'default' uses curated order, others override
const sortField = ref('default') // 'default', 'name', 'buy', 'sell'
const sortDirection = ref('asc') // 'asc', 'desc' (only used when sortField !== 'default')
const roundToWhole = ref(false) // Round to whole numbers

// Donation state
const donationAmount = ref(0)
const donationCurrency = ref('usd')
const isProcessingPayment = ref(false)
const donationError = ref('')
const showDonations = computed(() => isDonationsEnabled())

// localStorage key for export settings persistence
const EXPORT_SETTINGS_KEY = 'exportSettings'

// Load saved export settings from localStorage
function loadExportSettings() {
	try {
		const saved = localStorage.getItem(EXPORT_SETTINGS_KEY)
		if (saved) {
			const settings = JSON.parse(saved)
			if (Array.isArray(settings.categories)) {
				selectedCategories.value = settings.categories
			}
			if (Array.isArray(settings.priceFields)) {
				selectedPriceFields.value = settings.priceFields
			}
			if (settings.sortField) {
				sortField.value = settings.sortField
			}
			if (settings.sortDirection) {
				sortDirection.value = settings.sortDirection
			}
			if (typeof settings.includeMetadata === 'boolean') {
				includeMetadata.value = settings.includeMetadata
			}
			if (typeof settings.excludeItemVariants === 'boolean') {
				excludeItemVariants.value = settings.excludeItemVariants
			}
		}
	} catch (e) {
		console.warn('Failed to load export settings:', e)
	}
}

// Save export settings to localStorage
function saveExportSettings() {
	try {
		const settings = {
			categories: selectedCategories.value,
			priceFields: selectedPriceFields.value,
			sortField: sortField.value,
			sortDirection: sortDirection.value,
			includeMetadata: includeMetadata.value,
			excludeItemVariants: excludeItemVariants.value
		}
		localStorage.setItem(EXPORT_SETTINGS_KEY, JSON.stringify(settings))
	} catch (e) {
		console.warn('Failed to save export settings:', e)
	}
}

function handleCurrencyUpdate(currency) {
	donationCurrency.value = currency
}

// Reset donation amount when cancelled
watch(
	() => props.donationCancelled,
	(cancelled) => {
		if (cancelled) {
			donationAmount.value = 0
			trackModalInteraction(
				'export',
				'donation_cancelled',
				getModalAnalyticsContext({ returned_from: 'stripe_checkout' })
			)
		}
	},
	{ immediate: true }
)

// Track donation amount selection
watch(donationAmount, (newAmount, oldAmount) => {
	if (newAmount !== oldAmount) {
		trackModalInteraction(
			'export',
			'donation_amount_selected',
			getModalAnalyticsContext({ donation_amount: newAmount })
		)
	}
})

// Watch for prop changes and update local state
watch(
	() => props.selectedVersion,
	(newVersion) => {
		selectedVersion.value = newVersion
	}
)

// Initialize roundToWhole from economy config
watch(
	() => props.economyConfig.roundToWhole,
	(newValue) => {
		roundToWhole.value = newValue || false
	},
	{ immediate: true }
)

// Computed properties
const priceMultiplier = computed(() => props.economyConfig.priceMultiplier || 1)
const sellMargin = computed(() => props.economyConfig.sellMargin || 0.3)
const currencyType = computed(() => props.economyConfig.currencyType || 'money')
const diamondItemId = computed(() => props.economyConfig.diamondItemId)
const diamondRoundingDirection = computed(
	() => props.economyConfig.diamondRoundingDirection || 'nearest'
)

// Find diamond item from all items
const diamondItem = computed(() => {
	if (!diamondItemId.value || !props.items || props.items.length === 0) {
		// Fallback: try to find by material_id 'diamond'
		return props.items?.find((item) => item.material_id === 'diamond') || null
	}
	return (
		props.items?.find(
			(item) => item.id === diamondItemId.value || item.material_id === 'diamond'
		) || null
	)
})

// Check if we're in diamond currency mode
const isDiamondCurrency = computed(
	() => currencyType.value === 'diamond' && diamondItem.value !== null
)

// Available price fields - labels change based on currency type
const priceFields = computed(() => {
	if (isDiamondCurrency.value) {
		return [
			{ key: 'unit_buy', label: 'Buy' },
			{ key: 'unit_sell', label: 'Sell' },
			{ key: 'stack_buy', label: 'Shulker Buy' },
			{ key: 'stack_sell', label: 'Shulker Sell' }
		]
	}
	return [
		{ key: 'unit_buy', label: 'Unit Buy' },
		{ key: 'unit_sell', label: 'Unit Sell' },
		{ key: 'stack_buy', label: 'Stack Buy' },
		{ key: 'stack_sell', label: 'Stack Sell' }
	]
})

// Helper function to compare version strings (e.g., "1.16" vs "1.17")
function shouldShowItemForVersion(item, selectedVersion) {
	// Item must have a version and be <= selected version
	if (!item.version || !isVersionLessOrEqual(item.version, selectedVersion)) {
		return false
	}

	// If item has version_removed and it's <= selected version, don't show it
	if (item.version_removed && isVersionLessOrEqual(item.version_removed, selectedVersion)) {
		return false
	}

	return true
}

// Version, category-availability, and price filtering is independent of checkbox toggles
const exportableItems = computed(() => {
	const versionKey = versionToKey(selectedVersion.value)
	return props.items.filter((item) => {
		if (!shouldShowItemForVersion(item, selectedVersion.value)) return false
		if (!enabledCategories.includes(item.category)) return false
		return getEffectivePrice(item, versionKey) > 0
	})
})

// Filter items based on selected categories and variant exclusion
const filteredItems = computed(() => {
	let filtered = exportableItems.value

	if (selectedCategories.value.length > 0) {
		filtered = filtered.filter((item) => selectedCategories.value.includes(item.category))
	}

	if (excludeItemVariants.value) {
		filtered = filtered.filter((item) => !isItemVariant(item))
	}

	return filtered
})

// Sorted items - default preserves curated order, others override
function getSortedFilteredItems() {
	// Default sort preserves curated order (category, subcategory, name from Firestore)
	if (sortField.value === 'default') {
		return filteredItems.value
	}

	const items = [...filteredItems.value]

	if (sortField.value === 'name') {
		return items.sort((a, b) => {
			const comparison = (a.name?.toLowerCase() || '').localeCompare(
				b.name?.toLowerCase() || ''
			)
			return sortDirection.value === 'asc' ? comparison : -comparison
		})
	}

	if (sortField.value === 'buy') {
		const versionKey = versionToKey(selectedVersion.value)
		const costConfig = getProcessingCostConfig(props.economyConfig)
		const catalog = toItemsByMaterialId(props.items)
		const memo = new Map()
		const prices = new Map()

		for (const item of items) {
			prices.set(
				item.material_id,
				getShopBuyPrice(item, versionKey, priceMultiplier.value, costConfig, catalog, memo)
			)
		}

		return items.sort((a, b) => {
			const comparison = prices.get(a.material_id) - prices.get(b.material_id)
			return sortDirection.value === 'asc' ? comparison : -comparison
		})
	}

	return items
}

function getExportConfig() {
	return {
		version: selectedVersion.value,
		priceFields: selectedPriceFields.value,
		roundToWhole: roundToWhole.value,
		includeMetadata: includeMetadata.value,
		excludeItemVariants: excludeItemVariants.value,
		priceMultiplier: priceMultiplier.value,
		sellMargin: sellMargin.value,
		currencyType: currencyType.value,
		diamondItem: diamondItem.value,
		diamondRoundingDirection: diamondRoundingDirection.value,
		sortField: sortField.value,
		sortDirection: sortDirection.value,
		isDonation: false,
		pricingItems: props.items,
		craftingCostEnabled: props.economyConfig.craftingCostEnabled === true,
		smeltingCostEnabled: props.economyConfig.smeltingCostEnabled === true,
		craftingCost: props.economyConfig.craftingCost ?? 2,
		smeltingCost: props.economyConfig.smeltingCost ?? 3
	}
}

function buildCurrentExportData() {
	return generateExportData(getSortedFilteredItems(), getExportConfig())
}

function buildPreviewExportData() {
	return generateExportData(getSortedFilteredItems().slice(0, 3), getExportConfig())
}

function waitForPaint() {
	return new Promise((resolve) => {
		requestAnimationFrame(() => {
			requestAnimationFrame(resolve)
		})
	})
}

async function refreshPreview() {
	const requestId = ++previewRequestId
	isPreparingPreview.value = true
	await nextTick()
	await waitForPaint()

	if (requestId !== previewRequestId || !previewOpen.value) {
		if (requestId === previewRequestId) {
			isPreparingPreview.value = false
		}
		return
	}

	try {
		const { _export_metadata, ...items } = buildPreviewExportData()
		previewTotal.value = filteredItems.value.length
		previewEntries.value = Object.entries(items)
	} finally {
		if (requestId === previewRequestId) {
			isPreparingPreview.value = false
		}
	}
}

function handlePreviewToggle(event) {
	previewOpen.value = event.currentTarget.open
	if (previewOpen.value) {
		refreshPreview()
	} else {
		previewRequestId += 1
		isPreparingPreview.value = false
	}
}

// Build export config for sessionStorage (used by donation flow)
function buildExportConfig(format) {
	return {
		format,
		version: selectedVersion.value,
		categories: selectedCategories.value.length > 0 ? selectedCategories.value : null,
		priceFields: selectedPriceFields.value,
		sortField: sortField.value,
		sortDirection: sortDirection.value,
		roundToWhole: roundToWhole.value,
		includeMetadata: includeMetadata.value,
		excludeItemVariants: excludeItemVariants.value,
		itemCount: filteredItems.value.length,
		// Economy settings for parity with direct export
		priceMultiplier: priceMultiplier.value,
		sellMargin: sellMargin.value,
		currencyType: currencyType.value,
		diamondItemId: diamondItem.value?.material_id || null,
		diamondRoundingDirection: diamondRoundingDirection.value,
		craftingCostEnabled: props.economyConfig.craftingCostEnabled === true,
		smeltingCostEnabled: props.economyConfig.smeltingCostEnabled === true,
		craftingCost: props.economyConfig.craftingCost ?? 2,
		smeltingCost: props.economyConfig.smeltingCost ?? 3
	}
}

// Handle export with optional donation
async function handleExport(format) {
	if (donationAmount.value > 0) {
		await initiateCheckout(format)
	} else if (format === 'json') {
		await exportJSON()
	} else {
		await exportYAML()
	}
}

// Initiate Stripe checkout for donation
async function initiateCheckout(format) {
	isProcessingPayment.value = true
	donationError.value = ''

	try {
		const exportConfig = buildExportConfig(format)

		// Save export intent to sessionStorage
		saveExportIntent(exportConfig)

		trackModalInteraction(
			'export',
			'donation_checkout_initiated',
			getModalAnalyticsContext({
				export_format: format,
				donation_amount: donationAmount.value,
				export_item_count: filteredItems.value.length
			})
		)

		// Create Stripe checkout session
		const { url } = await createDonationCheckout({
			amount: donationAmount.value,
			currency: donationCurrency.value,
			exportConfig
		})

		// Redirect to Stripe
		window.location.href = url
	} catch (error) {
		console.error('Checkout error:', error)
		donationError.value = error.message || 'Failed to start checkout. Please try again.'
		isProcessingPayment.value = false
	}
}

// Export functions (direct download, no donation)
async function exportJSON() {
	if (isExportBusy.value) return

	trackModalInteraction(
		'export',
		'export_click',
		getModalAnalyticsContext({
			export_format: 'json',
			export_item_count: filteredItems.value.length,
			donation_amount: donationAmount.value
		})
	)

	isExporting.value = true
	await nextTick()
	await waitForPaint()

	try {
		const dataStr = JSON.stringify(buildCurrentExportData(), null, 2)
		downloadFile(dataStr, 'json', 'application/json')
	} finally {
		isExporting.value = false
	}
}

async function exportYAML() {
	if (isExportBusy.value) return

	trackModalInteraction(
		'export',
		'export_click',
		getModalAnalyticsContext({
			export_format: 'yml',
			export_item_count: filteredItems.value.length,
			donation_amount: donationAmount.value
		})
	)

	isExporting.value = true
	await nextTick()
	await waitForPaint()

	try {
		const yamlStr = serializeYAML(buildCurrentExportData())
		downloadFile(yamlStr, 'yml', 'text/yaml')
	} finally {
		isExporting.value = false
	}
}

function downloadFile(content, extension, mimeType) {
	const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
	const versionKey = versionToKey(selectedVersion.value)
	const filename = `prices_${versionKey}_${timestamp}.${extension}`

	const blob = new Blob([content], { type: mimeType })
	const url = URL.createObjectURL(blob)

	const link = document.createElement('a')
	link.href = url
	link.download = filename
	document.body.appendChild(link)
	link.click()
	document.body.removeChild(link)
	URL.revokeObjectURL(url)
}

function handleBaseModalClose(reason) {
	trackModalInteraction(
		'export',
		'close',
		getModalAnalyticsContext({ close_reason: reason || 'x_button' })
	)
	emit('close', reason)
}

function handleCancel() {
	trackExportCta('cancel')
	trackModalInteraction('export', 'close', getModalAnalyticsContext({ close_reason: 'cancel' }))
	emit('close', 'cancel')
}

function goToSignUp() {
	trackExportCta('create_account')
	trackModalInteraction(
		'export',
		'close',
		getModalAnalyticsContext({ close_reason: 'cta_click' })
	)
	emit('close', 'cta_click')
	router.push('/signup')
}

function goToSignIn() {
	trackExportCta('sign_in')
	trackModalInteraction(
		'export',
		'close',
		getModalAnalyticsContext({ close_reason: 'cta_click' })
	)
	emit('close', 'cta_click')
	router.push('/signin')
}

function goToVerifyEmail() {
	trackExportCta('verify_email')
	trackModalInteraction(
		'export',
		'close',
		getModalAnalyticsContext({ close_reason: 'cta_click' })
	)
	emit('close', 'cta_click')
	router.push('/verify-email')
}

function toggleCategory(category) {
	const index = selectedCategories.value.indexOf(category)
	if (index > -1) {
		selectedCategories.value.splice(index, 1)
	} else {
		selectedCategories.value.push(category)
	}

	trackModalInteraction(
		'export',
		'change',
		getModalAnalyticsContext({
			field: 'category',
			value: category,
			selected_categories_count: selectedCategories.value.length
		})
	)
}

function togglePriceField(field) {
	const index = selectedPriceFields.value.indexOf(field)
	if (index > -1) {
		selectedPriceFields.value.splice(index, 1)
	} else {
		selectedPriceFields.value.push(field)
	}

	trackModalInteraction(
		'export',
		'change',
		getModalAnalyticsContext({
			field: 'price_field',
			value: field,
			selected_price_fields_count: selectedPriceFields.value.length
		})
	)
}

function resetCategories() {
	selectedCategories.value = []
	trackModalInteraction(
		'export',
		'change',
		getModalAnalyticsContext({
			field: 'categories_reset',
			value: true,
			selected_categories_count: 0
		})
	)
}

watch(
	() => props.isOpen,
	(isOpen) => {
		if (isOpen) {
			// Load saved export settings from localStorage
			loadExportSettings()
			trackModalInteraction('export', 'open', getModalAnalyticsContext())
			// Track donation prompt viewed if user is authenticated and donations enabled
			if (isAuthenticated.value && showDonations.value) {
				trackModalInteraction(
					'export',
					'donation_prompt_viewed',
					getModalAnalyticsContext()
				)
			}
		}
	}
)

// Watch persistable settings and save to localStorage on change
watch(
	[
		selectedCategories,
		selectedPriceFields,
		sortField,
		sortDirection,
		includeMetadata,
		excludeItemVariants
	],
	() => {
		saveExportSettings()
	},
	{ deep: true }
)

watch(
	() => [
		filteredItems.value,
		selectedPriceFields.value.join(','),
		sortField.value,
		sortDirection.value,
		roundToWhole.value,
		includeMetadata.value,
		selectedVersion.value,
		priceMultiplier.value,
		sellMargin.value,
		currencyType.value,
		diamondRoundingDirection.value,
		props.economyConfig.craftingCostEnabled,
		props.economyConfig.smeltingCostEnabled,
		props.economyConfig.craftingCost,
		props.economyConfig.smeltingCost
	],
	() => {
		if (previewOpen.value) {
			refreshPreview()
		}
	}
)
</script>

<template>
	<BaseModal :isOpen="isOpen" title="Export Price List" @close="handleBaseModalClose">
		<!-- Sign-up content for unauthenticated users -->
		<div v-if="!user?.email" class="text-left pt-2 pb-4 sm:py-4">
			<div class="mb-8">
				<h1 class="text-3xl font-bold text-gray-900 mb-2">Almost there!</h1>
				<p class="mb-6">You'll need an account to export the price list.</p>
				<p class="text-sm text-gray-900 mb-2">With an account, you can:</p>
				<ul class="text-sm text-gray-900 space-y-1 list-disc list-inside">
					<li>export one or multiple categories</li>
					<li>export to JSON or YAML</li>
				</ul>
			</div>

			<!-- Action buttons -->
			<div>
				<BaseButton @click="goToSignUp" variant="primary">
					<template #left-icon>
						<UserIcon />
					</template>
					Create Account
				</BaseButton>
				<div class="text-left pt-4">
					<p class="text-sm text-gray-500">
						Already have an account?
						<button @click="goToSignIn" class="text-gray-700 hover:text-opacity-80">
							<span class="underline">Sign in</span>
						</button>
					</p>
				</div>
			</div>
		</div>

		<!-- Email verification content for signed-in but unverified users -->
		<div v-else-if="isSignedInButNotVerified" class="text-left pt-2 pb-4 sm:py-4">
			<div class="mb-8">
				<h1 class="text-3xl font-bold text-gray-900 mb-2">So close!</h1>
				<p class="mb-6">Please verify your email address to export the price list.</p>
				<p class="text-sm text-gray-900 mb-2">Once verified, you can:</p>
				<ul class="text-sm text-gray-900 space-y-1 list-disc list-inside">
					<li>export one or multiple categories</li>
					<li>export to JSON or YAML</li>
				</ul>
			</div>

			<!-- Action buttons -->
			<div>
				<BaseButton @click="goToVerifyEmail" variant="primary">
					<template #left-icon>
						<CheckCircleIcon />
					</template>
					Resend verification email
				</BaseButton>
				<div class="text-left pt-4">
					<p class="text-sm text-gray-500">
						Need to sign in with a different account?
						<button @click="goToSignIn" class="text-gray-700 hover:text-opacity-80">
							<span class="underline">Sign in</span>
						</button>
					</p>
				</div>
			</div>
		</div>

		<!-- Regular export content for authenticated users -->
		<div v-else>
			<!-- Version Selection -->
			<VersionSelector
				v-model="selectedVersion"
				:versions="enabledVersions"
				@update:model-value="trackExportChange('selectedVersion', selectedVersion)" />

			<!-- Categories Selection -->
			<div class="mb-6">
				<div class="flex items-center justify-between mb-2">
					<label class="block text-sm font-medium text-gray-700">
						Categories (leave empty to include all)
					</label>
					<button
						@click="resetCategories"
						class="text-xs text-gray-500 hover:text-gray-700 underline">
						Reset
					</button>
				</div>
				<div
					class="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-32 overflow-y-auto border-2 border-gray-asparagus rounded p-2">
					<label
						v-for="category in enabledCategories"
						:key="category"
						class="flex items-center space-x-2 text-sm">
						<input
							type="checkbox"
							:checked="selectedCategories.includes(category)"
							@change="toggleCategory(category)"
							class="checkbox-input" />
						<span class="capitalize">{{ category }}</span>
					</label>
				</div>
			</div>

			<!-- Sort Order -->
			<div class="mb-3">
				<BaseDetails summary="Sort Order">
					<div class="flex items-center space-x-4">
						<select
							v-model="sortField"
							@change="trackExportChange('sortField', sortField)"
							class="border-2 border-gray-asparagus rounded px-2 py-1 text-sm">
							<option value="default">Default Order</option>
							<option value="name">Name</option>
							<option value="buy">Buy Price</option>
						</select>
						<select
							v-model="sortDirection"
							v-if="sortField !== 'default'"
							@change="trackExportChange('sortDirection', sortDirection)"
							class="border-2 border-gray-asparagus rounded px-2 py-1 text-sm">
							<option value="asc">Ascending</option>
							<option value="desc">Descending</option>
						</select>
					</div>
				</BaseDetails>
			</div>

			<!-- Price Fields Selection -->
			<div class="mb-3">
				<BaseDetails summary="Price Fields">
					<div class="space-y-2">
						<label
							v-for="field in priceFields"
							:key="field.key"
							class="flex items-center space-x-2">
							<input
								type="checkbox"
								:checked="selectedPriceFields.includes(field.key)"
								@change="togglePriceField(field.key)"
								class="checkbox-input" />
							<span class="text-sm">{{ field.label }}</span>
						</label>

						<!-- Round to Whole Numbers -->
						<label class="flex items-center space-x-2">
							<input
								type="checkbox"
								v-model="roundToWhole"
								@change="trackExportChange('roundToWhole', roundToWhole)"
								class="checkbox-input" />
							<span class="text-sm">Round to whole numbers</span>
						</label>
					</div>
				</BaseDetails>
			</div>

			<!-- Advanced Options -->
			<div class="mb-3">
				<BaseDetails summary="Advanced Options">
					<div class="space-y-2">
						<label class="flex items-center space-x-2">
							<input
								type="checkbox"
								v-model="includeMetadata"
								@change="trackExportChange('includeMetadata', includeMetadata)"
								class="checkbox-input" />
							<span class="text-sm">
								Include metadata (name, category, stack size)
							</span>
						</label>
						<label class="flex items-start space-x-2">
							<input
								type="checkbox"
								v-model="excludeItemVariants"
								@change="
									trackExportChange('excludeItemVariants', excludeItemVariants)
								"
								class="checkbox-input mt-0.5" />
							<span class="text-sm">
								Exclude item variants
								<span class="block text-xs text-gray-500">
									Items that rely on NBT or component data, such as enchanted
									books, potions and tipped arrows.
								</span>
							</span>
						</label>
					</div>
				</BaseDetails>
			</div>

			<!-- Preview -->
			<div v-if="filteredItems.length > 0">
				<BaseDetails summary="Preview" :open="previewOpen" @toggle="handlePreviewToggle">
					<div
						v-if="previewOpen"
						class="relative bg-gray-50 rounded-md p-3 min-h-32 max-h-32 overflow-y-auto text-xs font-mono">
						<div
							v-if="isPreparingPreview"
							class="absolute inset-0 z-10 flex items-center justify-center gap-2 bg-gray-50/90 text-sm text-gray-500">
							<ArrowPathIcon class="w-4 h-4 animate-spin" />
							<span>Preparing preview...</span>
						</div>
						<pre>{{ JSON.stringify(Object.fromEntries(previewEntries), null, 2) }}</pre>
						<span v-if="previewTotal > 3" class="text-gray-500">
							... and {{ previewTotal - 3 }} more items
						</span>
					</div>
				</BaseDetails>
			</div>
		</div>

		<template v-if="isAuthenticated" #footer>
			<div class="space-y-4 sm:space-y-6">
				<!-- Donation Section -->
				<div v-if="showDonations">
					<!-- Mobile: Collapsible -->
					<div class="mobile-only -mt-2">
						<BaseDetails summary="Support the Project">
							<DonationSelector
								v-model="donationAmount"
								:disabled="isProcessingPayment"
								@update:currency="handleCurrencyUpdate" />
						</BaseDetails>
					</div>
					<!-- Desktop: Direct -->
					<div class="desktop-only">
						<DonationSelector
							v-model="donationAmount"
							:disabled="isProcessingPayment"
							@update:currency="handleCurrencyUpdate" />
					</div>
				</div>

				<!-- Error message -->
				<p v-if="donationError" class="text-sm text-semantic-danger text-center">
					{{ donationError }}
				</p>

				<!-- Item count and buttons -->
				<div class="flex items-center justify-between gap-3">
					<div class="text-sm text-gray-600">
						{{ filteredItems.length }} items
						<span class="hidden-xs">will be exported</span>
					</div>
					<div class="flex gap-2 sm:gap-3">
						<BaseButton
							@click="handleCancel"
							variant="tertiary"
							:disabled="isExportBusy"
							class="hidden sm:inline-flex">
							Cancel
						</BaseButton>
						<BaseButton
							@click="handleExport('json')"
							:disabled="filteredItems.length === 0 || isExportBusy"
							:loading="isProcessingPayment || isExporting"
							variant="primary">
							<template #left-icon>
								<ArrowDownTrayIcon />
							</template>
							<span class="sm:hidden">JSON</span>
							<span class="hidden sm:inline">Export JSON</span>
						</BaseButton>
						<BaseButton
							@click="handleExport('yml')"
							:disabled="filteredItems.length === 0 || isExportBusy"
							:loading="isProcessingPayment || isExporting"
							variant="primary">
							<template #left-icon>
								<ArrowDownTrayIcon />
							</template>
							<span class="sm:hidden">YAML</span>
							<span class="hidden sm:inline">Export YAML</span>
						</BaseButton>
					</div>
				</div>
			</div>
		</template>
	</BaseModal>
</template>

<style scoped>
.checkbox-input {
	@apply w-4 h-4 rounded;
	accent-color: theme('colors.gray-asparagus');
}

/* Breakpoint at sm (640px) */
@media (max-width: 639px) {
	.mobile-only {
		display: block !important;
	}
	.desktop-only {
		display: none !important;
	}
}

@media (min-width: 640px) {
	.mobile-only {
		display: none !important;
	}
	.desktop-only {
		display: block !important;
	}
}

/* Hide below 400px */
@media (max-width: 399px) {
	.hidden-xs {
		display: none !important;
	}
}
</style>
