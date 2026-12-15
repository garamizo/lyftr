import { useState } from 'react'
import { mealResult, nutrientLabels, nutrients, type MealChoice, type FoodSearchResult } from '@lyftr/shared'
import { ChevronRight } from 'lucide-react'

export default function MealOption({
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
    <div className="border-b border-surface-border last:border-0">
      <button
        type="button"
        className="flex items-center text-left w-full px-4 py-3.5 gap-2 hover:bg-surface-muted"
        aria-expanded={choice.nutrition ? undefined : open}
        onClick={() => (choice.nutrition && item ? onSelect(item) : setOpen(!open))}
      >
        <span className="flex-1 min-w-0">
          <span className="block font-semibold text-sm break-words">{choice.name}</span>
          <span className="block text-xs text-tx-muted mt-1">
            {choice.origin} · {choice.serving}
          </span>
        </span>
        <span className="text-xs text-tx-secondary">
          {choice.nutrition ? Math.round(choice.nutrition.calories) + ' kcal' : 'Add nutrition'}
        </span>
        <ChevronRight className={`size-4 text-tx-muted ${open ? 'rotate-90' : ''}`} />
      </button>
      {open && (
        <div className="p-4 pt-0 space-y-3">
          <p className="text-xs text-tx-muted">
            Enter all five values for one serving. These apply to your diary only.
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {nutrients.map((k) => (
              <label key={k} className="text-xs">
                {nutrientLabels[k]}
                <input
                  type="number"
                  className="input mt-1 w-full"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  value={values[k] ?? ''}
                  onChange={(e) => setValues({ ...values, [k]: e.target.value })}
                />
              </label>
            ))}
          </div>
          <button
            type="button"
            className="btn-primary w-full"
            disabled={!item}
            onClick={() => item && onSelect(item)}
          >
            Review serving
          </button>
        </div>
      )}
    </div>
  )
}
