import { Pressable, View } from 'react-native'
import * as Haptics from 'expo-haptics'
import { AppText } from '../ui'

interface Props<T extends string> {
  options: readonly T[]
  value: T
  onChange: (next: T) => void
  label?: (option: T) => string
  disabled: boolean
  tabs?: boolean
}

// Wrap at the device's font size so all five sections stay discoverable on narrow screens.
export function PlannerChoices<T extends string>({ options, value, onChange, label, disabled, tabs = false }: Props<T>) {
  return (
    <View
      accessibilityRole={tabs ? 'tablist' : undefined}
      className={tabs ? 'flex-row flex-wrap gap-1 bg-surface-base py-1' : 'flex-row flex-wrap gap-2'}
    >
      {options.map((option) => {
        const active = option === value
        const title = label ? label(option) : option
        const tabStyle = active ? 'bg-brand-700' : 'bg-surface-base'
        const choiceStyle = active ? 'border-brand-500 bg-brand-500/10' : 'border-surface-border bg-surface-raised'
        return (
          <Pressable
            key={option}
            accessibilityRole={tabs ? 'tab' : 'button'}
            accessibilityLabel={title}
            accessibilityState={{ selected: active, disabled }}
            disabled={disabled}
            onPress={() => {
              if (active) return
              Haptics.selectionAsync().catch(() => {})
              onChange(option)
            }}
            className={tabs
              ? `min-h-12 min-w-12 grow items-center justify-center rounded-lg px-1.5 active:scale-95 ${tabStyle}`
              : `grow items-center rounded-xl border px-3 py-3 active:scale-95 ${choiceStyle}`}
          >
            <AppText
              variant={tabs ? 'caption' : 'subheading'}
              color={active ? (tabs ? 'white' : 'brand') : 'secondary'}
              className={tabs ? 'font-sans-semibold' : ''}
            >
              {title}
            </AppText>
          </Pressable>
        )
      })}
    </View>
  )
}
