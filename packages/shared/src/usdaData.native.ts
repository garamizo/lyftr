// Metro bundles JSON locally. Defer parsing each table until its first use.
export const loadFoods = async (): Promise<typeof import('./usda.json')> => require('./usda.json')
export const loadPortions = async (): Promise<typeof import('./usdaPortions.json')> => require('./usdaPortions.json')
