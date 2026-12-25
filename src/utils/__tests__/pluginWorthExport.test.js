import { describe, expect, it } from 'vitest'
import {
	buildPluginExportFile,
	excludePluginExportVariants,
	generatePluginWorthEntries,
	getExportUnitSellPrice,
	getPluginExportFilename,
	serializeCmiWorth,
	serializeEssentialsWorth,
	serializePluginWorth,
	sortExportItems
} from '../exportData.js'

const catalog = [
	{
		material_id: 'acacia_boat',
		name: 'acacia boat',
		category: 'transport',
		version: '1.16',
		price: 50,
		stack: 1
	},
	{
		material_id: 'acacia_button',
		name: 'acacia button',
		category: 'redstone',
		version: '1.16',
		price: 10,
		stack: 64
	},
	{
		material_id: 'diamond',
		name: 'diamond',
		category: 'ores',
		version: '1.16',
		price: 100,
		stack: 64
	},
	{
		material_id: 'enchanted_book_sharpness_5',
		name: 'sharpness v',
		category: 'enchantments',
		subcategory: 'enchanted book',
		version: '1.16',
		price: 80,
		stack: 1
	},
	{
		material_id: 'potion_of_healing_1',
		name: 'potion of healing',
		category: 'brewing',
		subcategory: 'potion',
		version: '1.16',
		price: 20,
		stack: 1
	}
]

const baseConfig = {
	version: '1.16',
	roundToWhole: false,
	priceMultiplier: 1,
	sellMargin: 0.3,
	pricingItems: catalog,
	sortField: 'name',
	sortDirection: 'asc'
}

describe('plugin worth export', () => {
	it('excludes item variants and keeps ordinary materials', () => {
		const kept = excludePluginExportVariants(catalog)
		expect(kept.map((item) => item.material_id)).toEqual([
			'acacia_boat',
			'acacia_button',
			'diamond'
		])
	})

	it('uses CMI and EssentialsX filenames', () => {
		expect(getPluginExportFilename('cmi')).toBe('Worth.yml')
		expect(getPluginExportFilename('essentialsx')).toBe('worth.yml')
	})

	it('serializes CMI worth.yml with uppercase keys and quoted prices', () => {
		const yaml = serializeCmiWorth({
			acacia_boat: { unit_sell: 15 },
			acacia_button: { unit_sell: 3.5 }
		})

		expect(yaml).toBe(
			[
				'# Use ingame editor /cmi setworth to change prices',
				'worth:',
				"  ACACIA_BOAT: '15'",
				"  ACACIA_BUTTON: '3.5'",
				''
			].join('\n')
		)
	})

	it('serializes EssentialsX worth.yml with compact lowercase keys and numeric prices', () => {
		const yaml = serializeEssentialsWorth({
			acacia_boat: { unit_sell: 15 },
			acacia_button: { unit_sell: 3.5 }
		})

		expect(yaml).toBe(['worth:', '  acaciaboat: 15', '  acaciabutton: 3.5', ''].join('\n'))
	})

	it('builds plugin files from shared Unit Sell prices', () => {
		const items = excludePluginExportVariants(catalog)
		const entries = generatePluginWorthEntries(items, baseConfig)
		const boatSell = getExportUnitSellPrice(items[0], baseConfig, catalog)

		expect(entries.acacia_boat.unit_sell).toBe(boatSell)
		expect(entries.enchanted_book_sharpness_5).toBeUndefined()

		const cmi = buildPluginExportFile(catalog, baseConfig, 'cmi')
		expect(cmi.filename).toBe('Worth.yml')
		expect(cmi.itemCount).toBe(3)
		expect(cmi.content).toContain(`ACACIA_BOAT: '${boatSell}'`)
		expect(cmi.content).not.toContain('ENCHANTED_BOOK')
		expect(cmi.content).not.toContain('POTION_OF_HEALING')

		const essentials = buildPluginExportFile(catalog, baseConfig, 'essentialsx')
		expect(essentials.filename).toBe('worth.yml')
		expect(essentials.content).toContain(`acaciaboat: ${boatSell}`)
		expect(serializePluginWorth(entries, 'cmi')).toBe(cmi.content)
	})

	it('respects rounding and sort order', () => {
		const items = excludePluginExportVariants(catalog)
		const roundedConfig = { ...baseConfig, roundToWhole: true, sellMargin: 0.33 }
		const roundedSell = getExportUnitSellPrice(items[1], roundedConfig, catalog)
		expect(Number.isInteger(roundedSell)).toBe(true)

		const byName = sortExportItems(items, { ...baseConfig, sortField: 'name', sortDirection: 'asc' })
		expect(byName.map((item) => item.material_id)).toEqual([
			'acacia_boat',
			'acacia_button',
			'diamond'
		])

		const bySellDesc = sortExportItems(items, {
			...baseConfig,
			sortField: 'sell',
			sortDirection: 'desc'
		})
		expect(bySellDesc.map((item) => item.material_id)).toEqual([
			'diamond',
			'acacia_boat',
			'acacia_button'
		])

		const namedFile = buildPluginExportFile(
			sortExportItems(items, { ...baseConfig, sortField: 'name', sortDirection: 'desc' }),
			baseConfig,
			'cmi'
		)
		const keys = [...namedFile.content.matchAll(/^ {2}([A-Z0-9_]+):/gm)].map((match) => match[1])
		expect(keys).toEqual(['DIAMOND', 'ACACIA_BUTTON', 'ACACIA_BOAT'])
	})
})
