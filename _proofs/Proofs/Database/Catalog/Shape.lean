/-!
# Criteria functions of the stacking templates

Models `src/database/model/init/StackingTemplates.ts`. `>>` on the non-negative
tiers is division by 2, and `Math.max(0, (x - 1) >> 1)` is `(x - 1) / 2` on `Nat`.
-/

namespace Catalog

inductive Shape where
  | easy | medium | hard | infernal | successor
  deriving DecidableEq

def Shape.eval : Shape → Nat → Nat
  | .easy, x => 10 ^ x
  | .medium, x => 2 ^ ((x + 2) / 2) * 5 ^ ((x + 1) / 2)
  | .hard, x => 2 ^ (x / 2) * 5 ^ ((x + 1) / 2)
  | .infernal, x => 2 ^ ((x - 1) / 2) * 3 ^ (if x = 1 then 1 else 0) * 5 ^ (x / 2)
  | .successor, x => x + 1

structure Template where
  /-- Code points of the title, without the trailing ` %d` -/
  stem : List Nat
  shape : Shape
  minTier : Nat
  maxTier : Nat
  multiplier : Nat
  /-- Index of the progression among those `db_init` creates -/
  progression : Nat
  icon : Nat
  /-- What the TypeScript function returns on each tier -/
  values : List Nat

/-- Number of tiers of a template -/
def Template.tiers (t : Template) : Nat := t.maxTier + 1 - t.minTier

/-- Value the progression must reach at a tier -/
def Template.required (t : Template) (tier : Nat) : Nat :=
  t.shape.eval tier * t.multiplier

end Catalog
