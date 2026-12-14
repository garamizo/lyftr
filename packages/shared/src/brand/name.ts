export const APP_NAME = 'Ritmo'

// Older servers identify themselves as "lyftr" on the wire. Keep custom names intact.
export const serverDisplayName = (name: string) => name === 'lyftr' ? APP_NAME : name
