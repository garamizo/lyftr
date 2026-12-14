import { APP_NAME, serverDisplayName } from './name'

describe('serverDisplayName', () => {
  it('displays the new name for the original server identifier', () => {
    expect(serverDisplayName('lyftr')).toBe('Ritmo')
    expect(serverDisplayName(APP_NAME)).toBe(APP_NAME)
  })

  it('preserves custom server names', () => {
    expect(serverDisplayName('Our home')).toBe('Our home')
  })
})
