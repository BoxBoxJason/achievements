/-!
# Pages

Models the slicing in `getAchievementsRawFormat` (`Achievement.ts`), also used
by `getProgressionsRawFormat`, and in `getAchievementChainsRawFormat`.
-/

namespace Pagination

variable {α : Type}

/-- `filters.limit ? start + limit : undefined`: 0 is falsy -/
def tierPage (offset limit : Nat) (l : List α) : List α :=
  if limit = 0 then l.drop offset else (l.drop offset).take limit

/-- `limit < 0 ? undefined : start + limit`, for a non-negative limit -/
def chainPage (offset limit : Nat) (l : List α) : List α := (l.drop offset).take limit

theorem chainPage_bounded (offset limit : Nat) (l : List α) :
    (chainPage offset limit l).length ≤ limit := by
  simp [chainPage, List.length_take]; omega

theorem tierPage_bounded (offset limit : Nat) (h : 0 < limit) (l : List α) :
    (tierPage offset limit l).length ≤ limit := by
  have : limit ≠ 0 := by omega
  simp [tierPage, this, List.length_take]; omega

/-- Consecutive pages neither skip nor repeat an entry -/
theorem pages_partition (offset limit : Nat) (l : List α) :
    chainPage offset limit l ++ l.drop (offset + limit) = l.drop offset := by
  rw [chainPage, ← List.drop_drop, List.take_append_drop]

end Pagination
