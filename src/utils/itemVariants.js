/**
 * Detect catalog rows whose identity depends on extra item data.
 * Ordinary vanilla materials stay available for export.
 */

const VANILLA_BASE_MATERIAL_IDS = new Set([
	'arrow',
	'enchanted_book',
	'lingering_potion',
	'ominous_bottle',
	'potion',
	'splash_potion',
	'tipped_arrow'
])

const CATALOG_ONLY_VARIANT_IDS = new Set([
	'awkward_lingering_potion',
	'awkward_potion',
	'awkward_splash_potion',
	'lingering_water_bottle',
	'mundane_potion',
	'splash_water_bottle',
	'thick_potion',
	'water_bottle'
])

const VARIANT_SUBCATEGORIES = new Set([
	'bottle',
	'bottle lingering',
	'bottle splash',
	'potion',
	'potion lingering',
	'potion splash',
	'tipped arrow'
])

function normalizeMaterialId(materialId) {
	return String(materialId || '')
		.trim()
		.toLowerCase()
		.replace(/\s+/g, '_')
}

/**
 * @param {{ material_id?: string, subcategory?: string } | null | undefined} item
 * @returns {boolean}
 */
export function isItemVariant(item) {
	if (!item) return false

	const materialId = normalizeMaterialId(item.material_id)
	if (!materialId) return false
	if (VANILLA_BASE_MATERIAL_IDS.has(materialId)) return false

	if (materialId.startsWith('enchanted_book_')) return true
	if (materialId.startsWith('potion_of_')) return true
	if (materialId.startsWith('splash_potion_of_')) return true
	if (materialId.startsWith('lingering_potion_of_')) return true
	if (materialId.startsWith('arrow_of_')) return true
	if (materialId.startsWith('ominous_bottle_')) return true
	if (CATALOG_ONLY_VARIANT_IDS.has(materialId)) return true

	const subcategory = String(item.subcategory || '')
		.trim()
		.toLowerCase()
	return VARIANT_SUBCATEGORIES.has(subcategory)
}
