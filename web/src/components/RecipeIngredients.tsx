import { nutritionSummary, quantityText, useRecipeLinks, type RecipeLinkProps } from '@lyftr/shared'
import { planningAPI } from '../services/api'

export default function RecipeIngredients(props: RecipeLinkProps) {
  const m = useRecipeLinks(planningAPI, props)
  return (
    <>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-semibold">Ingredients</h3>
        <span className="text-xs text-tx-secondary">{m.missing ? m.missing + ' unmatched' : 'All matched'}</span>
      </div>
      <ul className="divide-y divide-surface-border">
        {m.rows.map(({ item, source, editable }, i) => (
          <li key={i} className="py-3 space-y-2">
            <div className="flex justify-between gap-3">
              <span className="min-w-0">{item.name}</span>
              <span className="max-w-[45%] text-right text-tx-secondary">{quantityText(item)}</span>
            </div>
            {source && <p className="text-xs text-tx-secondary">{source}</p>}
            {editable && m.index !== i && (
              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={m.busy}
                aria-label={`Match ${item.name} to USDA`}
                onClick={() => m.start(i)}
              >
                {source ? 'Change match' : 'Match USDA food'}
              </button>
            )}
            {m.index === i && (
              <div className="space-y-3 rounded-xl bg-surface-muted p-3">
                <label className="label">
                  Search USDA foods
                  <input
                    type="search"
                    className="input mt-1 w-full"
                    value={m.query}
                    onChange={(e) => m.search(e.target.value)}
                  />
                </label>
                {!m.food ? (
                  <>
                    <p className="text-xs text-tx-secondary">
                      Check the preparation, including raw or cooked, before matching.
                    </p>
                    <div className="max-h-60 overflow-y-auto divide-y divide-surface-border">
                      {m.results.map((food) => (
                        <button
                          key={food.fdcId}
                          type="button"
                          className="block w-full text-sm text-left py-2 hover:underline"
                          onClick={() => m.select(food)}
                        >
                          <span className="block">{food.name}</span>
                          <span className="text-xs text-tx-secondary">
                            {food.calories} kcal per 100 g · #{food.fdcId}
                          </span>
                        </button>
                      ))}
                      {m.query.trim() && !m.results.length && (
                        <span className="text-sm">No matches. Try fewer words.</span>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <p className="font-medium">{m.food.name}</p>
                    <p className="text-xs text-tx-secondary">Per 100 g · {nutritionSummary(m.food)}</p>
                    {!!m.options.length && (
                      <div className="space-y-1">
                        <p className="text-xs text-tx-secondary">
                          Choose a USDA portion or enter a measured weight.
                        </p>
                        {m.options.map(([name, g], j) => (
                          <button
                            type="button"
                            key={j}
                            className="block text-left text-sm underline py-1"
                            onClick={() => m.setGrams(String(g))}
                          >
                            {name} · {g} g
                          </button>
                        ))}
                      </div>
                    )}
                    {m.needsWeight && (
                      <label className="label">
                        Grams per {item.unit === 'each' ? 'item' : item.unit}
                        <input
                          type="number"
                          step="any"
                          min="0"
                          inputMode="decimal"
                          className="input mt-1 w-full"
                          value={m.grams}
                          onChange={(e) => m.setGrams(e.target.value)}
                        />
                      </label>
                    )}
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      disabled={!m.candidate}
                      onClick={() => m.candidate && m.change(i, m.candidate)}
                    >
                      Use this food
                    </button>
                  </>
                )}
                <div className="flex gap-2">
                  <button className="btn-ghost btn-sm" onClick={m.close}>
                    Cancel
                  </button>
                  {source && (
                    <button className="btn-ghost btn-sm" onClick={() => m.change(i, null)}>
                      Remove match
                    </button>
                  )}
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {m.error && (
        <p className="text-error-400 text-sm" role="alert">
          {m.error}
        </p>
      )}
      {m.dirty && (
        <div className="space-y-2 border-t border-surface-border pt-3">
          <p className="text-xs text-tx-secondary">
            Save to the shared recipe and product catalog.{' '}
            {m.missing
              ? 'Nutrition appears once every ingredient is matched.'
              : 'Nutrition will update per serving.'}
          </p>
          <div className="flex gap-2">
            <button className="btn-primary btn-sm" disabled={m.busy || m.index !== undefined} onClick={m.save}>
              {m.busy ? 'Saving…' : 'Save matches'}
            </button>
            <button className="btn-ghost btn-sm" disabled={m.busy} onClick={m.cancel}>
              Discard changes
            </button>
          </div>
        </div>
      )}
    </>
  )
}
