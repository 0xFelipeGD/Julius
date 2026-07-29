# Unify recurring expenses in Subscriptions

Subscriptions is the single user-facing surface for all Recurring Expenses, including records historically classified as fixed costs. The bottom navigation no longer exposes a separate Fixed costs tab, the Dashboard presents one combined recurring projection, and legacy `/fixed-costs` links permanently redirect to `/subscriptions`.

The `expense_type` database field remains unchanged for backward compatibility. Existing `fixed_cost` records are included in the unified query, while new records created from Subscriptions use the `subscription` type.
