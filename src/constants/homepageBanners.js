/**
 * Homepage feature announcement banners.
 * Enable one banner at a time; keep others disabled for easy swap-back.
 */
export const HOMEPAGE_FEATURE_BANNERS = [
	{
		id: 'cmi-essentialsx-worth-exports',
		enabled: true,
		dismissStorageKey: 'featureAnnouncementDismissed_worthYmlExports',
		icon: 'document-arrow-down',
		title: 'CMI & EssentialsX exports now available!',
		message: 'Export Price Guide sell prices directly to plugin-compatible Worth.yml files.',
		readMoreHref: '/updates'
	},
	{
		id: 'minecraft-26-4-deep-freeze',
		enabled: false,
		dismissStorageKey: 'featureAnnouncementDismissed_minecraft264',
		title: 'Minecraft 26.4 (Deep Freeze) items added!',
		message:
			'36 new entries, including calcite, snow and packed ice block sets, Freezing potions and arrows, and the Flurry music disc.',
		readMoreHref: '/updates'
	},
	{
		id: 'minecraft-26-3-wilderness-bound',
		enabled: false,
		dismissStorageKey: 'featureAnnouncementDismissed_minecraft263',
		title: 'Minecraft 26.3 (Wilderness Bound) items added!',
		message:
			'Over 120 new items are now in the Price Guide, including the full poplar wood set, new dyed slabs and stairs, cushions, explorer maps, and more.',
		readMoreHref: '/updates'
	},
	{
		id: 'crafting-smelting-costs',
		enabled: false,
		dismissStorageKey: 'featureAnnouncementDismissed_craftingSmeltingCosts',
		title: 'New! Crafting & Smelting Costs',
		message: 'Add optional crafting and smelting costs on top of item prices.',
		readMoreHref: '/updates'
	},
	{
		id: 'minecraft-26-2-chaos-cubed',
		enabled: false,
		dismissStorageKey: 'featureAnnouncementDismissed_minecraft262',
		title: 'Minecraft 26.2 (Chaos Cubed) items added!',
		message:
			'New items including sulfur & cinnabar blocks, Golden Dandelion, and the Bounce music disc are now available in the catalog.',
		readMoreHref: '/updates'
	},
	{
		id: 'admin-shop',
		enabled: false,
		dismissStorageKey: 'featureAnnouncementDismissed',
		title: 'Introducing Admin Shop.',
		message:
			'Manage your server economy from one place with recipe pricing and EconomyShopGUI import/export.',
		readMoreHref: '/updates'
	}
]

export function getActiveHomepageBanner() {
	return HOMEPAGE_FEATURE_BANNERS.find((banner) => banner.enabled) ?? null
}
