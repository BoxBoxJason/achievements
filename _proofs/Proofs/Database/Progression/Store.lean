/-!
# The in-memory progressions agree with the table outside the dirty set

Models `store`, `dirty`, `flush` and `load` in
`src/database/model/tables/Progression.ts`.
-/

namespace Progression

structure Store where
  mem : Nat → Nat
  table : Nat → Nat
  dirty : Nat → Bool

def Coherent (s : Store) : Prop := ∀ n, s.dirty n = false → s.mem n = s.table n

def Store.update (s : Store) (name value : Nat) : Store :=
  { s with
    mem := fun n => if n = name then value else s.mem n
    dirty := fun n => if n = name then true else s.dirty n }

def Store.flush (s : Store) : Store :=
  { s with table := fun n => if s.dirty n then s.mem n else s.table n, dirty := fun _ => false }

def Store.load (s : Store) : Store := { s with mem := s.table, dirty := fun _ => false }

theorem update_coherent {s : Store} (h : Coherent s) (name value : Nat) :
    Coherent (s.update name value) := by
  intro n hn
  by_cases e : n = name
  · simp [Store.update, e] at hn
  · simp [Store.update, e] at hn ⊢
    exact h n hn

/-- The exported table holds every value counted in memory -/
theorem flush_writes_all {s : Store} (h : Coherent s) : ∀ n, s.flush.table n = s.mem n := by
  intro n
  cases hd : s.dirty n
  · simp [Store.flush, hd, h n hd]
  · simp [Store.flush, hd]

/-- Flush then SQL write then load (`toRow`, `toDB`) loses no counted value -/
theorem flush_write_load {s : Store} (h : Coherent s) (write : (Nat → Nat) → Nat → Nat) :
    ({ s.flush with table := write s.flush.table }).load.mem = write s.mem := by
  have : s.flush.table = s.mem := funext (flush_writes_all h)
  simp [Store.load, this]

end Progression
