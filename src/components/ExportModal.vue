<script setup>
import { ref, computed, watch, nextTick } from 'vue'
import { ArrowDownTrayIcon, ArrowPathIcon, CheckCircleIcon } from '@heroicons/vue/24/outline'
import { UserIcon } from '@heroicons/vue/24/solid'
import { enabledCategories, versions, baseEnabledVersions } from '../constants.js'
import { isVersionLessOrEqual, versionToKey } from '../constants/minecraftVersions.js'
import { useAdmin } from '../utils/admin.js'
import { trackModalInteraction } from '../utils/analytics.js'
import { getEffectivePrice } from '../utils/pricing.js'
import {
	generateExportData,
	serializeYAML,
	isPluginExportFormat,
	excludePluginExportVariants,
	sortExportItems,
	buildPluginExportFile,
	generatePluginWorthEntries,
	serializePluginWorth
} from '../utils/exportData.js'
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
const previewContent = ref('')
const previewTotal = ref(0)
const isPreparingPreview = ref(false)
const isExporting = ref(false)
const isExportBusy = computed(
	() => isPreparingPreview.value || isExporting.value || isProcessingPayment.value
)
let previewRequestId = 0

// Sorting - JSON/YAML and Worth.yml keep separate selections
const sortField = ref('default') // 'default', 'name', 'buy'
const sortDirection = ref('asc') // 'asc', 'desc' (only used when sortField !== 'default')
const worthSortField = ref('name') // 'name', 'sell'
const worthSortDirection = ref('asc')
const roundToWhole = ref(false) // Round to whole numbers
const selectedExportFormat = ref('json') // 'json', 'yml', 'worth'
const selectedPlugin = ref('cmi') // 'cmi', 'essentialsx'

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
			if (settings.worthSortField === 'name' || settings.worthSortField === 'sell') {
				worthSortField.value = settings.worthSortField
			}
			if (settings.worthSortDirection === 'asc' || settings.worthSortDirection === 'desc') {
				worthSortDirection.value = settings.worthSortDirection
			}
			if (typeof settings.includeMetadata === 'boolean') {
				includeMetadata.value = settings.includeMetadata
			}
			if (typeof settings.excludeItemVariants === 'boolean') {
				excludeItemVariants.value = settings.excludeItemVariants
			}
			if (settings.selectedPlugin === 'cmi' || settings.selectedPlugin === 'essentialsx') {
				selectedPlugin.value = settings.selectedPlugin
			}
			if (
				settings.exportFormat === 'json' ||
				settings.exportFormat === 'yml' ||
				settings.exportFormat === 'worth'
			) {
				selectedExportFormat.value = settings.exportFormat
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
			worthSortField: worthSortField.value,
			worthSortDirection: worthSortDirection.value,
			includeMetadata: includeMetadata.value,
			excludeItemVariants: excludeItemVariants.value,
			exportFormat: selectedExportFormat.value,
			selectedPlugin: selectedPlugin.value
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

const effectiveExportFormat = computed(() => {
	if (isDiamondCurrency.value && selectedExportFormat.value === 'worth') return 'json'
	return selectedExportFormat.value
})

const isWorthExport = computed(() => effectiveExportFormat.value === 'worth')

const currentExportFormat = computed(() => {
	if (isWorthExport.value) return selectedPlugin.value
	return effectiveExportFormat.value === 'yml' ? 'yml' : 'json'
})

const activeSortField = computed(() =>
	isWorthExport.value ? worthSortField.value : sortField.value
)
const activeSortDirection = computed(() =>
	isWorthExport.value ? worthSortDirection.value : sortDirection.value
)

const exportButtonLabel = computed(() => {
	if (currentExportFormat.value === 'cmi') return 'Export Worth.yml'
	if (currentExportFormat.value === 'essentialsx') return 'Export worth.yml'
	if (currentExportFormat.value === 'yml') return 'Export YAML'
	return 'Export JSON'
})

const exportButtonShortLabel = computed(() => {
	if (currentExportFormat.value === 'cmi') return 'Worth.yml'
	if (currentExportFormat.value === 'essentialsx') return 'worth.yml'
	if (currentExportFormat.value === 'yml') return 'YAML'
	return 'JSON'
})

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

const categoryFilteredItems = computed(() => {
	let filtered = exportableItems.value

	if (selectedCategories.value.length > 0) {
		filtered = filtered.filter((item) => selectedCategories.value.includes(item.category))
	}

	return filtered
})

// Filter items based on selected categories and variant exclusion
const filteredItems = computed(() => {
	if (excludeItemVariants.value) {
		return categoryFilteredItems.value.filter((item) => !isItemVariant(item))
	}

	return categoryFilteredItems.value
})

const activeExportItems = computed(() => {
	if (isWorthExport.value) {
		return excludePluginExportVariants(categoryFilteredItems.value)
	}
	return filteredItems.value
})

function getSortedFilteredItems() {
	return sortExportItems(
		activeExportItems.value,
		{
			version: selectedVersion.value,
			sortField: activeSortField.value,
			sortDirection: activeSortDirection.value,
			priceMultiplier: priceMultiplier.value,
			sellMargin: sellMargin.value,
			roundToWhole: roundToWhole.value,
			craftingCostEnabled: props.economyConfig.craftingCostEnabled === true,
			smeltingCostEnabled: props.economyConfig.smeltingCostEnabled === true,
			craftingCost: props.economyConfig.craftingCost ?? 2,
			smeltingCost: props.economyConfig.smeltingCost ?? 3
		},
		props.items
	)
}

function getExportConfig() {
	return {
		version: selectedVersion.value,
		priceFields: selectedPriceFields.value,
		roundToWhole: roundToWhole.value,
		includeMetadata: isWorthExport.value ? false : includeMetadata.value,
		excludeItemVariants: isWorthExport.value ? true : excludeItemVariants.value,
		priceMultiplier: priceMultiplier.value,
		sellMargin: sellMargin.value,
		currencyType: isWorthExport.value ? 'money' : currencyType.value,
		diamondItem: isWorthExport.value ? null : diamondItem.value,
		diamondRoundingDirection: diamondRoundingDirection.value,
		sortField: activeSortField.value,
		sortDirection: activeSortDirection.value,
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
		previewTotal.value = activeExportItems.value.length
		if (isWorthExport.value) {
			const entries = generatePluginWorthEntries(
				getSortedFilteredItems().slice(0, 3),
				getExportConfig()
			)
			previewContent.value = serializePluginWorth(entries, currentExportFormat.value)
		} else if (currentExportFormat.value === 'yml') {
			const { _export_metadata, ...items } = buildPreviewExportData()
			previewContent.value = serializeYAML(items)
		} else {
			const { _export_metadata, ...items } = buildPreviewExportData()
			previewContent.value = JSON.stringify(items, null, 2)
		}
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
		priceFields: isWorthExport.value ? ['unit_sell'] : selectedPriceFields.value,
		sortField: activeSortField.value,
		sortDirection: activeSortDirection.value,
		roundToWhole: roundToWhole.value,
		includeMetadata: isWorthExport.value ? false : includeMetadata.value,
		excludeItemVariants: isWorthExport.value ? true : excludeItemVariants.value,
		itemCount: activeExportItems.value.length,
		// Economy settings for parity with direct export
		priceMultiplier: priceMultiplier.value,
		sellMargin: sellMargin.value,
		currencyType: isWorthExport.value ? 'money' : currencyType.value,
		diamondItemId: isWorthExport.value ? null : diamondItem.value?.material_id || null,
		diamondRoundingDirection: diamondRoundingDirection.value,
		craftingCostEnabled: props.economyConfig.craftingCostEnabled === true,
		smeltingCostEnabled: props.economyConfig.smeltingCostEnabled === true,
		craftingCost: props.economyConfig.craftingCost ?? 2,
		smeltingCost: props.economyConfig.smeltingCost ?? 3
	}
}

// Handle export with optional donation
async function handleExport() {
	const format = currentExportFormat.value
	if (isPluginExportFormat(format) && isDiamondCurrency.value) return

	if (donationAmount.value > 0) {
		await initiateCheckout(format)
	} else if (format === 'json') {
		await exportJSON()
	} else if (format === 'yml') {
		await exportYAML()
	} else {
		await exportPluginWorth(format)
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
				export_item_count: activeExportItems.value.length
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
			export_item_count: activeExportItems.value.length,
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
			export_item_count: activeExportItems.value.length,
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

async function exportPluginWorth(format) {
	if (isExportBusy.value) return

	trackModalInteraction(
		'export',
		'export_click',
		getModalAnalyticsContext({
			export_format: format,
			export_item_count: activeExportItems.value.length,
			donation_amount: donationAmount.value
		})
	)

	isExporting.value = true
	await nextTick()
	await waitForPaint()

	try {
		const pluginFile = buildPluginExportFile(
			getSortedFilteredItems(),
			getExportConfig(),
			format
		)
		downloadNamedFile(pluginFile.content, pluginFile.filename, pluginFile.mimeType)
	} finally {
		isExporting.value = false
	}
}

function downloadFile(content, extension, mimeType) {
	const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
	const versionKey = versionToKey(selectedVersion.value)
	const filename = `prices_${versionKey}_${timestamp}.${extension}`
	downloadNamedFile(content, filename, mimeType)
}

function downloadNamedFile(content, filename, mimeType) {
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

function handleExportFormatChange(format) {
	if (format === 'worth' && isDiamondCurrency.value) return
	selectedExportFormat.value = format
	trackExportChange('exportFormat', currentExportFormat.value)
}

function handlePluginChange(plugin) {
	selectedPlugin.value = plugin
	trackExportChange('exportFormat', plugin)
}

function handleSortFieldChange() {
	trackExportChange('sortField', activeSortField.value)
}

function handleSortDirectionChange() {
	trackExportChange('sortDirection', activeSortDirection.value)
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
		worthSortField,
		worthSortDirection,
		includeMetadata,
		excludeItemVariants,
		selectedExportFormat,
		selectedPlugin
	],
	() => {
		saveExportSettings()
	},
	{ deep: true }
)

watch(
	() => [
		activeExportItems.value,
		selectedPriceFields.value.join(','),
		activeSortField.value,
		activeSortDirection.value,
		roundToWhole.value,
		includeMetadata.value,
		currentExportFormat.value,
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
					<li>export to JSON, YAML or Worth.yml</li>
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
					<li>export to JSON, YAML or Worth.yml</li>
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

			<!-- Export Format -->
			<div class="mb-6">
				<label class="block text-sm font-medium text-gray-700 mb-2">Export Format</label>
				<div class="flex flex-wrap gap-3">
					<label class="flex items-center space-x-2 text-sm">
						<input
							type="radio"
							name="exportFormat"
							value="json"
							:checked="effectiveExportFormat === 'json'"
							@click="handleExportFormatChange('json')"
							class="checkbox-input" />
						<span>JSON</span>
					</label>
					<label class="flex items-center space-x-2 text-sm">
						<input
							type="radio"
							name="exportFormat"
							value="yml"
							:checked="effectiveExportFormat === 'yml'"
							@click="handleExportFormatChange('yml')"
							class="checkbox-input" />
						<span>YAML</span>
					</label>
					<label
						class="flex items-center space-x-2 text-sm"
						:class="isDiamondCurrency ? 'text-gray-400' : ''">
						<input
							type="radio"
							name="exportFormat"
							value="worth"
							:checked="effectiveExportFormat === 'worth'"
							:disabled="isDiamondCurrency"
							@click="handleExportFormatChange('worth')"
							class="checkbox-input" />
						<span>Worth.yml</span>
					</label>
				</div>
				<p v-if="isDiamondCurrency" class="mt-2 text-sm text-gray-500">
					Worth.yml export is unavailable when using diamond currency.
				</p>

				<!-- Plugin Selection -->
				<div
					v-if="isWorthExport"
					class="mt-3 ml-[7px] border-l-2 border-gray-400 pl-4">
					<p class="text-sm mb-1">Plugin</p>
					<div class="flex flex-wrap gap-3">
						<label class="flex items-center space-x-2 text-sm">
							<input
								type="radio"
								name="exportPlugin"
								value="cmi"
								:checked="selectedPlugin === 'cmi'"
								@click="handlePluginChange('cmi')"
								class="checkbox-input" />
							<span>CMI</span>
						</label>
						<label class="flex items-center space-x-2 text-sm">
							<input
								type="radio"
								name="exportPlugin"
								value="essentialsx"
								:checked="selectedPlugin === 'essentialsx'"
								@click="handlePluginChange('essentialsx')"
								class="checkbox-input" />
							<span>EssentialsX</span>
						</label>
					</div>
					<p class="mt-2 text-sm text-gray-500">
						Exports unit sell prices and automatically excludes item variants.
					</p>
				</div>
			</div>

			<!-- Sort Order -->
			<div class="mb-3">
				<BaseDetails summary="Sort Order">
					<div class="flex items-center space-x-4">
						<select
							v-if="isWorthExport"
							v-model="worthSortField"
							@change="handleSortFieldChange"
							class="border-2 border-gray-asparagus rounded px-2 py-1 text-sm">
							<option value="name">Name</option>
							<option value="sell">Sell Price</option>
						</select>
						<select
							v-else
							v-model="sortField"
							@change="handleSortFieldChange"
							class="border-2 border-gray-asparagus rounded px-2 py-1 text-sm">
							<option value="default">Default Order</option>
							<option value="name">Name</option>
							<option value="buy">Buy Price</option>
						</select>
						<select
							v-if="isWorthExport"
							v-model="worthSortDirection"
							@change="handleSortDirectionChange"
							class="border-2 border-gray-asparagus rounded px-2 py-1 text-sm">
							<option value="asc">Ascending</option>
							<option value="desc">Descending</option>
						</select>
						<select
							v-else-if="sortField !== 'default'"
							v-model="sortDirection"
							@change="handleSortDirectionChange"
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
						<template v-if="!isWorthExport">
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
						</template>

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
			<div v-if="!isWorthExport" class="mb-3">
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
			<div v-if="activeExportItems.length > 0">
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
						<pre>{{ previewContent }}</pre>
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
						{{ activeExportItems.length }} items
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
							@click="handleExport"
							:disabled="activeExportItems.length === 0 || isExportBusy"
							:loading="isProcessingPayment || isExporting"
							variant="primary">
							<template #left-icon>
								<ArrowDownTrayIcon />
							</template>
							<span class="sm:hidden">{{ exportButtonShortLabel }}</span>
							<span class="hidden sm:inline">{{ exportButtonLabel }}</span>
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
