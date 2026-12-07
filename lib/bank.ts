import type { Category } from '@/lib/types'

const GROCERY_NAME = /super ?market|grocer|mercado|supermercado|lebensmittel/i

/** Category pre-selected for imported supermarket purchases. */
export function defaultGroceryCategory(categories: Category[]): Category | undefined {
  return (
    categories.find((c) => GROCERY_NAME.test(c.name)) ??
    categories.find((c) => c.legacy_tag === 'Alimentacao') ??
    categories.find((c) => c.is_fallback) ??
    categories[0]
  )
}
