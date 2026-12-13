/-!
# Pages

Models the slicing in `getAchievementsRawFormat` (`Achievement.ts`), also used
by `getProgressionsRawFormat`, and in `getAchievementChainsRawFormat`.
-/

namespace Pagination

variable {α : Type}

/-- `limit === undefined ? undefined : start + limit` -/
def tierPage (offset : Nat) (limit : Option Nat) (l : List α) : List α :=
  match limit with
  | none => l.drop offset
  | some n => (l.drop offset).take n

/-- `limit < 0 ? undefined : start + limit`, for a non-negative limit -/
def chainPage (offset limit : Nat) (l : List α) : List α := (l.drop offset).take limit

theorem chainPage_bounded (offset limit : Nat) (l : List α) :
    (chainPage offset limit l).length ≤ limit := by
  simp [chainPage, List.length_take]; omega

theorem tierPage_bounded (offset limit : Nat) (l : List α) :
    (tierPage offset (some limit) l).length ≤ limit := by
  simp [tierPage, List.length_take]; omega

/-- Consecutive pages neither skip nor repeat an entry -/
theorem pages_partition (offset limit : Nat) (l : List α) :
    chainPage offset limit l ++ l.drop (offset + limit) = l.drop offset := by
  rw [chainPage, ← List.drop_drop, List.take_append_drop]

end Pagination
