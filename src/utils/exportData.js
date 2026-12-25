/**
 * Shared export data generation utilities.
 * Single source of truth for both direct (ExportModal) and donation (ExportSuccessView) exports.
 */

import {
	getShopMaterialUnitPrice,
	getShopBuyPrice,
	getShopBuyStackPrice,
	getUnitProcessingCost,
	getStackProcessingCost,
	getProcessingCostConfig,
	buyUnitPriceRaw,
	sellUnitPriceRaw,
	buyStackPriceRaw,
	sellStackPriceRaw,
	getDiamondPricing,
	getDiamondShulkerPricing,
	toItemsByMaterialId
} from './pricing.js'
import { versionToKey } from '../constants/minecraftVersions.js'
import { isItemVariant } from './itemVariants.js'

/**
 * Name, category, and stack for standard (money) price guide exports — same fields as
 * generateExportData with includeMetadata.
 *
 * @param {Object} item - Guide item
 * @returns {{ name: string, category: string, stack: number }}
 */
export function buildPriceGuideItemMetadata(item) {
	const stackSize = item.stack || 64
	return {
		name: item.name,
		category: item.category,
		stack: stackSize
	}
}

/**
 * One material’s worth of standard export data: optional metadata plus unit/stack buy & sell
 * from explicit unit prices (e.g. shop row prices). Omits price keys when unit price is null.
 *
 * @param {Object} item - Guide item (name, category, stack)
 * @param {{ unitBuy: number|null|undefined, unitSell: number|null|undefined, includeMetadata?: boolean }} opts
 * @returns {Record<string, unknown>}
 */
export function buildStandardPriceGuideItemPayload(item, opts) {
	const { unitBuy, unitSell, includeMetadata = true } = opts
	const entry = {}
	if (includeMetadata) {
		Object.assign(entry, buildPriceGuideItemMetadata(item))
	}
	const stackSize = item.stack || 64
	if (unitBuy != null) {
		entry.unit_buy = unitBuy
	}
	if (unitSell != null) {
		entry.unit_sell = unitSell
	}
	if (unitBuy != null) {
		entry.stack_buy = unitBuy * stackSize
	}
	if (unitSell != null) {
		entry.stack_sell = unitSell * stackSize
	}
	return entry
}

/**
 * Generates export data from items and config.
 *
 * @param {Array} items - Array of item objects to export
 * @param {Object} config - Export configuration
 * @param {string} config.version - Minecraft version (e.g., '1.21')
 * @param {Array<string>} config.priceFields - Price fields to include ['unit_buy', 'unit_sell', 'stack_buy', 'stack_sell']
 * @param {boolean} config.roundToWhole - Whether to round prices to whole numbers
 * @param {boolean} config.includeMetadata - Whether to include item metadata (name, category, stack)
 * @param {boolean} config.excludeItemVariants - Whether item variants were excluded from this export
 * @param {number} config.priceMultiplier - Price multiplier (default: 1)
 * @param {number} config.sellMargin - Sell margin (default: 0.3)
 * @param {string} config.currencyType - Currency type: 'money' or 'diamond'
 * @param {Object|null} config.diamondItem - Diamond item for ratio calculations (required if currencyType is 'diamond')
 * @param {string} config.diamondRoundingDirection - Diamond rounding: 'nearest', 'up', or 'down'
 * @param {string} config.sortField - Sort field used (for metadata)
 * @param {string} config.sortDirection - Sort direction used (for metadata)
 * @param {boolean} config.isDonation - Whether this export is from a donation flow
 * @param {Array} [config.pricingItems] - Full catalog for recipe cost chaining (defaults to items)
 * @returns {Object} Export data object ready for serialization
 */
export function generateExportData(items, config) {
	const {
		version,
		priceFields = ['unit_buy', 'unit_sell', 'stack_buy', 'stack_sell'],
		roundToWhole = false,
		includeMetadata = false,
		excludeItemVariants = false,
		priceMultiplier = 1,
		sellMargin = 0.3,
		currencyType = 'money',
		diamondItem = null,
		diamondRoundingDirection = 'nearest',
		sortField = 'default',
		sortDirection = 'asc',
		isDonation = false,
		pricingItems = null
	} = config

	const versionKey = versionToKey(version)
	const costConfig = getProcessingCostConfig(config)
	const isDiamondCurrency = currencyType === 'diamond' && diamondItem !== null
	const catalog = toItemsByMaterialId(pricingItems || items)
	const memo = new Map()
	const data = {}

	items.forEach((item) => {
		const stackSize = item.stack || 64
		const materialUnit = getShopMaterialUnitPrice(
			item,
			versionKey,
			priceMultiplier,
			costConfig,
			catalog,
			memo
		)
		const unitProcessingCost = getUnitProcessingCost(item, versionKey, costConfig)
		const stackProcessingCost = getStackProcessingCost(item, versionKey, costConfig, stackSize)
		const itemData = {}

		if (includeMetadata) {
			Object.assign(itemData, buildPriceGuideItemMetadata(item))
		}

		// Handle diamond currency vs money currency differently
		if (isDiamondCurrency) {
			// Diamond currency: export ratio objects with simpler property names
			const diamondPricing = getDiamondPricing(
				item,
				diamondItem,
				versionKey,
				sellMargin,
				diamondRoundingDirection,
				getShopBuyPrice(item, versionKey, priceMultiplier, costConfig, catalog, memo)
			)
			const shulkerPricing = getDiamondShulkerPricing(
				item,
				diamondItem,
				versionKey,
				sellMargin,
				diamondRoundingDirection,
				getShopBuyStackPrice(item, versionKey, priceMultiplier, costConfig, catalog, memo)
			)

			if (priceFields.includes('unit_buy')) {
				itemData.buy = diamondPricing.buy
			}
			if (priceFields.includes('unit_sell')) {
				itemData.sell = diamondPricing.sell
			}
			if (priceFields.includes('stack_buy')) {
				itemData.shulker_buy = shulkerPricing.buy
			}
			if (priceFields.includes('stack_sell')) {
				itemData.shulker_sell = shulkerPricing.sell
			}
		} else {
			// Money currency: export raw numbers with existing property names
			if (priceFields.includes('unit_buy')) {
				itemData.unit_buy = buyUnitPriceRaw(
					materialUnit,
					1,
					roundToWhole,
					unitProcessingCost
				)
			}
			if (priceFields.includes('unit_sell')) {
				itemData.unit_sell = sellUnitPriceRaw(
					materialUnit,
					1,
					sellMargin,
					roundToWhole,
					unitProcessingCost
				)
			}
			if (priceFields.includes('stack_buy')) {
				itemData.stack_buy = buyStackPriceRaw(
					materialUnit,
					stackSize,
					1,
					roundToWhole,
					stackProcessingCost
				)
			}
			if (priceFields.includes('stack_sell')) {
				itemData.stack_sell = sellStackPriceRaw(
					materialUnit,
					stackSize,
					1,
					sellMargin,
					roundToWhole,
					stackProcessingCost
				)
			}
		}

		data[item.material_id] = itemData
	})

	// Add export metadata
	data._export_metadata = {
		source: "Verzion's Economy Price Guide",
		url: 'https://minecraft-economy-price-guide.net',
		version: version,
		export_date: new Date().toISOString(),
		item_count: items.length,
		currency_type: currencyType,
		price_multiplier: priceMultiplier,
		sell_margin: sellMargin,
		crafting_cost_enabled: costConfig.craftingCostEnabled,
		smelting_cost_enabled: costConfig.smeltingCostEnabled,
		crafting_cost: costConfig.craftingCost,
		smelting_cost: costConfig.smeltingCost,
		round_to_whole: roundToWhole,
		exclude_item_variants: excludeItemVariants === true,
		sort_field: sortField,
		sort_direction: sortField === 'default' ? 'curated' : sortDirection
	}

	// Add donation flag if applicable
	if (isDonation) {
		data._export_metadata.donated = true
	}

	// Add diamond-specific metadata if applicable
	if (isDiamondCurrency) {
		data._export_metadata.diamond_item_id = diamondItem.material_id
		data._export_metadata.diamond_rounding_direction = diamondRoundingDirection
	}

	return data
}

/**
 * Serializes export data to a JSON string.
 *
 * @param {Object} data - Export data object
 * @param {boolean} includeMetadata - Whether to include _export_metadata (default: true)
 * @returns {string} JSON string
 */
export function serializeJSON(data, includeMetadata = true) {
	if (!includeMetadata) {
		const { _export_metadata, ...items } = data
		return JSON.stringify(items, null, 2)
	}
	return JSON.stringify(data, null, 2)
}

/**
 * Serializes export data to a YAML string.
 * Note: This is a simple YAML generator, not a full YAML library.
 *
 * @param {Object} data - Export data object
 * @param {boolean} includeMetadata - Whether to include _export_metadata (default: false for cleaner output)
 * @returns {string} YAML string
 */
export function serializeYAML(data, includeMetadata = false) {
	let yaml = ''
	for (const [key, value] of Object.entries(data)) {
		// Skip metadata unless explicitly requested
		if (key === '_export_metadata') {
			if (!includeMetadata) continue
		}

		yaml += `${key}:\n`
		for (const [field, val] of Object.entries(value)) {
			// Handle ratio objects for diamond currency
			if (typeof val === 'object' && val !== null && 'diamonds' in val && 'quantity' in val) {
				yaml += `  ${field}:\n`
				yaml += `    diamonds: ${val.diamonds}\n`
				yaml += `    quantity: ${val.quantity}\n`
			} else {
				yaml += `  ${field}: ${val}\n`
			}
		}
		yaml += '\n'
	}
	return yaml
}

/**
 * Finds the diamond item from an items array.
 * Used by ExportSuccessView which doesn't have access to the computed diamondItem.
 *
 * @param {Array} items - Array of all items
 * @param {string|null} diamondItemId - Specific diamond item ID from config, or null
 * @returns {Object|null} Diamond item or null if not found
 */
export function findDiamondItem(items, diamondItemId = null) {
	if (!items || items.length === 0) {
		return null
	}

	if (diamondItemId) {
		return (
			items.find((item) => item.id === diamondItemId || item.material_id === 'diamond') ||
			null
		)
	}

	// Fallback: find by material_id 'diamond'
	return items.find((item) => item.material_id === 'diamond') || null
}

export const PLUGIN_EXPORT_FORMATS = ['cmi', 'essentialsx']

/**
 * @param {string} format
 * @returns {boolean}
 */
export function isPluginExportFormat(format) {
	return PLUGIN_EXPORT_FORMATS.includes(format)
}

/**
 * Plugin worth files only support standard materials.
 *
 * @param {Array} items
 * @returns {Array}
 */
export function excludePluginExportVariants(items) {
	return (items || []).filter((item) => !isItemVariant(item))
}

/**
 * @param {string} format
 * @returns {string}
 */
export function getPluginExportFilename(format) {
	return format === 'cmi' ? 'Worth.yml' : 'worth.yml'
}

/**
 * Unit Sell used by plugin worth exports and Worth.yml sell-price sorting.
 *
 * @param {Object} item
 * @param {Object} config
 * @param {Array|Map} [pricingCatalog]
 * @param {Map} [memo]
 * @returns {number}
 */
export function getExportUnitSellPrice(item, config, pricingCatalog = null, memo = null) {
	const versionKey = versionToKey(config.version)
	const costConfig = getProcessingCostConfig(config)
	const catalog = toItemsByMaterialId(pricingCatalog || config.pricingItems || [item])
	const materialUnit = getShopMaterialUnitPrice(
		item,
		versionKey,
		config.priceMultiplier ?? 1,
		costConfig,
		catalog,
		memo
	)
	const unitProcessingCost = getUnitProcessingCost(item, versionKey, costConfig)
	return sellUnitPriceRaw(
		materialUnit,
		1,
		config.sellMargin ?? 0.3,
		config.roundToWhole === true,
		unitProcessingCost
	)
}

/**
 * Sort export items using the same buy/sell calculations as the price guide export.
 *
 * @param {Array} items
 * @param {Object} config
 * @param {Array} [pricingCatalog]
 * @returns {Array}
 */
export function sortExportItems(items, config, pricingCatalog = items) {
	if (!config?.sortField || config.sortField === 'default') {
		return items
	}

	const sorted = [...items]

	if (config.sortField === 'name') {
		return sorted.sort((a, b) => {
			const comparison = (a.name?.toLowerCase() || '').localeCompare(b.name?.toLowerCase() || '')
			return config.sortDirection === 'desc' ? -comparison : comparison
		})
	}

	if (config.sortField === 'buy' || config.sortField === 'sell') {
		const versionKey = versionToKey(config.version)
		const costConfig = getProcessingCostConfig(config)
		const catalog = toItemsByMaterialId(pricingCatalog)
		const memo = new Map()
		const prices = new Map()

		for (const item of sorted) {
			const price =
				config.sortField === 'sell'
					? getExportUnitSellPrice(item, config, catalog, memo)
					: getShopBuyPrice(
							item,
							versionKey,
							config.priceMultiplier ?? 1,
							costConfig,
							catalog,
							memo
						)
			prices.set(item.material_id, price)
		}

		return sorted.sort((a, b) => {
			const comparison = prices.get(a.material_id) - prices.get(b.material_id)
			return config.sortDirection === 'desc' ? -comparison : comparison
		})
	}

	return sorted
}

/**
 * Build Unit Sell worth entries through the shared export generator.
 *
 * @param {Array} items
 * @param {Object} config
 * @returns {Record<string, { unit_sell: number }>}
 */
export function generatePluginWorthEntries(items, config) {
	const data = generateExportData(items, {
		...config,
		priceFields: ['unit_sell'],
		includeMetadata: false,
		excludeItemVariants: true,
		currencyType: 'money',
		diamondItem: null
	})
	const { _export_metadata, ...entries } = data
	return entries
}

/**
 * @param {Record<string, { unit_sell: number }>} entries
 * @returns {string}
 */
export function serializeCmiWorth(entries) {
	let yaml = '# Use ingame editor /cmi setworth to change prices\nworth:\n'
	for (const [materialId, itemData] of Object.entries(entries)) {
		yaml += `  ${String(materialId).toUpperCase()}: '${itemData.unit_sell}'\n`
	}
	return yaml
}

/**
 * @param {Record<string, { unit_sell: number }>} entries
 * @returns {string}
 */
export function serializeEssentialsWorth(entries) {
	let yaml = 'worth:\n'
	for (const [materialId, itemData] of Object.entries(entries)) {
		const key = String(materialId).toLowerCase().replace(/_/g, '')
		yaml += `  ${key}: ${itemData.unit_sell}\n`
	}
	return yaml
}

/**
 * @param {Record<string, { unit_sell: number }>} entries
 * @param {string} format
 * @returns {string}
 */
export function serializePluginWorth(entries, format) {
	return format === 'cmi' ? serializeCmiWorth(entries) : serializeEssentialsWorth(entries)
}

/**
 * @param {Array} items
 * @param {Object} config
 * @param {string} format
 * @returns {{ content: string, filename: string, mimeType: string, itemCount: number }}
 */
export function buildPluginExportFile(items, config, format) {
	const pluginItems = excludePluginExportVariants(items)
	const entries = generatePluginWorthEntries(pluginItems, config)
	return {
		content: serializePluginWorth(entries, format),
		filename: getPluginExportFilename(format),
		mimeType: 'text/yaml',
		itemCount: pluginItems.length
	}
}
