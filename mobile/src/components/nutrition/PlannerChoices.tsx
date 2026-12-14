import { Pressable, View } from 'react-native'
import * as Haptics from 'expo-haptics'
import { AppText } from '../ui'

interface Props<T extends string> {
  options: readonly T[]
  value: T
  onChange: (next: T) => void
  label?: (option: T) => string
  disabled: boolean
}

// Wrap at the device's font size so all five sections stay discoverable on narrow screens.
export function PlannerChoices<T extends string>({ options, value, onChange, label, disabled }: Props<T>) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {options.map((option) => {
        const active = option === value
        return (
          <Pressable
            key={option}
            accessibilityRole="button"
            accessibilityState={{ selected: active, disabled }}
            disabled={disabled}
            onPress={() => {
              if (active) return
              Haptics.selectionAsync().catch(() => {})
              onChange(option)
            }}
            className={`grow items-center rounded-xl border px-3 py-3 active:scale-95 ${
              active ? 'border-brand-500 bg-brand-500/10' : 'border-surface-border bg-surface-raised'
            }`}
          >
            <AppText variant="subheading" color={active ? 'brand' : 'secondary'}>
              {label ? label(option) : option}
            </AppText>
          </Pressable>
        )
      })}
    </View>
  )
}
