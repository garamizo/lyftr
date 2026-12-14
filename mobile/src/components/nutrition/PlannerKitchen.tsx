import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { BookOpen, CookingPot, Refrigerator } from 'lucide-react-native'
import type { Pantry } from '@lyftr/shared'
import { client } from '../../lib/lyftr'
import { Alert, AppText, Card, EmptyState } from '../ui'

type Kitchen = { [K in keyof Pantry]: Pantry[K][] }

export function PlannerKitchen({ owner }: { owner: number }) {
  const [items, setItems] = useState<Kitchen>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    const api = client.planningAPI
    Promise.all([api.list(owner, 'stock'), api.list(owner, 'recipe'), api.list(owner, 'cooking')])
      .then(([stock, recipe, cooking]) => {
        if (active) setItems({ stock, recipe, cooking })
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => { active = false }
  }, [owner])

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
            <AppText>{item.quantity} {item.unit} · {item.location}</AppText>
            <AppText variant="caption">As of {item.as_of}{item.notes ? ' · ' + item.notes : ''}</AppText>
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
              {recipe.ingredients.map((item) => `${item.quantity} ${item.unit} ${item.name}`).join(', ')}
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
