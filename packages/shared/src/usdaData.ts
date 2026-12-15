// Split the two reference tables out of the initial web bundle.
export const loadFoods = async () => (await import('./usda.json')).default
export const loadPortions = async () => (await import('./usdaPortions.json')).default
