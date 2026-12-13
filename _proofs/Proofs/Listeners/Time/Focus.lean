/-!
# Focused time is counted

Models `handleWindowStateChange` (`src/listeners/time.ts`), without the
periodic flush. `WindowState` events also fire when only `active` changes, so a
focused window can report `focused: true` any number of times.
-/

namespace Focus

structure State where
  start : Option Nat := none
  counted : Nat := 0

def handle (s : State) (event : Nat × Bool) : State :=
  match event with
  | (t, true) => { s with start := some (s.start.getD t) }
  | (t, false) => match s.start with
    | some begin_ => { start := none, counted := s.counted + (t - begin_) }
    | none => s

private theorem focused_again (s : State) (a : Nat) (h : s.start = some a) :
    ∀ times : List Nat, (times.map (·, true)).foldl handle s = s
  | [] => rfl
  | t :: rest => by
    have same : handle s (t, true) = s := by
      cases s; simp_all [handle]
    rw [List.map_cons, List.foldl_cons, same]
    exact focused_again s a h rest

/-- From a focus at `a` to a blur at `b`, the whole interval is counted,
however many focus events arrive in between -/
theorem interval_counted (counted a b : Nat) (again : List Nat) :
    ((again.map (·, true) ++ [(b, false)]).foldl handle
        (handle ⟨none, counted⟩ (a, true))).counted = counted + (b - a) := by
  rw [List.foldl_append, focused_again _ a rfl]
  rfl

end Focus
