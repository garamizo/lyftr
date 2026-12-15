import { useState } from 'react'
import { View, Pressable } from 'react-native'
import { mealResult, nutrientLabels, nutrients, type MealChoice, type FoodSearchResult } from '@lyftr/shared'
import { AppText, NumberField, Button } from '../ui'

export function MealOption({
  choice,
  onSelect,
}: {
  choice: MealChoice
  onSelect: (item: FoodSearchResult) => void
}) {
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState<Record<string, string>>({})
  const item = mealResult(choice, values)
  return (
    <View className="border-b border-surface-border">
      <Pressable
        accessibilityRole="button"
        className="flex-row items-center px-4 py-3.5 gap-2 active:bg-surface-muted"
        accessibilityState={choice.nutrition ? {} : { expanded: open }}
        onPress={() => (choice.nutrition && item ? onSelect(item) : setOpen(!open))}
      >
        <View className="flex-1 gap-1">
          <AppText variant="bodySemibold">{choice.name}</AppText>
          <AppText variant="caption" color="muted">
            {choice.origin} · {choice.serving}
          </AppText>
        </View>
        <AppText variant="caption" color="brand">
          {choice.nutrition ? Math.round(choice.nutrition.calories) + ' kcal ›' : open ? 'Close' : 'Add nutrition'}
        </AppText>
      </Pressable>
      {open && (
        <View className="px-4 pb-4 gap-3">
          <AppText variant="caption" color="secondary">
            Enter all five values for one serving. These apply to your diary only.
          </AppText>
          <View className="flex-row flex-wrap justify-between gap-y-2">
            {nutrients.map((k) => (
              <View key={k} className="w-[48%] bg-surface-muted rounded-lg p-2 items-center">
                <AppText variant="caption">{nutrientLabels[k]}</AppText>
                <NumberField
                  accessibilityLabel={nutrientLabels[k]}
                  inputMode="decimal"
                  value={values[k] ?? ''}
                  onChange={(v) => setValues({ ...values, [k]: v })}
                />
              </View>
            ))}
          </View>
          <Button title="Review serving" disabled={!item} onPress={() => item && onSelect(item)} />
        </View>
      )}
    </View>
  )
}
