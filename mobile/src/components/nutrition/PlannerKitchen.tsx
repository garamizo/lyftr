import { View } from 'react-native'
import { BookOpen, CookingPot, Refrigerator } from 'lucide-react-native'
import { nutritionSummary, quantityText, stockAmount, unitSizeText, usePlannerKitchen } from '@lyftr/shared'
import { client } from '../../lib/lyftr'
import { Alert, AppText, Card, EmptyState } from '../ui'

export function PlannerKitchen({ owner }: { owner: number }) {
  const { items, failed, catalogFailed, products } = usePlannerKitchen(client.planningAPI, owner)
  if (failed) return <Alert variant="error">Couldn’t load the kitchen. Reload the plan to retry.</Alert>
  if (!items) return <AppText color="muted">Loading kitchen…</AppText>
  return (
    <>
      <Card className="gap-3">
        <AppText variant="heading">Inventory</AppText>
        {!items.stock.length && <EmptyState compact icon={Refrigerator} title="No balances reported yet" />}
        {items.stock.map((item, i) => (
          <View key={i} className="gap-1 border-t border-surface-border pt-3">
            <AppText variant="bodySemibold">{item.name}</AppText>
            <AppText>{stockAmount(item)} · {item.location}</AppText>
            {item.product_key && (
              <AppText variant="caption">Product · {products.get(item.product_key) ?? item.product_key}</AppText>
            )}
            <AppText variant="caption">As of {item.as_of}{item.notes ? ' · ' + item.notes : ''}</AppText>
          </View>
        ))}
      </Card>
      <Card className="gap-3">
        <AppText variant="heading">Grocery products</AppText>
        {catalogFailed ? <AppText>Product catalog unavailable.</AppText> :
          !items.product.length && <AppText color="secondary">No product labels saved yet.</AppText>}
        {items.product.map((p) => (
          <View key={p.key} className="gap-1 border-t border-surface-border pt-3">
            <AppText variant="bodySemibold">{p.name} · {p.quantity} {p.unit}</AppText>
            <AppText variant="caption">{nutritionSummary(p.nutrition)}</AppText>
            {p.unit_sizes?.map((size) => (
              <AppText key={size.name} variant="bodySemibold">{unitSizeText(size)}</AppText>
            ))}
          </View>
        ))}
      </Card>
      <Card className="gap-3">
        <AppText variant="heading">Recipes</AppText>
        {!items.recipe.length && <EmptyState compact icon={BookOpen} title="No recipes saved yet" />}
        {items.recipe.map((recipe, i) => (
          <View key={i} className="gap-1 border-t border-surface-border pt-3">
            <AppText variant="bodySemibold">{recipe.name} · {recipe.servings} servings</AppText>
            <AppText color="secondary">
              {recipe.ingredients.map((item) => `${quantityText(item)} ${item.name}`).join(', ')}
            </AppText>
            <AppText variant="caption">
              {recipe.nutrition_per_serving
                ? 'Per serving · ' + nutritionSummary(recipe.nutrition_per_serving)
                : 'Nutrition unavailable · Link every ingredient to a product.'}
            </AppText>
            {recipe.instructions ? <AppText>{recipe.instructions}</AppText> : null}
          </View>
        ))}
      </Card>
      <Card className="gap-3">
        <AppText variant="heading">Cooking history</AppText>
        {!items.cooking.length && <EmptyState compact icon={CookingPot} title="No batches logged yet" />}
        {items.cooking.map((batch, i) => (
          <View key={i} className="gap-1 border-t border-surface-border pt-3">
            <AppText variant="bodySemibold">{batch.dish} · {batch.servings} servings</AppText>
            <AppText color="secondary">{batch.day} · {batch.cook}</AppText>
            {batch.notes ? <AppText>{batch.notes}</AppText> : null}
          </View>
        ))}
      </Card>
    </>
  )
}
