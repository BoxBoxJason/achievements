/-!
# A change reported twice counts once

Models `isRepeatedChange` (`src/listeners/files.ts`) for one path. Times are
in milliseconds.
-/

namespace Files.Repeats

structure Watch where
  /-- Kind and time of the previous event: `true` creation, `false` deletion -/
  last : Option (Bool × Nat) := none
  counted : Nat := 0

def Watch.repeats (s : Watch) (change : Bool) (at_ : Nat) : Bool :=
  match s.last with
  | some (previous, t) => previous == change && at_ - t ≤ 500
  | none => false

def Watch.event (s : Watch) (change : Bool) (at_ : Nat) : Watch :=
  { last := some (change, at_),
    counted := if s.repeats change at_ then s.counted else s.counted + 1 }

theorem repeat_not_counted (s : Watch) (change : Bool) (t u : Nat) (h : u - t ≤ 500) :
    ((s.event change t).event change u).counted = (s.event change t).counted := by
  simp [Watch.event, Watch.repeats, h]

/-- A deletion following a creation, or the reverse, is always counted -/
theorem opposite_change_counted (s : Watch) (change : Bool) (t u : Nat) :
    ((s.event change t).event (!change) u).counted = (s.event change t).counted + 1 := by
  cases change <;> simp [Watch.event, Watch.repeats]

theorem later_change_counted (s : Watch) (change : Bool) (t u : Nat) (h : 500 < u - t) :
    ((s.event change t).event change u).counted = (s.event change t).counted + 1 := by
  have : ¬ u - t ≤ 500 := by omega
  simp [Watch.event, Watch.repeats, this]

end Files.Repeats
