import { useState } from 'react'
import { Image, Pressable, View } from 'react-native'
import { BookOpen, ChevronDown, ChevronUp } from 'lucide-react-native'
import {
  nutritionSummary,
  quantityText,
  recipeYield,
  unitSizeText,
  usePlannerKitchen,
  type Pantry,
} from '@lyftr/shared'
import { KitchenLedger } from './PlannerFeatures'
import { useTheme } from '../../theme/useTheme'
import { client } from '../../lib/lyftr'
import { Alert, AppText, Card, EmptyState } from '../ui'

export function PlannerKitchen({ owner, recipesOnly }: { owner: number; recipesOnly: boolean }) {
  const { items, failed, catalogFailed, refresh } = usePlannerKitchen(client.planningAPI, owner)
  if (failed) return <Alert variant="error">Couldn’t load the kitchen. Reload the plan to retry.</Alert>
  if (!items) return <AppText color="muted">Loading kitchen…</AppText>
  if (recipesOnly)
    return (
      <Card className="gap-3">
        <AppText variant="heading">Recipes</AppText>
        {!items.recipe.length && <EmptyState compact icon={BookOpen} title="No recipes saved yet" />}
        {items.recipe.map((recipe) => (
          <KitchenRecipe key={recipe.key} recipe={recipe} />
        ))}
      </Card>
    )
  return (
    <>
      <KitchenLedger owner={owner} items={items} refresh={refresh} />
      <Card className="gap-3">
        <AppText variant="heading">Grocery products</AppText>
        {catalogFailed ? (
          <AppText>Product catalog unavailable.</AppText>
        ) : (
          !items.product.length && <AppText color="secondary">No product labels saved yet.</AppText>
        )}
        {items.product.map((p) => (
          <View key={p.key} className="gap-1 border-t border-surface-border pt-3">
            <AppText variant="bodySemibold">
              {p.name} · {p.quantity} {p.unit}
            </AppText>
            <AppText variant="caption">{nutritionSummary(p.nutrition)}</AppText>
            {p.unit_sizes?.map((size) => (
              <AppText key={size.name} variant="bodySemibold">
                {unitSizeText(size)}
              </AppText>
            ))}
          </View>
        ))}
      </Card>
      {items.cooking.length > 0 && (
        <Card className="gap-3">
          <AppText variant="heading">Earlier cooking logs</AppText>
          {items.cooking.map((batch, i) => (
            <View key={i} className="gap-1 border-t border-surface-border pt-3">
              <AppText variant="bodySemibold">
                {batch.dish} · {batch.servings} servings
              </AppText>
              <AppText color="secondary">
                {batch.day} · {batch.cook}
              </AppText>
              {batch.notes ? <AppText>{batch.notes}</AppText> : null}
            </View>
          ))}
        </Card>
      )}
    </>
  )
}

function KitchenRecipe({ recipe }: { recipe: Pantry['recipe'] }) {
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState(false)
  const { colors } = useTheme()
  const Chevron = open ? ChevronUp : ChevronDown
  const yieldText = recipeYield(recipe)
  return (
    <View className="border-t border-surface-border">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${recipe.name}, ${yieldText}`}
        className="min-h-12 flex-row items-center gap-3 pt-3 active:opacity-60"
        onPress={() => setOpen((value) => !value)}
      >
        <View className="flex-1 gap-1">
          <AppText variant="bodySemibold">{recipe.name}</AppText>
          <AppText variant="caption">{yieldText}</AppText>
        </View>
        <Chevron color={colors.txMuted} size={20} />
      </Pressable>
      {open && (
        <View className="gap-3 pt-3">
          {recipe.image_url && !failed && (
            <Image
              source={{ uri: recipe.image_url }}
              accessibilityLabel={recipe.name}
              className="h-48 w-full rounded-xl"
              resizeMode="cover"
              onError={() => setFailed(true)}
            />
          )}
          <AppText variant="caption">
            {recipe.nutrition_per_serving
              ? 'Per serving · ' + nutritionSummary(recipe.nutrition_per_serving)
              : 'Nutrition unavailable · Link every ingredient to a product.'}
          </AppText>
          <AppText variant="label" accessibilityRole="header">
            Ingredients
          </AppText>
          {recipe.ingredients.map((item, i) => (
            <View key={i} className="flex-row justify-between gap-3">
              <AppText className="flex-1">{item.name}</AppText>
              <AppText color="secondary" className="max-w-[45%] text-right">
                {quantityText(item)}
              </AppText>
            </View>
          ))}
          {recipe.instructions ? (
            <>
              <AppText variant="label" accessibilityRole="header">
                Directions
              </AppText>
              <AppText selectable className="leading-6">
                {recipe.instructions}
              </AppText>
            </>
          ) : null}
        </View>
      )}
    </View>
  )
}
