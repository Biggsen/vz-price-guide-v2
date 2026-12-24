import { describe, expect, it } from 'vitest'
import catalog from '../../../seed/items-prod-Full.json'
import { isItemVariant } from '../itemVariants.js'

describe('isItemVariant', () => {
	it('detects enchanted book, potion, and tipped arrow variants', () => {
		expect(isItemVariant({ material_id: 'enchanted_book_sharpness_5' })).toBe(true)
		expect(isItemVariant({ material_id: 'potion_of_healing_1' })).toBe(true)
		expect(isItemVariant({ material_id: 'potion_of_healing_2' })).toBe(true)
		expect(isItemVariant({ material_id: 'potion_of_weakness' })).toBe(true)
		expect(isItemVariant({ material_id: 'splash_potion_of_poison_1' })).toBe(true)
		expect(isItemVariant({ material_id: 'lingering_potion_of_swiftness_extended' })).toBe(true)
		expect(isItemVariant({ material_id: 'arrow_of_healing_1' })).toBe(true)
		expect(isItemVariant({ material_id: 'water_bottle' })).toBe(true)
		expect(isItemVariant({ material_id: 'awkward_potion' })).toBe(true)
		expect(isItemVariant({ material_id: 'ominous_bottle_3' })).toBe(true)
	})

	it('keeps ordinary vanilla materials', () => {
		expect(isItemVariant({ material_id: 'arrow' })).toBe(false)
		expect(isItemVariant({ material_id: 'glass_bottle' })).toBe(false)
		expect(isItemVariant({ material_id: 'honey_bottle' })).toBe(false)
		expect(isItemVariant({ material_id: 'experience_bottle' })).toBe(false)
		expect(isItemVariant({ material_id: 'ominous_bottle' })).toBe(false)
		expect(isItemVariant({ material_id: 'potion', subcategory: 'potion' })).toBe(false)
		expect(isItemVariant({ material_id: 'splash_potion' })).toBe(false)
		expect(isItemVariant({ material_id: 'lingering_potion' })).toBe(false)
		expect(isItemVariant({ material_id: 'enchanted_book' })).toBe(false)
		expect(isItemVariant({ material_id: 'tipped_arrow' })).toBe(false)
		expect(isItemVariant({ material_id: 'diamond' })).toBe(false)
		expect(isItemVariant({ material_id: 'spectral_arrow' })).toBe(false)
	})

	it('uses subcategory as a backup for unknown variant ids', () => {
		expect(
			isItemVariant({
				material_id: 'future_potion_variant',
				subcategory: 'potion'
			})
		).toBe(true)
	})

	it('does not exclude ordinary catalog items from the seed snapshot', () => {
		const items = catalog.items || []
		const excluded = items.filter((item) => isItemVariant(item))
		const kept = items.filter((item) => !isItemVariant(item))

		expect(excluded.length).toBeGreaterThan(200)
		expect(kept.some((item) => item.material_id === 'arrow')).toBe(true)
		expect(kept.some((item) => item.material_id === 'glass_bottle')).toBe(true)
		expect(kept.some((item) => item.material_id === 'diamond')).toBe(true)
		expect(kept.some((item) => item.material_id === 'ominous_bottle')).toBe(true)

		const unexpected = excluded.filter((item) => {
			const id = item.material_id || ''
			return !(
				id.startsWith('enchanted_book_') ||
				id.startsWith('potion_of_') ||
				id.startsWith('splash_potion_of_') ||
				id.startsWith('lingering_potion_of_') ||
				id.startsWith('arrow_of_') ||
				[
					'awkward_lingering_potion',
					'awkward_potion',
					'awkward_splash_potion',
					'lingering_water_bottle',
					'mundane_potion',
					'splash_water_bottle',
					'thick_potion',
					'water_bottle'
				].includes(id)
			)
		})

		expect(unexpected).toEqual([])
	})
})
