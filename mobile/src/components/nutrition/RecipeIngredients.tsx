import { View, Pressable } from 'react-native'
import { nutritionSummary, quantityText, useRecipeLinks, type RecipeLinkProps } from '@lyftr/shared'
import { client } from '../../lib/lyftr'
import { AppText, Button, Alert, SearchField, NumberField } from '../ui'

export function RecipeIngredients(props: RecipeLinkProps) {
  const m = useRecipeLinks(client.planningAPI, props)
  return (
    <>
      <View className="flex-row items-baseline justify-between gap-2">
        <AppText variant="label" accessibilityRole="header">
          Ingredients
        </AppText>
        <AppText variant="caption" color="secondary">
          {m.missing ? m.missing + ' unmatched' : 'All matched'}
        </AppText>
      </View>
      {m.rows.map(({ item, source, editable }, i) => (
        <View key={i} className="py-2 gap-2 border-t border-surface-border">
          <View className="flex-row justify-between gap-3">
            <AppText className="flex-1">{item.name}</AppText>
            <AppText color="secondary" className="max-w-[45%] text-right">
              {quantityText(item)}
            </AppText>
          </View>
          {source && (
            <AppText variant="caption" color="secondary">
              {source}
            </AppText>
          )}
          {editable && m.index !== i && (
            <Pressable
              className="py-2"
              accessibilityRole="button"
              disabled={m.busy}
              accessibilityLabel={`Match ${item.name} to USDA`}
              onPress={() => m.start(i)}
            >
              <AppText color="brand" variant="bodySemibold">
                {source ? 'Change match' : 'Match USDA food'}
              </AppText>
            </Pressable>
          )}
          {m.index === i && (
            <View className="gap-3 rounded-xl bg-surface-muted p-3">
              <SearchField
                accessibilityLabel="Search USDA foods"
                placeholder="Search USDA foods"
                value={m.query}
                onChangeText={m.search}
              />
              {!m.food ? (
                <>
                  <AppText variant="caption" color="secondary">
                    Check the preparation, including raw or cooked, before matching.
                  </AppText>
                  {m.results.slice(0, 8).map((food) => (
                    <Pressable
                      key={food.fdcId}
                      accessibilityRole="button"
                      className="py-2 border-t border-surface-border"
                      onPress={() => m.select(food)}
                    >
                      <AppText>{food.name}</AppText>
                      <AppText variant="caption" color="secondary">
                        {food.calories} kcal per 100 g · #{food.fdcId}
                      </AppText>
                    </Pressable>
                  ))}
                  {m.results.length > 8 && (
                    <AppText variant="caption">Refine your search to see more specific matches.</AppText>
                  )}
                  {m.query.trim() !== '' && !m.results.length && (
                    <AppText variant="caption">No matches. Try fewer words.</AppText>
                  )}
                </>
              ) : (
                <>
                  <AppText variant="bodySemibold">{m.food.name}</AppText>
                  <AppText variant="caption" color="secondary">
                    Per 100 g · {nutritionSummary(m.food)}
                  </AppText>
                  {!!m.options.length && (
                    <View className="gap-1">
                      <AppText variant="caption" color="secondary">
                        Choose a USDA portion or enter a measured weight.
                      </AppText>
                      {m.options.map(([name, g], j) => (
                        <Pressable
                          accessibilityRole="button"
                          key={j}
                          className="py-2"
                          onPress={() => m.setGrams(String(g))}
                        >
                          <AppText color="brand">
                            {name} · {g} g
                          </AppText>
                        </Pressable>
                      ))}
                    </View>
                  )}
                  {m.needsWeight && (
                    <>
                      <AppText variant="label">Grams per {item.unit === 'each' ? 'item' : item.unit}</AppText>
                      <NumberField
                        inputMode="decimal"
                        accessibilityLabel={'Grams per ' + (item.unit === 'each' ? 'item' : item.unit)}
                        value={m.grams}
                        onChange={m.setGrams}
                      />
                    </>
                  )}
                  <Button
                    title="Use this food"
                    disabled={!m.candidate}
                    onPress={() => m.candidate && m.change(i, m.candidate)}
                  />
                </>
              )}
              <Button variant="secondary" title="Cancel" onPress={m.close} />
              {source && <Button variant="secondary" title="Remove match" onPress={() => m.change(i, null)} />}
            </View>
          )}
        </View>
      ))}
      {m.error !== '' && <Alert variant="error">{m.error}</Alert>}
      {m.dirty && (
        <View className="gap-2 border-t border-surface-border pt-3">
          <AppText variant="caption" color="secondary">
            Save to the shared recipe and product catalog.{' '}
            {m.missing
              ? 'Nutrition appears once every ingredient is matched.'
              : 'Nutrition will update per serving.'}
          </AppText>
          <Button
            title="Save matches"
            loading={m.busy}
            disabled={m.busy || m.index !== undefined}
            onPress={m.save}
          />
          <Button variant="secondary" title="Discard changes" disabled={m.busy} onPress={m.cancel} />
        </View>
      )}
    </>
  )
}
